import { timingSafeEqual } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import {
  MediaWorkbench,
  bridgeFilePath,
  prefsFilePath,
  resolveDataDir,
} from '../../lib/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = resolve(__dirname, '../..')
const WEB_DIR = join(PLUGIN_ROOT, 'web')
const ASSETS_DIR = join(PLUGIN_ROOT, 'assets')

const STYLE_IDS = new Set([
  'harness', 'cream', 'claude', 'pixel8bit', 'mint', 'glass',
  'warmstone', 'journal', 'paper', 'slate', 'nordic', 'sand', 'linen',
])
const FONT_IDS = new Set([
  'auto', 'arcade', 'songkai', 'fangsong', 'poster', 'retro98', 'serif', 'modern',
])

function readPreloadJs() {
  const candidates = [
    process.env.ANTIGRAVITY_APP_DATA_DIR && join(process.env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'config', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
  ].filter(Boolean)
  for (const p of candidates) {
    if (existsSync(p)) {
      try { return readFileSync(p, 'utf8') } catch {}
    }
  }
  return '/* standalone sidecar preload fallback */\n'
}

const PRELOAD_JS = readPreloadJs()

function tokensMatch(expected, provided) {
  if (!expected) return true
  if (typeof provided !== 'string' || !provided) return false
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(provided, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

function getProvidedToken(req, url) {
  const h = req.headers['x-sidecar-token']
  if (typeof h === 'string' && h.trim()) return h.trim()
  return url.searchParams.get('token')?.trim() || ''
}

function parsePortArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port' && argv[i + 1]) {
      const n = Number(argv[i + 1])
      if (Number.isInteger(n) && n >= 0 && n <= 65535) return n
    }
  }
  return null
}

function readBoundedBody(req, maxBytes = 8192) {
  return new Promise((resolvePromise, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new Error('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolvePromise(Buffer.concat(chunks, size).toString('utf8')))
    req.on('error', reject)
  })
}

async function readPrefs(file) {
  try {
    const raw = JSON.parse(await readFile(file, 'utf8'))
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  } catch {}
  return {}
}

function validateExternalLocalUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 2048) {
    throw new Error('无效的本地 URL。')
  }
  const u = new URL(raw.trim())
  if (u.protocol !== 'http:') throw new Error('仅允许打开本地 HTTP 地址。')
  const host = u.hostname.toLowerCase()
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error('安全策略仅允许打开本地回环地址（127.0.0.1 / localhost）。')
  }
  if (!u.port || Number(u.port) <= 0 || Number(u.port) > 65535) {
    throw new Error('本地地址必须包含有效端口。')
  }
  return u.href
}

function launchExternalBrowser(targetUrl) {
  return new Promise((resolvePromise, reject) => {
    if (process.platform === 'win32') {
      execFile('rundll32.exe', ['url.dll,FileProtocolHandler', targetUrl], { windowsHide: true }, err => {
        if (err) reject(err)
        else resolvePromise()
      })
    } else if (process.platform === 'darwin') {
      execFile('open', [targetUrl], err => (err ? reject(err) : resolvePromise()))
    } else {
      execFile('xdg-open', [targetUrl], err => (err ? reject(err) : resolvePromise()))
    }
  })
}

function incomingToWebRequest(req, port, signal) {
  const host = req.headers.host || `127.0.0.1:${port}`
  const targetUrl = `http://${host}${req.url || '/'}`
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item)
    } else {
      headers.set(key, value)
    }
  }
  const hasBody = !['GET', 'HEAD'].includes((req.method || 'GET').toUpperCase())
  const init = {
    method: req.method || 'GET',
    headers,
    signal,
  }
  if (hasBody) {
    init.body = Readable.toWeb(req)
    init.duplex = 'half'
  }
  return new Request(targetUrl, init)
}

async function sendWebResponse(webRes, nodeRes) {
  const outHeaders = {}
  webRes.headers.forEach((value, key) => {
    outHeaders[key] = value
  })
  nodeRes.writeHead(webRes.status, outHeaders)
  if (!webRes.body) {
    nodeRes.end()
    return
  }
  const stream = Readable.fromWeb(webRes.body)
  stream.on('error', () => {
    if (!nodeRes.writableEnded) nodeRes.destroy()
  })
  nodeRes.on('close', () => {
    if (!stream.destroyed) stream.destroy()
  })
  stream.pipe(nodeRes)
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(data))
}

export async function startWorkbenchServer(options = {}) {
  const dataDir = resolve(options.dataDir || resolveDataDir())
  const token = (options.token ?? process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN ?? process.env.AGY_HYPERFRAMES_TOKEN ?? '').trim()
  const requestedPort = options.port ?? parsePortArg(process.argv.slice(2)) ?? Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PORT || 0)

  await mkdir(dataDir, { recursive: true, mode: 0o700 })
  const workbench = new MediaWorkbench('hyperframes', dataDir, { token, allowNoOrigin: true })
  const bridgeFile = bridgeFilePath(dataDir)
  const prefsFile = prefsFilePath(dataDir)

  let activePort = requestedPort
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${activePort || 80}`)
    const pathname = url.pathname

    try {
      if (req.method === 'GET' && pathname === '/preload.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(PRELOAD_JS)
        return
      }

      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const html = await readFile(join(WEB_DIR, 'index.html'), 'utf8')
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(html)
        return
      }

      if (req.method === 'GET' && pathname === '/assets/workbench.js') {
        const js = await readFile(join(WEB_DIR, 'workbench.js'))
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(js)
        return
      }

      if (req.method === 'GET' && pathname === '/assets/logo.svg') {
        const icon = await readFile(join(ASSETS_DIR, 'logo.svg'))
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
        res.end(icon)
        return
      }

      if (req.method === 'GET' && pathname === '/api/health') {
        const env = await workbench.environment()
        sendJson(res, 200, {
          ok: true,
          pid: process.pid,
          port: activePort,
          dataDir,
          ready: env.ready,
          version: env.version,
        })
        return
      }

      if (pathname === '/api/prefs') {
        if (token && !tokensMatch(token, getProvidedToken(req, url))) {
          sendJson(res, 401, { ok: false, message: 'unauthorized' })
          return
        }
        if (req.method === 'GET') {
          const prefs = await readPrefs(prefsFile)
          sendJson(res, 200, { ok: true, prefs })
          return
        }
        if (req.method === 'POST') {
          const raw = await readBoundedBody(req, 4096)
          const patch = raw.trim() ? JSON.parse(raw) : {}
          const current = await readPrefs(prefsFile)
          if (typeof patch.style === 'string' && STYLE_IDS.has(patch.style)) current.style = patch.style
          if (typeof patch.font === 'string' && FONT_IDS.has(patch.font)) current.font = patch.font
          await writeFile(prefsFile, JSON.stringify(current, null, 2), 'utf8')
          sendJson(res, 200, { ok: true, prefs: current })
          return
        }
        sendJson(res, 405, { ok: false, message: 'Method Not Allowed' })
        return
      }

      if (req.method === 'POST' && pathname === '/api/open-external') {
        if (token && !tokensMatch(token, getProvidedToken(req, url))) {
          sendJson(res, 401, { ok: false, message: 'unauthorized' })
          return
        }
        const raw = await readBoundedBody(req, 4096)
        const body = raw.trim() ? JSON.parse(raw) : {}
        const safeUrl = validateExternalLocalUrl(body?.url)
        await launchExternalBrowser(safeUrl)
        sendJson(res, 200, { ok: true, url: safeUrl })
        return
      }

      if (
        pathname === workbench.route ||
        pathname === workbench.route + '/actions' ||
        pathname === workbench.route + '/upload'
      ) {
        const controller = new AbortController()
        res.on('close', () => {
          if (!res.writableFinished) controller.abort()
        })
        const webReq = incomingToWebRequest(req, activePort, controller.signal)
        const webRes = await workbench.fetch(webReq)
        await sendWebResponse(webRes, res)
        return
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 400, { ok: false, message: err?.message || String(err) })
      } else if (!res.writableEnded) {
        res.end()
      }
    }
  })

  await new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(requestedPort, '127.0.0.1', () => {
      const addr = server.address()
      activePort = typeof addr === 'object' && addr ? addr.port : requestedPort
      resolvePromise()
    })
  })

  const bridgePayload = {
    pid: process.pid,
    port: activePort,
    baseUrl: `http://127.0.0.1:${activePort}`,
    token,
    dataDir,
    startedAt: new Date().toISOString(),
  }
  await writeFile(bridgeFile, JSON.stringify(bridgePayload, null, 2), { mode: 0o600 })

  let closed = false
  async function close() {
    if (closed) return
    closed = true
    try {
      const current = JSON.parse(await readFile(bridgeFile, 'utf8'))
      if (current?.pid === process.pid) await unlink(bridgeFile).catch(() => {})
    } catch {}
    workbench.dispose()
    await new Promise(resolvePromise => server.close(() => resolvePromise()))
  }

  return { server, port: activePort, baseUrl: bridgePayload.baseUrl, dataDir, token, workbench, close }
}

function isMainModule() {
  if (!process.argv[1]) return false
  try {
    const selfPath = realpathSync(fileURLToPath(import.meta.url))
    const entryPath = realpathSync(process.argv[1])
    return process.platform === 'win32'
      ? selfPath.toLowerCase() === entryPath.toLowerCase()
      : selfPath === entryPath
  } catch {
    return false
  }
}

if (isMainModule()) {
  const instance = await startWorkbenchServer()
  console.log(`[agy-hyperframes sidecar] listening on ${instance.baseUrl} (dataDir=${instance.dataDir})`)
  const shutdown = async () => {
    await instance.close().catch(() => {})
    process.exit(0)
  }
  process.once('SIGTERM', () => { void shutdown() })
  process.once('SIGINT', () => { void shutdown() })
}

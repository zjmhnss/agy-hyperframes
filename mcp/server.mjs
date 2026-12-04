import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MediaWorkbench,
  bridgeFilePath,
  findExecutableInPath,
  mergePathEnv,
  resolveDataDir,
} from '../lib/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = resolve(__dirname, '..')

function readVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'))
    if (typeof pkg?.version === 'string' && pkg.version.trim()) return pkg.version.trim()
  } catch {}
  return '0.14.9-agy.1'
}

function listBundledSkills() {
  const dir = join(PLUGIN_ROOT, 'skills')
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isDirectory() && existsSync(join(dir, d.name, 'SKILL.md')))
      .map(d => d.name)
      .sort()
  } catch {
    return []
  }
}

function detectBrowsers() {
  const explicit = process.env.HYPERFRAMES_BROWSER_PATH?.trim() || ''
  const candidates = process.platform === 'win32'
    ? [
        join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
        join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
        ...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe')] : []),
        join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
        join(process.env.ProgramFiles || 'C:/Program Files', 'Microsoft/Edge/Application/msedge.exe'),
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  return {
    explicit: explicit || null,
    explicitExists: explicit ? existsSync(explicit) : false,
    detected: candidates.filter(p => existsSync(p)),
  }
}

export const SERVER_INFO = {
  name: 'agy-hyperframes_workbench',
  version: readVersion(),
}

export const TOOLS = [
  {
    name: 'hyperframes_project',
    description: '创建、读取、更新、管理素材顺序或归档/恢复 HyperFrames 视频工程，并列出模板与渲染环境状态。当 HyperFrames 导演台 Sidecar 在线时会自动通过 Sidecar 同步执行，离线时直连本地工程库。',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'create', 'get', 'update', 'removeAsset', 'reorderImages', 'archive', 'restore'],
          description: '要执行的工程操作。',
        },
        id: { type: 'string', description: '工程 UUID（get/update/removeAsset/reorderImages/archive/restore 必填）。' },
        revision: { type: 'number', description: '工程修订号（update/removeAsset/reorderImages/archive/restore 必填，防止并发覆盖）。' },
        asset: { type: 'string', description: '素材 UUID（removeAsset 必填）。' },
        imageIds: {
          type: 'array',
          items: { type: 'string' },
          description: '按新顺序排列的图片素材 UUID 列表（reorderImages 必填）。',
        },
        confirmed: { type: 'boolean', description: '归档或恢复时必须为 true。' },
        fields: {
          type: 'object',
          properties: {
            template: { type: 'string', enum: ['title', 'product', 'slideshow'] },
            title: { type: 'string' },
            body: { type: 'string' },
            format: { type: 'string', enum: ['landscape', 'portrait', 'square'] },
            duration: { type: 'number' },
          },
          required: ['template', 'title', 'body', 'format', 'duration'],
          description: '工程内容与参数（create/update 必填）。',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'hyperframes_render',
    description: '准备官方 HyperFrames 渲染环境、启动官方 Studio 预览或本地 MP4 导出任务、查询任务进度或取消任务。',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['prepare', 'preview', 'render', 'job', 'cancel'],
          description: '渲染控制动作。',
        },
        id: { type: 'string', description: '工程 UUID（preview/render 必填）。' },
        revision: { type: 'number', description: '工程修订号（preview/render 必填）。' },
        job: { type: 'string', description: '任务 UUID（job/cancel 必填）。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'hyperframes_health',
    description: '检查 HyperFrames 插件在本机的运行环境健康度（Node、FFmpeg/FFprobe、Chrome/浏览器、渲染运行时就绪状态、共享数据目录、Sidecar 导演台在线状态以及内置 23 项技能）。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
]

function formatToolSummary(toolName, value, dataDir, bridgeInfo) {
  const lines = ['HyperFrames 视频工作台']
  if (bridgeInfo?.online) {
    lines.push(`Sidecar 导演台：在线 (${bridgeInfo.baseUrl})`)
  } else {
    lines.push('Sidecar 导演台：离线（已直连本地工程库）')
  }
  if (toolName === 'hyperframes_health') {
    lines.push(`Node：${value.node}`)
    lines.push(`FFmpeg：${value.ffmpeg || '未检测到'}`)
    lines.push(`FFprobe：${value.ffprobe || '未检测到'}`)
    lines.push(`渲染运行时：${value.environment?.ready ? '已就绪' : '未准备'}（目标版本 ${value.environment?.version}）`)
    lines.push(`数据目录：${dataDir}`)
    lines.push(`内置技能：${value.skillsCount} 项`)
    return lines.join('\n')
  }
  if (Array.isArray(value?.projects)) {
    lines.push(`已保存工程：${value.projects.length}（已归档：${value.archivedProjects?.length || 0}）`)
    for (const p of value.projects) {
      lines.push(`- ${p.title}（修订 ${p.revision}；项目编号：${p.id}；画幅：${p.format}；${p.duration}s）`)
    }
    if (value.corruptedCount) lines.push(`注意：发现 ${value.corruptedCount} 个损坏工程目录。`)
    lines.push(value.environment?.ready ? '渲染环境已就绪。' : '首次预览或导出前，请先执行 prepare 准备渲染环境。')
  } else if (value?.title) {
    lines.push(`工程：${value.title}（修订 ${value.revision}）`)
    lines.push(`项目编号：${value.id}`)
    if (Array.isArray(value.renders) && value.renders.length > 0) {
      const latest = value.renders[0]
      lines.push(`最新成品：${latest.id} (${latest.bytes} bytes)`)
    }
  } else if (value?.state) {
    lines.push(`任务状态：${value.state}`, `任务编号：${value.id}`, value.stage || '')
    if (value.projectId) lines.push(`项目编号：${value.projectId}`)
    if (value.state === 'running') lines.push('可用 action: job 查询进度，或 action: cancel 取消。')
    if (value.url) lines.push(`预览地址：${value.url}`)
    if (value.state === 'done' && value.output && value.projectId) {
      lines.push(`成品编号：${value.output}`)
      lines.push(`成品路径：${join(dataDir, 'projects', value.projectId, 'runs', value.output, 'final.mp4')}`)
    }
    if (value.state === 'failed' && Array.isArray(value.lines) && value.lines.length) {
      lines.push('最近日志：\n' + value.lines.slice(-5).join('\n'))
    }
  }
  return lines.filter(Boolean).join('\n')
}

export function createHyperframesMcpServer(options = {}) {
  const dataDir = resolve(options.dataDir || resolveDataDir())
  let localWorkbench = null

  function getLocalWorkbench() {
    if (!localWorkbench) {
      localWorkbench = new MediaWorkbench('hyperframes', dataDir)
    }
    return localWorkbench
  }

  async function probeSidecarBridge() {
    const file = bridgeFilePath(dataDir)
    let bridge
    try {
      bridge = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      return { online: false }
    }
    if (!bridge?.baseUrl) return { online: false }
    try {
      const res = await fetch(`${bridge.baseUrl}/api/health`, {
        signal: AbortSignal.timeout(1000),
      })
      if (!res.ok) return { online: false }
      const health = await res.json()
      if (!health?.ok) return { online: false }
      return { online: true, baseUrl: bridge.baseUrl, token: bridge.token || '', pid: bridge.pid }
    } catch {
      return { online: false }
    }
  }

  async function invokeWorkbenchAction(args) {
    const bridge = await probeSidecarBridge()
    if (bridge.online) {
      const headers = {
        'content-type': 'application/json',
        'x-agy-media': '1',
      }
      if (bridge.token) headers['x-sidecar-token'] = bridge.token
      const response = await fetch(`${bridge.baseUrl}/api/workbench/actions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
      })
      const result = await response.json()
      if (!result?.ok) throw new Error(result?.message || 'Sidecar 请求失败')
      return { value: result.value, bridge }
    }
    const wb = getLocalWorkbench()
    const response = await wb.fetch(
      new Request('http://127.0.0.1' + wb.route + '/actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-agy-media': '1' },
        body: JSON.stringify(args),
      })
    )
    const result = await response.json()
    if (!result?.ok) throw new Error(result?.message || '操作失败')
    return { value: result.value, bridge }
  }

  async function handleToolCall(name, args = {}) {
    if (name === 'hyperframes_health') {
      const bridge = await probeSidecarBridge()
      const env = await getLocalWorkbench().environment()
      const mergedPath = mergePathEnv(process.env.PATH)
      const ffmpeg = findExecutableInPath('ffmpeg', mergedPath)
      const ffprobe = findExecutableInPath('ffprobe', mergedPath)
      const skills = listBundledSkills()
      const value = {
        ok: true,
        node: process.version,
        platform: process.platform,
        dataDir,
        ffmpeg,
        ffprobe,
        browsers: detectBrowsers(),
        environment: env,
        sidecar: bridge,
        skillsCount: skills.length,
        skills,
      }
      return {
        content: [{ type: 'text', text: formatToolSummary(name, value, dataDir, bridge) }],
        structuredContent: value,
      }
    }

    if (name === 'hyperframes_project') {
      const allowed = ['list', 'create', 'get', 'update', 'removeAsset', 'reorderImages', 'archive', 'restore']
      if (!allowed.includes(args?.action)) throw new Error('无效的工程操作 action。')
      const { value, bridge } = await invokeWorkbenchAction(args)
      return {
        content: [{ type: 'text', text: formatToolSummary(name, value, dataDir, bridge) }],
        structuredContent: value,
      }
    }

    if (name === 'hyperframes_render') {
      const allowed = ['prepare', 'preview', 'render', 'job', 'cancel']
      if (!allowed.includes(args?.action)) throw new Error('无效的渲染操作 action。')
      const { value, bridge } = await invokeWorkbenchAction(args)
      return {
        content: [{ type: 'text', text: formatToolSummary(name, value, dataDir, bridge) }],
        structuredContent: value,
      }
    }

    throw new Error(`Unknown tool: ${name}`)
  }

  async function dispatchMessage(msg) {
    if (!msg || typeof msg !== 'object') return
    const hasId = Object.hasOwn(msg, 'id') && msg.id !== undefined && msg.id !== null
    const reply = result => {
      if (hasId) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n')
    }
    const replyError = (code, message) => {
      if (hasId) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code, message } }) + '\n')
    }

    try {
      switch (msg.method) {
        case 'initialize':
          reply({
            protocolVersion: msg.params?.protocolVersion || '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          })
          return
        case 'notifications/initialized':
          return
        case 'ping':
          reply({})
          return
        case 'tools/list':
          reply({ tools: TOOLS })
          return
        case 'tools/call': {
          const toolName = msg.params?.name
          const toolArgs = msg.params?.arguments || {}
          try {
            const res = await handleToolCall(toolName, toolArgs)
            reply(res)
          } catch (err) {
            reply({
              isError: true,
              content: [{ type: 'text', text: err?.message || String(err) }],
            })
          }
          return
        }
        default:
          if (hasId) replyError(-32601, `Method not found: ${msg.method}`)
      }
    } catch (err) {
      replyError(-32603, err?.message || 'Internal error')
    }
  }

  async function shutdown() {
    localWorkbench?.dispose()
  }

  return { serverInfo: SERVER_INFO, tools: TOOLS, handleToolCall, dispatchMessage, shutdown }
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
  const server = createHyperframesMcpServer()
  let buffer = ''
  const inFlight = new Set()

  const track = msg => {
    const p = server.dispatchMessage(msg).catch(err => {
      console.error('[agy-hyperframes mcp]', err)
    })
    inFlight.add(p)
    p.finally(() => inFlight.delete(p))
  }

  process.stdin.setEncoding('utf8')
  process.stdin.on('data', chunk => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line) continue
      try {
        track(JSON.parse(line))
      } catch {
        process.stdout.write(JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        }) + '\n')
      }
    }
  })

  const finish = async () => {
    await server.shutdown().catch(() => {})
    await Promise.race([Promise.allSettled([...inFlight]), new Promise(r => setTimeout(r, 1500))])
    process.exit(0)
  }

  process.stdin.on('end', () => {
    if (buffer.trim()) {
      try { track(JSON.parse(buffer.trim())) } catch {}
    }
    void finish()
  })
  process.once('SIGTERM', () => { void finish() })
  process.once('SIGINT', () => { void finish() })
}

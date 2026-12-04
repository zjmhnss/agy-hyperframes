import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startWorkbenchServer } from '../sidecars/workbench/server.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function spawnMcpClient(dataDir) {
  const child = spawn(process.execPath, [join(root, 'mcp/server.mjs')], {
    cwd: root,
    env: { ...process.env, AGY_HYPERFRAMES_DATA_DIR: dataDir },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let buf = ''
  const pending = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buf += chunk
    const lines = buf.split(/\r?\n/)
    buf = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      const msg = JSON.parse(line)
      const resolver = pending.get(msg.id)
      if (resolver) {
        pending.delete(msg.id)
        resolver(msg)
      }
    }
  })

  let nextId = 1
  const request = (method, params = {}) => {
    const id = nextId++
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`MCP timeout for ${method}`))
      }, 5000)
      pending.set(id, msg => {
        clearTimeout(timer)
        resolvePromise(msg)
      })
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }
  const close = async () => {
    child.stdin.end()
    await new Promise(resolvePromise => child.once('exit', resolvePromise))
  }
  return { request, close }
}

test('MCP server handles initialize, tools/list, health, offline CRUD, and live Sidecar bridge', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'agy-hf-mcp-'))
  const client = spawnMcpClient(dataDir)
  let sidecar = null

  try {
    const init = await client.request('initialize', { protocolVersion: '2024-11-05' })
    assert.equal(init.result.serverInfo.name, 'agy-hyperframes_workbench')

    const tools = await client.request('tools/list')
    const names = tools.result.tools.map(t => t.name)
    assert.deepEqual(names, ['hyperframes_project', 'hyperframes_render', 'hyperframes_health'])

    const health = await client.request('tools/call', { name: 'hyperframes_health', arguments: {} })
    assert.equal(health.result.structuredContent.skillsCount, 23)
    assert.equal(health.result.structuredContent.sidecar.online, false)

    // Offline project create
    const createdOffline = await client.request('tools/call', {
      name: 'hyperframes_project',
      arguments: {
        action: 'create',
        fields: { template: 'title', title: 'MCP离线工程', body: '测试正文', format: 'landscape', duration: 6 },
      },
    })
    assert.equal(createdOffline.result.structuredContent.title, 'MCP离线工程')

    // Bring up Sidecar on same dataDir and verify MCP bridges through it
    sidecar = await startWorkbenchServer({ dataDir, token: 'bridge-tok', port: 0 })
    const healthOnline = await client.request('tools/call', { name: 'hyperframes_health', arguments: {} })
    assert.equal(healthOnline.result.structuredContent.sidecar.online, true)

    const listedViaBridge = await client.request('tools/call', {
      name: 'hyperframes_project',
      arguments: { action: 'list' },
    })
    assert.equal(listedViaBridge.result.structuredContent.projects.length, 1)
    assert.match(listedViaBridge.result.content[0].text, /Sidecar 导演台：在线/)
  } finally {
    await client.close()
    if (sidecar) await sidecar.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

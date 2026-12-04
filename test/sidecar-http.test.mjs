import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWorkbenchServer } from '../sidecars/workbench/server.mjs'

// Minimal valid 1x1 PNG
const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
)

test('Sidecar HTTP server serves UI, enforces token, uploads assets, saves prefs, and blocks unsafe external URLs', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'agy-hf-sidecar-'))
  const token = 'test-sidecar-token-123'
  const srv = await startWorkbenchServer({ dataDir, token, port: 0 })

  try {
    const htmlRes = await fetch(`${srv.baseUrl}/`)
    assert.equal(htmlRes.status, 200)
    const html = await htmlRes.text()
    assert.match(html, /\/assets\/workbench\.js/)
    assert.match(html, /\/preload\.js/)

    const jsRes = await fetch(`${srv.baseUrl}/assets/workbench.js`)
    assert.equal(jsRes.status, 200)
    const js = await jsRes.text()
    assert.ok(js.length > 50_000)

    // Missing token rejected
    const unauth = await fetch(`${srv.baseUrl}/api/workbench/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agy-media': '1' },
      body: JSON.stringify({ action: 'list' }),
    })
    assert.equal(unauth.status, 401)

    // Authorized list -> create -> get
    const headers = {
      'content-type': 'application/json',
      'x-agy-media': '1',
      'x-sidecar-token': token,
    }
    const listRes = await fetch(`${srv.baseUrl}/api/workbench/actions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'list' }),
    })
    assert.equal(listRes.status, 200)
    const listJson = await listRes.json()
    assert.equal(listJson.ok, true)
    assert.equal(listJson.value.projects.length, 0)

    const createRes = await fetch(`${srv.baseUrl}/api/workbench/actions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'create',
        fields: { template: 'product', title: 'HTTP测试', body: '正文测试', format: 'portrait', duration: 5 },
      }),
    })
    const created = (await createRes.json()).value
    assert.equal(created.revision, 1)

    // Upload PNG and read back exact bytes
    const uploadRes = await fetch(`${srv.baseUrl}/api/workbench/upload`, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-agy-media': '1',
        'x-sidecar-token': token,
        'x-project-id': created.id,
        'x-project-revision': String(created.revision),
        'x-file-name': encodeURIComponent('cover.png'),
      },
      body: PNG_1X1,
    })
    assert.equal(uploadRes.status, 200)
    const uploadedProject = (await uploadRes.json()).value
    assert.equal(uploadedProject.assets.length, 1)

    const assetId = uploadedProject.assets[0].id
    const assetRes = await fetch(`${srv.baseUrl}/api/workbench?id=${created.id}&kind=asset&asset=${assetId}&token=${token}`)
    assert.equal(assetRes.status, 200)
    const downloaded = Buffer.from(await assetRes.arrayBuffer())
    assert.deepEqual(downloaded, PNG_1X1)

    // Prefs persistence
    const savePrefsRes = await fetch(`${srv.baseUrl}/api/prefs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sidecar-token': token },
      body: JSON.stringify({ style: 'claude', font: 'arcade' }),
    })
    assert.equal(savePrefsRes.status, 200)
    const readPrefsRes = await fetch(`${srv.baseUrl}/api/prefs?token=${token}`)
    const prefsJson = await readPrefsRes.json()
    assert.equal(prefsJson.prefs.style, 'claude')
    assert.equal(prefsJson.prefs.font, 'arcade')

    // Reject external non-loopback URLs
    const badExternal = await fetch(`${srv.baseUrl}/api/open-external`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sidecar-token': token },
      body: JSON.stringify({ url: 'https://evil.example/phish' }),
    })
    assert.equal(badExternal.status, 400)
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

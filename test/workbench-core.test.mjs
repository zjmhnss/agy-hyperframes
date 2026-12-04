import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MediaStore, MediaWorkbench, MEDIA_TEMPLATES } from '../lib/index.js'

test('MediaStore CRUD, revision conflict, archive/restore, and ZIP source export', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-hf-core-'))
  try {
    const store = new MediaStore('hyperframes', root)
    const created = await store.create({
      template: 'title',
      title: '测试标题卡',
      body: '第一行介绍文字',
      format: 'landscape',
      duration: 6,
    })
    assert.equal(created.revision, 1)
    assert.equal(created.title, '测试标题卡')

    const updated = await store.update(created.id, 1, {
      template: 'product',
      title: '更新后标题',
      body: '更新后正文',
      format: 'square',
      duration: 8,
    })
    assert.equal(updated.revision, 2)

    await assert.rejects(
      () => store.update(created.id, 1, {
        template: 'product',
        title: '过期修订',
        body: '应该失败',
        format: 'square',
        duration: 8,
      }),
      err => err?.status === 409
    )

    const wb = new MediaWorkbench('hyperframes', root, { token: 'secret-1' })
    const zipRes = await wb.fetch(new Request(`http://127.0.0.1/api/workbench?id=${created.id}&kind=source&token=secret-1`))
    assert.equal(zipRes.status, 200)
    assert.equal(zipRes.headers.get('content-type'), 'application/zip')
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer())
    assert.equal(zipBytes[0], 0x50) // 'P'
    assert.equal(zipBytes[1], 0x4b) // 'K'

    await store.archive(created.id, 2, false)
    assert.equal((await store.list(false)).length, 0)
    assert.equal((await store.list(true)).length, 1)

    await store.archive(created.id, 2, true)
    assert.equal((await store.list(false)).length, 1)
    assert.ok(MEDIA_TEMPLATES.length === 3)
    wb.dispose()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

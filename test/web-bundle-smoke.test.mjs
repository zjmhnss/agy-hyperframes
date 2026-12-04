import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('web/workbench.js parses cleanly and has no DSH host leftovers', () => {
  const bundle = readFileSync(join(root, 'web/workbench.js'), 'utf8')
  assert.ok(bundle.length > 100_000)
  assert.doesNotThrow(() => new vm.Script(bundle))
  assert.equal(bundle.includes('__ENGINE__'), false)
  assert.equal(bundle.includes('__ModuleLoader__'), false)
  assert.equal(bundle.includes('__stardustUpdatesGuard'), false)
  assert.equal(bundle.includes('dsh-app://'), false)
  assert.equal(bundle.includes('x-dsh-media'), false)
})

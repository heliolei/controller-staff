// #147: the status bar's Claude build tag. Hidden only when the server positively reports the session on the installed
// build (version === latest) with its binary on disk and the restart scope on; every other answer keeps the tag as it
// was, and a session that is behind keeps its warning. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { versionTag } from '../src/lib/restartTag.ts'

test('on the installed build, binary on disk: no tag', () => {
  assert.equal(versionTag({ version: '2.1.319', latest: '2.1.319', ok: false, scope: true }), null)
  assert.equal(versionTag({ version: '2.1.319', latest: '2.1.319' }), null)   // scope not sent: not "off"
})

test('behind: the warning reads as before, in the warning colour', () => {
  const t = versionTag({ version: '2.1.310', latest: '2.1.319', ok: true, scope: true })
  assert.deepEqual([t.text, t.behind], ['Running 2.1.310 · installed 2.1.319', true])
  assert.match(t.title, /still runs the build it was started on/)
  const d = versionTag({ version: '2.1.310', latest: '2.1.319', deleted: true })
  assert.deepEqual([d.text, d.behind], ['Running 2.1.310 · installed 2.1.319 ⚠', true])
  assert.match(d.title, /binary is already deleted/)
})

test('any other answer keeps the tag as it was: installed build unknown, binary deleted, scope off', () => {
  assert.deepEqual([versionTag({ version: '2.1.319' }).text, versionTag({ version: '2.1.319' }).behind], ['Claude 2.1.319', false])
  assert.equal(versionTag({ version: '2.1.319', latest: '' }).text, 'Claude 2.1.319')
  assert.equal(versionTag({ version: '2.1.319', latest: '2.1.319', deleted: true }).text, 'Claude 2.1.319 ⚠')
  assert.equal(versionTag({ version: '2.1.319', latest: '2.1.319', scope: false }).text, 'Claude 2.1.319')
  assert.match(versionTag({ version: '2.1.319' }).title, /installed: \?/)
})

test('no answer or no version: no tag', () => {
  assert.equal(versionTag(null), null)
  assert.equal(versionTag({ latest: '2.1.319' }), null)
})

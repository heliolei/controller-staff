// #237 (B301) / #238: the alert when the board server stops answering. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { serverDown } from '../src/lib/outage.ts'

test('no board-server-down alert on a machine without tmux: Setup status says tmux is missing', () => {
  assert.equal(serverDown({ up: false, tmux: 'missing', ever_seen: false }), null)
  assert.equal(serverDown({ up: false, tmux: 'missing', ever_seen: true }, true), null)
})
test('the restore sentence only where this machine has had sessions (#125)', () => {
  assert.deepEqual(serverDown({ up: true, tmux: 'installed', ever_seen: true }), { restore: true })
  assert.deepEqual(serverDown({ up: false, tmux: 'installed', ever_seen: false }), { restore: false })
  assert.deepEqual(serverDown({ up: true }), { restore: true })                      // a server older than #125 / #237: as before
})
test('with no answer yet in this window, what an earlier window remembered counts', () => {
  assert.deepEqual(serverDown(null, true), { restore: true })
  assert.deepEqual(serverDown(null, false), { restore: false })
})

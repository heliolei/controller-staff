// B264 step 3: "Don't auto-sleep" shows at once after a toggle and gives way to board.json once it agrees; the
// automatic-sleep reading split per workspace with its reasons in English. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keptAwake, settleKeepAwake, keepAwakeState, autoFor, autoWhy } from '../src/lib/keepawake.ts'

test('the local value wins until board.json says the same, then board.json alone holds', () => {
  assert.equal(keptAwake({}, 'W', { role: 'r', keep_awake: true }), true)
  assert.equal(keptAwake({ 'W/r': false }, 'W', { role: 'r', keep_awake: true }), false)
  assert.equal(keptAwake({ 'W/r': true }, 'W', { role: 'r' }), true)
  settleKeepAwake('W', [{ role: 'r', keep_awake: false }]); assert.deepEqual(keepAwakeState(), {})
})
test('the reading is split per workspace, and reasons read in English', () => {
  const a = { mode: 'list', days: 3, would_sleep: [{ workspace: 'W', role: 'a', why: '' }, { workspace: 'V', role: 'b', why: '' }],
    slept: [], skipped: [{ workspace: 'W', role: 'c', why: 'busy' }, { workspace: 'W', role: 'd', why: 'keep-awake' }], deferred: [{ workspace: 'W', role: 'e', why: 'round-cap' }] }
  const r = autoFor(a, 'W')
  assert.deepEqual([r.would.map(x => x.role), r.skipped.map(x => x.role), r.later.map(x => x.role)], [['a'], ['c', 'd'], ['e']])
  assert.equal(autoWhy(r.skipped[0]), 'a turn is running'); assert.equal(autoWhy(r.skipped[1]), "marked Don't auto-sleep")
  assert.equal(autoWhy({ why: 'new-code', reason: 'x' }), 'new-code')
  assert.equal(autoFor(null, 'W'), null)
})

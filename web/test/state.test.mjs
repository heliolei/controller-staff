// #203: a session Claude Code has reported no state for yet is "starting": not free for work, not running, not waiting
// on the user, and drawn as a quiet dot. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stateOf, matches, ACT_LABEL } from '../src/lib/state.ts'

const line = (status, more = {}) => ({ pid: 1, name: 'fix9', role: 'fix9', status, target: 'w:2.%7', fresh: true, state: '', ...more })

test('a starting session is "starting", even when it looks fresh or carries a work order', () => {
  assert.equal(stateOf(line('starting'), undefined, null).act, 'starting')
  assert.equal(stateOf(line('starting', { state: 'assigned 12-07' }), undefined, null).act, 'starting')
  assert.equal(stateOf(line('idle'), undefined, null).act, 'fresh')       // unchanged: a reported idle, fresh session
  assert.ok(ACT_LABEL.starting)
})

test('a starting session is in no filter but All: not ready for work, not running, not waiting on the user', () => {
  const s = stateOf(line('starting'), undefined, null)
  for (const f of ['ready', 'running', 'me', 'ask']) assert.equal(matches(s, f), false, f)
  assert.equal(matches(s, 'all'), true)
})

test('a dialog still wins over starting', () => {
  assert.equal(stateOf(line('starting'), undefined, { k: 'ask' }).act, 'ask')
})

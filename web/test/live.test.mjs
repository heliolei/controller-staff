// #150: the registry's live status laid over board.json, and the state a row then shows. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dropExited, liveLine, overlay, sameActivity } from '../src/lib/live.ts'
import { stateOf, ACT_LABEL, matches } from '../src/lib/state.ts'

const line = (o = {}) => ({ name: 'fix1', status: 'idle', pid: 7, sid: 'A', cwd: 'fix1', role: 'fix1', target: 's:1.0', since: '', last: '', title: '', state: '', fresh: true, ...o })
const live = (o, at = 1000000) => ({ at, lines: { 7: { sid: 'A', status: 'idle', t: 0, ...o } } })
const act = l => stateOf(l, undefined, null).act

test('a line the registry says is busy shows running, though board.json still has it idle and fresh', () => {
  const l = liveLine(line(), live({ status: 'busy', t: 1000500 }))
  assert.equal(l.status, 'busy'); assert.equal(l.fresh, false); assert.equal(act(l), 'busy')
})
test('a turn that began and ended since the collector ran leaves a trace: idle with context, not fresh', () => {
  const l = liveLine(line(), live({ status: 'idle', t: 1004000 }))
  assert.equal(l.fresh, false); assert.equal(act(l), 'idle')
})
test('a fresh line whose status has not moved since the collector ran stays fresh, and is the same object', () => {
  const l0 = line(), l = liveLine(l0, live({ status: 'idle', t: 900000 }))
  assert.equal(l, l0); assert.equal(act(l), 'fresh')
})
test('another session in the same pid, an unknown pid, or no reading at all: board.json stands', () => {
  const l0 = line({ status: 'idle' })
  assert.equal(liveLine(l0, live({ sid: 'B', status: 'busy', t: 1000500 })), l0)
  assert.equal(liveLine(line({ pid: 8 }), live({ status: 'busy' })).status, 'idle')
  assert.equal(liveLine(l0, null), l0); assert.equal(liveLine(l0, undefined), l0)
})
test('a finished turn shows idle at once; a dialog opened since shows as ask with what it waits for', () => {
  assert.equal(act(liveLine(line({ status: 'busy', fresh: false }), live({ status: 'idle', t: 1000500 }))), 'idle')
  const l = liveLine(line({ fresh: false }), live({ status: 'waiting', t: 1000500, what: 'permission' }))
  assert.equal(act(l), 'ask'); assert.deepEqual(l.ask, { what: 'permission', ts: 1000 })
})
test('overlay returns the same board when nothing differs, and sameActivity sees a change of status only', () => {
  const b = { generated: 'g', workspaces: { w: { lines: [line()] }, v: { lines: [line({ pid: 9, sid: 'Z' })] } } }
  assert.equal(overlay(b, live({ t: 900000 })), b); assert.equal(overlay(b, null), b)
  const o = overlay(b, live({ status: 'busy', t: 1000500 }))
  assert.notEqual(o, b); assert.equal(o.workspaces.v, b.workspaces.v); assert.equal(o.workspaces.w.lines[0].status, 'busy')
  assert.equal(b.workspaces.w.lines[0].status, 'idle')   // board.json as fetched is not touched
  assert.ok(sameActivity(o, overlay(b, live({ status: 'busy', t: 1000900 })))); assert.ok(!sameActivity(o, b))
})
test('a fresh line with an assigned work order reads dispatched, and is not offered as ready for new work', () => {
  const s = stateOf(line({ state: 'assigned 2026-11-11 11:17' }), undefined, null)
  assert.equal(s.act, 'dispatched'); assert.equal(ACT_LABEL[s.act], 'dispatched · not started'); assert.ok(!matches(s, 'ready'))
  assert.equal(act(line({ state: 'delivered 2026-11-07' })), 'fresh')
  assert.equal(act(line({ state: 'assigned 2026-11-11 11:17', fresh: false })), 'idle')
  assert.equal(act(liveLine(line({ state: 'assigned 2026-11-11 11:17' }), live({ status: 'busy', t: 1000500 }))), 'busy')
})

// #168
test('dropExited takes the lines whose process ended off the board, keeps a restarting one, and keeps the board object when nothing goes', () => {
  const b = { generated: 1, workspaces: { a: { lines: [line(), line({ pid: 8, name: 'fix2' })] }, c: { lines: [line({ pid: 9 })] } } }
  const d = dropExited(b, [8])
  assert.deepEqual(d.workspaces.a.lines.map(l => l.pid), [7])
  assert.equal(d.workspaces.c, b.workspaces.c)                     // untouched workspaces are the same objects
  assert.equal(b.workspaces.a.lines.length, 2)                     // board.json itself is not changed
  assert.equal(dropExited(b, [8], p => p === 8), b)                // a restart moving pid 8 keeps its line (#36)
  assert.equal(dropExited(b, []), b); assert.equal(dropExited(b, null), b); assert.equal(dropExited(b, [42]), b)
  assert.equal(sameActivity(d, b), false)                          // the page re-renders without the line
})

// #157: the Overview's "Rule violations" block and the wording of a line's Check. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasReadings, violationsOf } from '../src/lib/violations.ts'
import { report, verdict } from '../src/lib/check.ts'

const line = (name, role, pid = 1) => ({ name, role, pid, status: 'idle', cwd: role, target: name + ':0.%1', since: '', last: '', title: '', state: '', sid: name })
const ws = o => ({ root: '/w', tmux: 'w', lines: [line('w', 'controller', 1), line('a', 'fix1', 2)], ...o })
const lint = r => ({ beacon_lint: { by_root: { '/w': { name: 'w', ...r } } } })
const kinds = v => v.map(x => x.kind)

test('a clean reading and one session per role give nothing', () => {
  assert.deepEqual(violationsOf(ws(), lint({ level: '🟢', dead: 0, over: 0, stored_values: 0, pending_14d: 0, off_layout: 0, dead_suspect: 3, pending: 5 })), [])
  assert.equal(hasReadings(ws(), lint({})), true)
})

test('each beacon problem is one item with its count and what to do; a suspect pointer and a young ruling are none', () => {
  const v = violationsOf(ws(), lint({ dead: 2, over: 1, stored_values: 2, pending_14d: 1, oldest_pending_d: 21, off_layout: 3, dead_suspect: 1, pending: 5 }))
  assert.deepEqual(kinds(v), ['dead', 'over', 'stored_values', 'pending_14d', 'off_layout'])
  assert.equal(v[0].text, '2 dead pointers in the beacons'); assert.equal(v[1].text, '1 beacon file over the size budget')
  assert.equal(v[3].text, '1 ruling waiting for more than 14 days (oldest: 21 d)')
  assert.ok(v.every(x => x.scope === 'workspace' && x.fix.length > 10))
})

test('two live sessions in one role directory are named; the controller role counts too', () => {
  const v = violationsOf(ws({ lines: [line('w', 'controller', 1), line('a', 'fix1', 2), line('b', 'fix1', 3), line('w2', 'controller', 4)] }), null)
  assert.deepEqual(kinds(v), ['two_live', 'two_live'])
  assert.equal(v[1].text, '2 live sessions in the role directory fix1: a, b')
  assert.deepEqual(violationsOf(ws({ lines: [line('a', 'fix1', 2), line('gone', 'fix1', 0)] }), null), [])   // no pid: not a live session
})

test('a changed frozen baseline or guard is shown in every workspace, marked as the platform\'s', () => {
  const h = { frozen: { warn: true, items: [{ check: 'entries', status: 'changed' }] }, guard_integrity: { changed: true, items: [{ path: 'p', status: 'changed' }] } }
  const v = violationsOf(ws(), h)
  assert.deepEqual(v.map(x => [x.kind, x.scope]), [['frozen', 'platform'], ['guard', 'platform']])
  assert.match(v[0].text, /entries \(changed\)/); assert.match(v[0].fix, /frozen-accept/); assert.match(v[1].fix, /integrity --accept/)
  assert.deepEqual(violationsOf(ws(), { frozen: { warn: false, items: [] }, guard_integrity: { changed: false, items: [] } }), [])
})

test('no reading, no health, the "other sessions" pseudo-workspace: nothing, and it says there is no reading', () => {
  assert.deepEqual(violationsOf(ws(), null), []); assert.deepEqual(violationsOf(ws(), { beacon_lint: null }), [])
  assert.deepEqual(violationsOf(ws({ other: true, root: '', lines: [line('x', 'r', 1), line('y', 'r', 2)] }), null), [])
  assert.deepEqual(violationsOf(null, null), []); assert.equal(hasReadings(ws(), null), false)
})

test('a check is worded in one sentence; the script\'s lines stay as written', () => {
  const ok = { ran: true, verb: 'check-clear', tool: 'line-clear', version: 'v4.58', rc: 0, lines: ['target=%0', 'line-clear: --dry-run,到此为止'], cut: 0 }
  const no = { ran: true, verb: 'check-close', tool: 'line-close', version: 'v4.58', rc: 9, lines: ['line-close: 拒绝 —— 输入框有未发草稿,不关(也不替你删):❯ half'], cut: 2 }
  assert.equal(verdict('Clear', ok), 'Clear: nothing stands in the way.'); assert.equal(verdict('Close', no), 'Close: refused (exit 9).')
  const r = report([{ word: 'Clear', r: ok }, { word: 'Close', r: no }])
  assert.deepEqual(r.body, ['Clear: nothing stands in the way.', 'Close: refused (exit 9).'])
  assert.equal(r.pre, '$ line-clear --dry-run · v4.58\ntarget=%0\nline-clear: --dry-run,到此为止\n\n$ line-close --dry-run · v4.58\n… 2 more lines above\nline-close: 拒绝 —— 输入框有未发草稿,不关(也不替你删):❯ half')
})

test('a check that did not run says why and shows no output', () => {
  const r = report([{ word: 'Clear', r: { ran: false, verb: 'check-clear', reason: 'this workspace has no _beacons/bin/line-clear' } }])
  assert.deepEqual(r, { body: ['Clear: not checked. this workspace has no _beacons/bin/line-clear'], pre: '' })
})

// #209: asleep lines: days asleep, the workspace's home label, the work order row. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asleepDays, asleepLabel, asleepWork, wsAsleepDays } from '../src/lib/asleep.ts'

const NOW = new Date(2026, 11, 9, 12, 0).getTime(), D = 86400, t = NOW / 1000
const a = (o) => ({ role: 'line1', cwd: '_lines/line1', last: t - 3.5 * D, days: 3, sid: 'x', title: '', state: '', ...o })
const ws = (o) => ({ root: '/w', tmux: '', lines: [], ...o })

test('days are whole days since last active, never negative, null when unknown', () => {
  assert.equal(asleepDays(a(), NOW), 3)
  assert.equal(asleepDays(a({ last: t - 600 }), NOW), 0)
  assert.equal(asleepDays(a({ last: t + 600 }), NOW), 0)
  assert.equal(asleepDays(a({ last: null }), NOW), null)
})

test('a workspace slept as long as its most recently active line', () => {
  assert.equal(wsAsleepDays(ws({ asleep: [a(), a({ role: 'controller', last: t - 1.2 * D }), a({ last: null })] }), NOW), 1)
  assert.equal(wsAsleepDays(ws({ asleep: [a({ last: null })] }), NOW), null)
  assert.equal(wsAsleepDays(ws({}), NOW), null)
})

test('home label only for a workspace with no session running and some lines', () => {
  assert.equal(asleepLabel(ws({ asleep: [a()] }), NOW), 'asleep · 3 d')
  assert.equal(asleepLabel(ws({ asleep: [a({ last: null })] }), NOW), 'asleep')
  assert.equal(asleepLabel(ws({ asleep: [a()], lines: [{ role: 'controller' }] }), NOW), null)
  assert.equal(asleepLabel(ws({ asleep: [] }), NOW), null)
  assert.equal(asleepLabel(ws({ other: true, asleep: [a()] }), NOW), null)
})

test('work order row: title and state; none said for a line, nothing for the controller', () => {
  assert.equal(asleepWork(a({ title: 'Add mean', state: 'delivered' })), 'Add mean · delivered')
  assert.equal(asleepWork(a({ title: 'Add mean' })), 'Add mean')
  assert.equal(asleepWork(a()), 'no work order')
  assert.equal(asleepWork(a({ role: 'controller' })), '')
})

test('#210 wake answers in one line', async () => {
  const { wakeMsg } = await import('../src/lib/asleep.ts')
  assert.deepEqual(wakeMsg({ ran: true, verb: 'wake', stage: 'started', mode: 'resume', secs: 12.4 }), { text: 'Resumed its conversation in 12 s', ok: true })
  assert.equal(wakeMsg({ ran: true, verb: 'wake', stage: 'started', mode: 'fresh', sent: true, secs: 6, note: 'no conversation record of this line was found on disk' }).text,
    'Started a clean session, /boot sent in 6 s · no conversation record of this line was found on disk')
  const tr = wakeMsg({ ran: true, verb: 'wake', stage: 'trust', tmux: 'harmean', attach: 'tmux attach -t harmean' })
  assert.equal(tr.ok, false); assert.match(tr.text, /trust this folder: answer it in a terminal \(tmux attach -t harmean\)/)
  assert.match(wakeMsg({ ran: true, verb: 'wake', stage: 'waiting', secs: 60, attach: 'tmux attach -t x' }).text, /^Still starting after 60 s/)
  assert.equal(wakeMsg({ ran: false, verb: 'wake', reason: 'a tmux session named x exists already' }).text, 'Not woken: a tmux session named x exists already')
})

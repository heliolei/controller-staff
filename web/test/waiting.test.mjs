// #156: the "Waiting for you" list: one item's date, question and advice, whose it is, and the counts. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { itemsOf, parseItem, waitedFor, waitingCount, waitingFor, waitingTotal } from '../src/lib/waiting.ts'
import { stateOf } from '../src/lib/state.ts'

const NOW = new Date(2026, 10, 14, 19, 0).getTime()   // 2026-11-14 19:00 local
const p = (text, role = 'controller') => parseItem({ role, text }, NOW)
const ws = o => ({ root: '/w', tmux: 'w', lines: [], ...o })

test('date, question and advice are split; the advice marker can be Chinese or English', () => {
  const x = p('11-14 · 删 GitHub 上的 web-app-old 仓?建议:删(本地存档已做)')
  assert.deepEqual([x.date, x.days, x.q, x.advice], ['11-14', 0, '删 GitHub 上的 web-app-old 仓?', '删(本地存档已做)'])
  const y = p('11-11 · Rename the repo? Suggested: yes, rename')
  assert.deepEqual([y.days, y.q, y.advice, waitedFor(y)], [3, 'Rename the repo?', 'yes, rename', '3 d'])
})

test('an item with no date or no advice still shows; its full text is kept for the tooltip', () => {
  const x = p('look at the Mac window and say so')
  assert.deepEqual([x.date, x.days, x.q, x.advice, waitedFor(x)], ['', null, 'look at the Mac window and say so', '', ''])
  assert.equal(p('11-14 · ship **v2**?').full, '11-14 · ship **v2**?')
  assert.equal(waitedFor(p('11-14 · today')), 'today')
})

test('a date later than today belongs to last year; a full date is taken as written; a number that is no date is text', () => {
  assert.equal(p('12-30 · asked before new year').days, 319)
  assert.equal(p('2026-11-01 · with a year').days, 13)
  assert.equal(p('99-99 · not a date').q, '99-99 · not a date')
})

test('a selected line gets its own items first, the others after, controller first', () => {
  const w = ws({ waiting: [{ role: 'fix1', text: 'a' }, { role: 'controller', text: 'b' }, { role: 'fix2', text: 'c' }, { role: 'controller', text: 'd' }] })
  const f = waitingFor(w, 'fix2', NOW)
  assert.deepEqual(f.mine.map(x => x.q), ['c'])
  assert.deepEqual(f.others.map(x => x.role + ':' + x.q), ['controller:b', 'controller:d', 'fix1:a'])
  const none = waitingFor(w, null, NOW)
  assert.deepEqual([none.mine.length, none.others.length], [0, 4])
  assert.deepEqual(waitingFor(ws({}), 'fix1', NOW), { mine: [], others: [] })
})

test('counts: per line, and over every workspace; a board.json from before #156 counts the controller list', () => {
  const a = ws({ waiting: [{ role: 'controller', text: 'b' }, { role: 'fix1', text: 'a' }, { role: 'fix1', text: 'c' }] }), old = ws({ pending: ['x', 'y'] })
  assert.deepEqual([waitingCount(a, 'fix1'), waitingCount(a, 'controller'), waitingCount(a, 'monitor'), waitingCount(old, 'controller')], [2, 1, 0, 2])
  assert.deepEqual(itemsOf(old), [{ role: 'controller', text: 'x' }, { role: 'controller', text: 'y' }])
  assert.equal(waitingTotal({ generated: '', workspaces: { a, old, empty: ws({ waiting: [] }) } }), 5)
  assert.equal(waitingTotal(null), 0)
})

test('a staff line with items of its own shows "your ruling · n" like the controller does', () => {
  const l = { name: 'fix1', status: 'idle', pid: 7, sid: 'A', cwd: 'fix1', role: 'fix1', target: 's:1.0', since: '', last: '', title: '', state: '', fresh: false }
  const w = ws({ waiting: [{ role: 'fix1', text: 'a' }, { role: 'fix1', text: 'b' }, { role: 'controller', text: 'c' }] })
  assert.equal(stateOf(l, w, null).tag, 'your ruling · 2')
  assert.equal(stateOf({ ...l, role: 'controller' }, w, null).tag, 'your ruling · 1')
  assert.equal(stateOf({ ...l, role: 'monitor' }, w, null).tag, '')
})

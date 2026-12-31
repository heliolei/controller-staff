// #215: a refresh never turns a live session's tab into the "session ended / asleep" placeholder unless the board says
// the line is down (asleep / closed), and never leaves curT naming a tab that is not open. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pruneList } from '../src/lib/prune.ts'

const line = (o = {}) => ({ name: 'outline-draft', status: 'busy', pid: 3708242, sid: 'S', cwd: '_lines/outline-draft', role: 'outline-draft', target: 'outline-draft:1.%42', since: '', last: '', title: '', state: '', fresh: false, ...o })
const ws = (lines, o = {}) => ({ root: '/w', tmux: '', shell: 'w', lines, pending: [], waiting: [], handoff: null, asleep: [], closed: [], ...o })
const tab = (o = {}) => ({ id: 'tab1', t: 'outline-draft:1.%42', name: 'outline-draft', mode: 'term', pid: 3708242, role: 'outline-draft', ...o })
let n = 0
const ctx = (w, o = {}) => ({ w, live: x => ({ l: w.lines.find(l => x.pid != null ? l.pid === x.pid : l.target === x.t) || null, pid: x.pid }),
  moving: () => false, newId: () => 'new' + (++n), now: 1000, isFile: t => !!t && t.startsWith('f:'), gen: 'g1', sleptHere: () => false, ...o })

test('a line missing from one round keeps its tab exactly as it was, and the next round changes nothing', () => {
  const t0 = [tab()], cur = t0[0].t
  const r1 = pruneList(t0, cur, ctx(ws([])))                          // round 1: not listed (no asleep / closed either)
  assert.equal(r1.changed, false); assert.equal(r1.tabs[0], t0[0]); assert.equal(r1.tabs[0].ended, undefined); assert.equal(r1.curT, cur)
  const r2 = pruneList(r1.tabs, r1.curT, ctx(ws([line()])))            // round 2: back on the same pane
  assert.equal(r2.changed, false); assert.equal(r2.tabs[0].id, 'tab1'); assert.equal(r2.tabs[0].ended, undefined); assert.equal(r2.curT, cur)
})
test('the placeholder shows only once two board.json rounds in a row list the line asleep or closed', () => {
  for (const o of [{ asleep: [{ role: 'outline-draft', cwd: '', last: null, days: 0, sid: 'S', title: '', state: '' }] },
                   { closed: [{ role: 'outline-draft', cwd: '', last: null, title: '', state: 'delivered' }] }]) {
    const r1 = pruneList([tab()], 'outline-draft:1.%42', ctx(ws([], o)))
    assert.equal(r1.tabs[0].ended, undefined); assert.equal(r1.tabs[0].downGen, 'g1')            // round 1: counted, not shown
    const again = pruneList(r1.tabs, r1.curT, ctx(ws([], o)))                                       // a health poll on the same round
    assert.equal(again.changed, false); assert.equal(again.tabs[0].ended, undefined)
    const r2 = pruneList(r1.tabs, r1.curT, ctx(ws([], o), { gen: 'g2' }))                          // round 2
    assert.equal(r2.tabs.length, 1); assert.equal(r2.tabs[0].ended, 1000); assert.equal(r2.curT, 'outline-draft:1.%42')
  }
})
test('a line down for one round and back the next never shows the placeholder, and the count starts again', () => {
  const o = { closed: [{ role: 'outline-draft', cwd: '', last: null, title: '', state: 'delivered' }] }
  const r1 = pruneList([tab()], 'outline-draft:1.%42', ctx(ws([], o)))
  const r2 = pruneList(r1.tabs, r1.curT, ctx(ws([line()]), { gen: 'g2' }))
  assert.equal(r2.tabs[0].ended, undefined); assert.equal(r2.tabs[0].downGen, null); assert.equal(r2.tabs[0].id, 'tab1')
  const r3 = pruneList(r2.tabs, r2.curT, ctx(ws([], o), { gen: 'g3' }))
  assert.equal(r3.tabs[0].ended, undefined)                                                         // a new first round, not a second
})
test('a line this page put to sleep shows the placeholder at once', () => {
  const o = { asleep: [{ role: 'outline-draft', cwd: '', last: null, days: 0, sid: 'S', title: '', state: '', slept: 1 }] }
  const r = pruneList([tab()], 'outline-draft:1.%42', ctx(ws([], o), { sleptHere: role => role === 'outline-draft' }))
  assert.equal(r.tabs[0].ended, 1000)
})
test('a round on another tmux server (every line listed without a pane) leaves the tabs as they were', () => {
  const r = pruneList([tab()], 'outline-draft:1.%42', ctx(ws([line({ target: null })])))
  assert.equal(r.tabs[0].ended, undefined); assert.equal(r.tabs[0].t, 'outline-draft:1.%42'); assert.equal(r.curT, 'outline-draft:1.%42')
})
test('an ended tab whose line runs again on the same pane follows it in place: one tab, shown, terminal reconnects', () => {
  const r = pruneList([tab({ ended: 5 })], 'outline-draft:1.%42', ctx(ws([line()])))
  assert.equal(r.tabs.length, 1); assert.equal(r.tabs[0].ended, null); assert.notEqual(r.tabs[0].id, 'tab1')   // fresh id = fresh terminal
  assert.equal(r.curT, 'outline-draft:1.%42')
})
test('an ended tab gives way when another tab already shows the new session', () => {
  const r = pruneList([tab({ ended: 5, t: 'old:1.%1', id: 'a' }), tab({ id: 'b', pid: 77 })], 'old:1.%1', ctx(ws([line({ pid: 77 })])))
  assert.deepEqual(r.tabs.map(x => x.id), ['b']); assert.equal(r.curT, 'outline-draft:1.%42')
})
test('curT never names a session tab that is not open (falls back to the Overview); a file tab key is left alone', () => {
  assert.equal(pruneList([tab()], 'gone:1.%9', ctx(ws([line()]))).curT, null)
  assert.equal(pruneList([tab()], 'f:/w/x.md', ctx(ws([line()]))).curT, 'f:/w/x.md')
})
test('a session with no role (outside a workspace) still closes its tab when it is gone, and the Overview shows', () => {
  const r = pruneList([tab({ role: null })], 'outline-draft:1.%42', ctx(ws([])))
  assert.equal(r.tabs.length, 0); assert.equal(r.curT, null)
})
test('B285: a line restarted by hand in the tab\'s pane gives the tab its new pid (same tab, same terminal), so a saved tab still finds it', () => {
  const r = pruneList([tab()], 'outline-draft:1.%42', ctx(ws([line({ pid: 999 })])))
  assert.equal(r.changed, true); assert.equal(r.tabs.length, 1)
  assert.deepEqual([r.tabs[0].id, r.tabs[0].t, r.tabs[0].pid, r.tabs[0].ended], ['tab1', 'outline-draft:1.%42', 999, undefined]); assert.equal(r.curT, 'outline-draft:1.%42')
  assert.equal(pruneList(r.tabs, r.curT, ctx(ws([line({ pid: 999 })]))).changed, false)              // settled: the next refresh changes nothing
})
test('B285: another role now in the tab\'s pane, or its own role in another pane, is not taken for its session', () => {
  for (const l of [line({ pid: 999, role: 'fix1' }), line({ pid: 999, target: 'outline-draft:2.%50' })]) {
    const r = pruneList([tab()], 'outline-draft:1.%42', ctx(ws([l])))
    assert.equal(r.changed, false); assert.equal(r.tabs[0].pid, 3708242)
  }
})

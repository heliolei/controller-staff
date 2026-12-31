// #153: without Ctrl nothing adds a tab; the controller's tab stays, one staff slot is replaced. Run: npm test.
// openLine (store/route.ts) is the one place every entry point ends in; it calls placeTab with the entry's `fresh`
// (Ctrl / middle click). restoreTabs (store/tabs.ts) calls keepTwo. The entries are named after what the user does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeTab, keepTwo, staffSlot } from '../src/lib/tabslot.ts'
import { draftReader, hasDraft, isDraft } from '../src/lib/drafts.ts'

const isCtl = x => x.t === 'ctl'
const tab = (t, o = {}) => ({ t, ...o })
const ts = a => a.map(x => x.t)
// the controller's tab and one staff tab open, the controller's on screen: the usual scene
const two = () => [tab('ctl'), tab('fix1')]
const open = (tabs, cur, t, fresh = false) => placeTab(tabs, cur, tab(t), fresh, isCtl)

for (const [entry, cur] of [
  ['a session name clicked in the controller\'s reply (#143)', 'ctl'],
  ['a notification click (#134)', 'ctl'],
  ['a jump from another workspace or board window (#57)', 'ctl'],
  ['context menu Open as Terminal / Chat', 'fix1'],
  ['a plain sidebar or Overview click (#142)', 'fix1'],
]) {
  test(entry + ': without Ctrl the staff slot is replaced, 2 tabs, the controller\'s stays', () => {
    const r = open(two(), cur, 'fix2')
    assert.deepEqual(ts(r), ['ctl', 'fix2'])
  })
  test(entry + ': with Ctrl one tab is added', () => {
    const r = open(two(), cur, 'fix2', true)
    assert.deepEqual(ts(r), ['ctl', 'fix1', 'fix2'])
  })
}

test('opening again and again never passes 2 tabs', () => {
  let tabs = []
  for (const t of ['ctl', 'fix1', 'fix2', 'monitor', 'fix1', 'ctl', 'research']) { tabs = open(tabs, tabs.at(-1)?.t ?? null, t); assert.ok(tabs.length <= 2, t) }
  assert.deepEqual(ts(tabs), ['ctl', 'research'])
})
test('a session that has a tab keeps it: the same array comes back', () => {
  const tabs = two(); assert.equal(open(tabs, 'ctl', 'fix1'), tabs); assert.equal(open(tabs, 'fix1', 'ctl', true), tabs)
})
test('the controller is opened beside the staff tab, not into it', () => {
  assert.deepEqual(ts(open([tab('fix1')], 'fix1', 'ctl')), ['fix1', 'ctl'])
})
test('from the Overview (no tab on screen) the last staff tab is replaced', () => {
  assert.deepEqual(ts(open(two(), null, 'fix2')), ['ctl', 'fix2'])
})
test('with Ctrl-opened extras, a plain open replaces the tab on screen and adds none', () => {
  assert.deepEqual(ts(open([tab('ctl'), tab('fix1'), tab('fix2')], 'fix1', 'monitor')), ['ctl', 'monitor', 'fix2'])
})
test('a tab held by a restart is not replaced', () => {
  assert.deepEqual(ts(open([tab('ctl'), tab('fix1', { hold: true })], 'fix1', 'fix2')), ['ctl', 'fix1', 'fix2'])
  assert.equal(staffSlot([tab('ctl'), tab('fix1', { hold: true })], 'fix1', isCtl), -1)
})
test('a workspace without a controller keeps one tab', () => {
  assert.deepEqual(ts(open([tab('a')], 'a', 'b')), ['b'])
})
test('the replaced slot keeps its place', () => {
  const r = open([tab('fix1'), tab('ctl')], 'ctl', 'fix2'); assert.deepEqual(ts(r), ['fix2', 'ctl'])
})

test('reload: five saved tabs come back as the controller\'s and the staff tab that was on screen', () => {
  const saved = [tab('fix1'), tab('ctl'), tab('fix2'), tab('monitor'), tab('research')]
  assert.deepEqual(ts(keepTwo(saved, 'fix2', isCtl)), ['ctl', 'fix2'])
})
test('reload with the controller on screen: its tab and the last staff tab', () => {
  assert.deepEqual(ts(keepTwo([tab('fix1'), tab('ctl'), tab('fix2')], 'ctl', isCtl)), ['ctl', 'fix2'])
})
test('reload: one or two tabs come back as they were', () => {
  assert.deepEqual(ts(keepTwo(two(), 'ctl', isCtl)), ['ctl', 'fix1'])
  assert.deepEqual(ts(keepTwo([tab('fix1')], null, isCtl)), ['fix1'])
  assert.deepEqual(keepTwo([], null, isCtl), [])
})

// #154: a staff tab whose Chat box holds an unsent draft is not taken over
const draft = d => x => d.includes(x.t)
test('the staff tab holds a draft: a plain open adds a tab and leaves that one as it was', () => {
  const tabs = two(), r = placeTab(tabs, 'fix1', tab('fix2'), false, isCtl, draft(['fix1']))
  assert.deepEqual(ts(r), ['ctl', 'fix1', 'fix2']); assert.equal(r[1], tabs[1])
})
test('the staff tab holds a draft and the controller is on screen: still a new tab', () => {
  assert.deepEqual(ts(placeTab(two(), 'ctl', tab('fix2'), false, isCtl, draft(['fix1']))), ['ctl', 'fix1', 'fix2'])
})
test('no draft: the staff tab is taken over as before', () => {
  assert.deepEqual(ts(placeTab(two(), 'fix1', tab('fix2'), false, isCtl, draft([]))), ['ctl', 'fix2'])
})
test('two staff tabs, the one on screen holds a draft: the other one is taken over, no tab added', () => {
  assert.deepEqual(ts(placeTab([tab('ctl'), tab('fix1'), tab('fix2')], 'fix1', tab('monitor'), false, isCtl, draft(['fix1']))), ['ctl', 'fix1', 'monitor'])
})
test('a draft is text that is not empty and not only whitespace', () => {
  assert.equal(isDraft('half a sentence'), true); assert.equal(isDraft('  x\n'), true)
  for (const v of ['', '   ', '\n\t ', null, undefined]) assert.equal(isDraft(v), false)
})
test('a pane\'s reader answers for its tab id only, and is gone once the pane is', () => {
  let v = 'draft'; const off = draftReader('tabA', () => isDraft(v))
  assert.equal(hasDraft('tabA'), true); assert.equal(hasDraft('tabB'), false)
  v = '  '; assert.equal(hasDraft('tabA'), false)
  v = 'again'; off(); assert.equal(hasDraft('tabA'), false)
})

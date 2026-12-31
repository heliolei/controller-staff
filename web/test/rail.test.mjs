// #223: the workspace rail (lib/rail.ts), the layout prefs and the wiring that moved the session list to the right
// sidebar. lib/rail.ts and store/prefs.ts load under node's type stripping; the TSX parts are read as sources. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { railRows, railWaiting, narrowMode, freshSaved, midName, elsewhere, OTHER_WS } from '../src/lib/rail.ts'
import { prefsSlice, panelOpen, panelPage, migratePrefs, PREFS_VERSION } from '../src/store/prefs.ts'

const src = p => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8')
const ws = (n, waiting = []) => ({ root: '/w', tmux: 't', lines: Array.from({ length: n }, (_, i) => ({ name: 'l' + i, role: i ? 'r' + i : 'controller' })), waiting })
const it = (role, text) => ({ role, text })
function slice(init = {}) {
  let st = {}; const set = f => { st = { ...st, ...(typeof f === 'function' ? f(st) : f) } }
  st = { ...prefsSlice(set, () => st), ...init }; return { get: () => st }
}

test('workspaces with a session are listed by key; Other sessions after them; the ones with none fold into Others with their total', () => {
  const W = { 'z-ws': ws(2, [it('controller', 'a')]), 'a-ws': ws(1), [OTHER_WS]: ws(2), 'idle1': ws(0, [it('controller', 'x'), it('fix1', 'y')]), 'idle2': ws(0) }
  const r = railRows(W)
  assert.deepEqual(r.open, [{ k: 'a-ws', n: 0 }, { k: 'z-ws', n: 1 }])
  assert.deepEqual(r.other, { k: OTHER_WS, n: 0 })
  assert.deepEqual(r.closed, [{ k: 'idle1', n: 2 }, { k: 'idle2', n: 0 }])
  assert.equal(r.closedTotal, 2)
})

test('no Other sessions row when nothing runs outside the workspaces; a board.json before #156 counts its pending list', () => {
  const old = { root: '/w', tmux: 't', lines: [{ name: 'c', role: 'controller' }], pending: ['11-02 · one', 'two'] }
  const r = railRows({ old, [OTHER_WS]: ws(0) })
  assert.equal(r.other, null)
  assert.deepEqual(r.open, [{ k: 'old', n: 2 }])
})

test('the hover card lists what waits oldest first, items with no date last in their own order', () => {
  const now = new Date(2026, 11, 10, 12).getTime()
  const w = ws(1, [it('controller', 'no date one'), it('fix1', '12-09 · newer'), it('controller', '11-23 · oldest'), it('csb', 'no date two'), it('oss', '12-01 · middle')])
  assert.deepEqual(railWaiting(w, now).map(x => x.q), ['oldest', 'middle', 'newer', 'no date one', 'no date two'])
  assert.deepEqual(railWaiting(null, now), [])
})

test('narrow windows: the 856 px the user runs and 960 fold both sides, 1280 folds the rail only, 1920 folds nothing', () => {
  assert.deepEqual(narrowMode(856), { compact: true, strip: true })
  assert.deepEqual(narrowMode(960), { compact: true, strip: true })
  assert.deepEqual(narrowMode(1280), { compact: true, strip: false })
  assert.deepEqual(narrowMode(1920), { compact: false, strip: false })
})

test("a switch takes the tabs another window saved, except for the workspace on screen here", () => {
  const mine = { A: 'mine-A', B: 'stale-B' }, stored = { A: 'theirs-A', B: 'theirs-B', C: 'theirs-C' }
  assert.deepEqual(freshSaved(mine, stored, 'A'), { A: 'mine-A', B: 'theirs-B', C: 'theirs-C' })
  assert.deepEqual(freshSaved(mine, undefined, 'A'), mine)
})

test('the default layout keeps the sessions on the left and opens the right sidebar on Workspaces; saved with the other prefs', () => {
  const s = slice().get()
  assert.deepEqual([s.layout, s.files, s.rightTab, s.railTab, s.railRight], ['sessions', true, 'workspaces', 'sessions', true])
  const part = src('store/index.ts').match(/partialize: s => \(\{([\s\S]*?)\}\)/)[1]
  for (const k of ['layout', 'railTab', 'railRight', 'files', 'rightTab']) assert.match(part, new RegExp('\\b' + k + ': s\\.' + k + '\\b'), k)
  assert.doesNotMatch(part, /\bpeek\b/)   // the narrow window's peek is not saved
})

test('prefs stored before the swap (version 0) move to the default layout with Workspaces open, whatever they held', () => {
  for (const old of [{ layout: 'rail', files: false, rightTab: 'files' }, { layout: 'classic', files: false, rightTab: 'outline' }, {}])
    assert.deepEqual((({ layout, files, rightTab }) => ({ layout, files, rightTab }))(migratePrefs({ theme: 'slate', ...old }, 0)), { layout: 'sessions', files: true, rightTab: 'workspaces' })
  assert.equal(migratePrefs({ theme: 'slate' }, 0).theme, 'slate')
  const kept = { layout: 'rail', files: false }; assert.equal(migratePrefs(kept, 1), kept)
  assert.match(src('store/index.ts'), /version: PREFS_VERSION, migrate:/)
  assert.equal(PREFS_VERSION, 4)
})

test("each layout keeps its own right sidebar: Ctrl+Shift+E and the page buttons touch only the current one's", () => {
  const s = slice({ layout: 'rail', files: false, rightTab: 'outline' })
  s.get().toggleFiles(); assert.deepEqual([s.get().railRight, s.get().files], [false, false])
  s.get().setRightTab('files'); assert.deepEqual([s.get().railTab, s.get().rightTab], ['files', 'outline'])
  s.get().setLayout('sessions'); s.get().toggleFiles(); s.get().setRightTab('files')
  assert.deepEqual([s.get().railRight, s.get().files, s.get().rightTab, s.get().railTab], [false, true, 'files', 'files'])
})

test("panelOpen / panelPage read the current layout; each lands on its own first page, never the other's", () => {
  assert.equal(panelOpen({ layout: 'rail', railRight: true, files: false }), true)
  assert.equal(panelOpen({ layout: 'sessions', railRight: true, files: false }), false)
  assert.equal(panelPage({ layout: 'sessions', rightTab: 'sessions', railTab: 'files' }), 'workspaces')
  assert.equal(panelPage({ layout: 'rail', rightTab: 'files', railTab: 'workspaces' }), 'sessions')
  assert.equal(panelPage({ layout: 'rail', rightTab: 'files', railTab: 'sessions' }), 'sessions')
  const r = slice({ layout: 'rail', railRight: false, railTab: 'sessions' })   // the Chat outline button in the rail layout
  r.get().showOutline(); assert.deepEqual([r.get().railRight, r.get().railTab], [true, 'outline'])
  r.get().showOutline(); assert.deepEqual([r.get().railRight, r.get().railTab], [false, 'outline'])
})

test('narrow default layout: the right sidebar folds away below 1440 (no strip), the tab row button carries the count waiting elsewhere', () => {
  assert.deepEqual(narrowMode(856, 'sessions'), { compact: false, strip: true })
  assert.deepEqual(narrowMode(1280, 'sessions'), { compact: false, strip: true })
  assert.deepEqual(narrowMode(1920, 'sessions'), { compact: false, strip: false })
  assert.equal(elsewhere({ A: ws(1, [it('c', 'x'), it('c', 'y')]), B: ws(0, [it('c', 'z')]), C: ws(1) }, 'A'), 1)
  const files = src('components/workspace/Files.tsx'), tabs = src('components/workspace/Tabs.tsx')
  assert.match(files, /if \(strip && !peek\) return rail \? <Strip [^\n]*: null/)
  assert.match(tabs, /id="wsbtn"/)
  assert.match(tabs, /st\.setRightTab\('workspaces'\); st\.setPeek\(true\)/)
  assert.match(files, /tabNow === 'workspaces' \? <div className="min-h-0 flex-1 overflow-auto"><Rail k=\{k\} compact=\{false\} inPanel \/>/)
})

test('one session list: the classic sidebar and the right Sessions page both mount SessionList; the page picks Rail or Sidebar by layout', () => {
  assert.match(src('components/workspace/Sidebar.tsx'), /<WsHead k=\{k\} \/>\s*<SessionList k=\{k\} \/>/)
  assert.match(src('components/workspace/Files.tsx'), /<WsHead k=\{k\} \/><SessionList k=\{k\} \/>.*<Waiting k=\{k\} \/>.*<SessionCard k=\{k\} \/>/)
  assert.match(src('components/workspace/Workspace.tsx'), /rail \? <Rail k=\{k\} compact=\{nm\.compact\} \/> : <Sidebar k=\{k\} \/>/)
  assert.match(src('components/workspace/SessionList.tsx'), /data-sessions className="sl /)
})

test("right-click on a session row, an asleep row or the workspace header works wherever the list is; a rail row offers a new window", () => {
  const cm = src('components/chrome/ContextMenu.tsx')
  assert.doesNotMatch(cm, /#side /)
  assert.match(cm, /'\[data-sessions\] \.l\[data-i\],#dash tr\[data-t\]'/)
  assert.match(cm, /'\[data-sessions\] \[data-asleep\]'/)
  assert.match(cm, /'Open in a new window', act: \(\) => S\(\)\.railGo\(k, true\)/)
  assert.match(cm, /rail \? 'Sessions on the left' : 'Workspaces on the left'/)
  assert.doesNotMatch(cm, /Classic layout/)
  assert.match(cm, /'#rail \[data-ws\],#wslist \[data-ws\]'/)
})

test('a rail click lands on the controller with the keyboard in it; a locked window moves its lock; Ctrl / middle click opens a window', () => {
  const r = src('store/route.ts'), body = r.slice(r.indexOf('railGo: (ws, win) =>'))
  assert.match(body, /if \(win\) \{ void openWindow\(ws, ctl\); return \}/)
  assert.match(body, /if \(s\.lockWs\) get\(\)\.setLock\(ws\)/)
  assert.match(body, /pendOpen: ctl \? \{ ws, t: ctl\.target!, name: ctl\.name \} : null, focusT: ctl \? ctl\.target : null/)
  assert.ok(body.indexOf('setLock(ws)') < body.indexOf('location.hash = wsHash(ws)'), 'the lock moves before the hash, or route() sends the window back')
  const rail = src('components/workspace/Rail.tsx')
  assert.match(rail, /railGo\(x\.k, e\.ctrlKey \|\| e\.metaKey\)/)
  assert.match(rail, /if \(e\.button === 1\) \{ e\.preventDefault\(\); leave\(\); railGo\(x\.k, true\) \}/)
  assert.match(src('components/workspace/Terminal.tsx'), /postMessage\(\{ cs: 'focus' \}, TTYD\)/)
})

test("a narrow rail cuts names in the middle, so the user's workspaces that share a start stay apart; short names stay whole", () => {
  const names = ['datapipeline_ingest_study', 'datapipeline_ws_paper', 'data-pipeline-agent', 'web_app_booking_widgets', 'web_app_booking_survey', 'paper-draft-v2', 'paper-draft-release', '2_side_project']
  const cut = names.map(n => midName(n))
  assert.equal(new Set(cut).size, names.length)
  for (const c of cut) assert.ok(c.length <= 14, c)
  assert.equal(midName('paper-draft-v2'), 'paper-draft-v2')
  assert.equal(midName('datapipeline_ws_paper'), 'datapi…s_paper')
  assert.doesNotMatch(src('components/workspace/Rail.tsx'), /!compact && <span className="min-w-0 flex-1 truncate">/)   // ruling 12-10: never icons only
})

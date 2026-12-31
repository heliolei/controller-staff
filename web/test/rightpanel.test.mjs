// #205: the right sidebar's two pages, Files and Outline; the Chat view lost its own outline column. prefs.ts and
// lib/outline.ts load under node's type stripping; the TSX parts are read as sources. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs, { readFileSync } from 'node:fs'
import { prefsSlice } from '../src/store/prefs.ts'
import { outline, outlinePick } from '../src/lib/outline.ts'

const src = p => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8')
function slice(init = {}) {   // the prefs slice on a plain object, as zustand would drive it
  let st = {}; const set = f => { st = { ...st, ...(typeof f === 'function' ? f(st) : f) } }
  st = { ...prefsSlice(set, () => st), ...init }; return { get: () => st }
}

test('the page last chosen is saved with the other prefs; the old outline column pref is gone', () => {
  const s = slice({ layout: 'sessions' }); assert.equal(s.get().rightTab, 'workspaces')   // first run: Workspaces (#223)
  s.get().setRightTab('outline'); assert.equal(s.get().rightTab, 'outline')
  const part = src('store/index.ts').match(/partialize: s => \(\{([\s\S]*?)\}\)/)[1]
  for (const k of ['rightTab', 'files', 'filesW', 'filesSort']) assert.match(part, new RegExp('\\b' + k + ': s\\.' + k + '\\b'), k)
  assert.doesNotMatch(src('store/prefs.ts') + part, /chatOutline|toggleOutline/)
})

test("the Chat page's outline button opens the sidebar on Outline, and closes it when it is already there", () => {
  const s = slice({ layout: 'sessions', files: false, rightTab: 'files' })
  s.get().showOutline(); assert.deepEqual([s.get().files, s.get().rightTab], [true, 'outline'])
  s.get().showOutline(); assert.deepEqual([s.get().files, s.get().rightTab], [false, 'outline'])
  const t = slice({ layout: 'sessions', files: true, rightTab: 'files' })   // open on Files: switch the page, keep it open
  t.get().showOutline(); assert.deepEqual([t.get().files, t.get().rightTab], [true, 'outline'])
})

test('a click in a terminal tab turns it to Chat and asks for the prompt by its time; in Chat it scrolls there', () => {
  const it = { ts: '2026-12-08T23:10:00Z', i: 7 }
  assert.deepEqual(outlinePick({ id: 'tab3', mode: 'term' }, it), { toChat: true, jump: { id: 'tab3', ts: it.ts, i: null } })
  assert.deepEqual(outlinePick({ id: 'tab3', mode: 'chat' }, it), { toChat: false, jump: { id: 'tab3', ts: it.ts, i: 7 } })
  const ol = src('components/workspace/Outline.tsx')
  assert.match(ol, /if \(p\.toChat\) S\.setMode\('chat'\)\s+S\.setOlJump\(p\.jump\)/)
  const chat = src('components/workspace/Chat.tsx')   // the Chat that gets the jump waits for its first answer, then lands or reads from that prompt on
  assert.match(chat, /if \(!olJump \|\| !shown \|\| !r\) return/)
  assert.match(chat, /reload\(olJump\.ts, 6, 'jump', olJump\.ts\)/)
})

test('no session on screen: a sentence, no request; the Chat view has no outline column of its own', () => {
  const ol = src('components/workspace/Outline.tsx')
  assert.match(ol, /if \(!sid\) return\s+let live = true\s+getJ<OutlineReply>\('\/api\/outline/)   // no session -> /api/outline is not asked
  assert.match(ol, /if \(!tab \|\| !sid\) return \([\s\S]*?data-empty="outline"[\s\S]*?Open a session to see its outline/)
  assert.doesNotMatch(ol, /setInterval|setTimeout/)   // asked once per opening or session, never polled
  const chat = src('components/workspace/Chat.tsx')
  assert.doesNotMatch(chat, /<Outline|import Outline/)
  assert.doesNotMatch(chat, /right: 280/)   // the log takes the whole width again
})

test('with no Chat loaded (a terminal tab), the outline lists the whole index, each row a jump by time', () => {
  const index = [{ ts: '2026-12-07T09:00:00Z', text: 'first' }, { ts: '2026-12-08T10:00:00Z', text: 'second', reply: 'done' }]
  const days = outline([], index, new Set(['2026-12-08T10:00:00Z']))
  assert.deepEqual(days.flatMap(d => d.items.map(x => [x.snip, x.i, x.star])), [['first', null, false], ['second', null, true]])
  assert.deepEqual(outline([], index, new Set(['2026-12-08T10:00:00Z']), true).flatMap(d => d.items.map(x => x.snip)), ['second'])
})

// #226: the header is two rows (fold button + window buttons, then the page tabs); the default width went 280 -> 256
import { migratePrefs, FILES_W, FILES_W_OLD } from '../src/store/prefs.ts'
import { clampW, FILES_MIN } from '../src/lib/files.ts'
test('the right sidebar header: fold button alone on a first row as tall as the tab row, page tabs on a second row', () => {
  const f = src('components/workspace/Files.tsx'), hd = f.match(/<div className="fhd ([^"]*)">([\s\S]*?)<\/div>/)
  assert.ok(hd, 'header row'); assert.match(hd[1], /\bh-10\.5\b/)   // 42 px: the tab row's height as drawn (min-h-10 + the open tab), measured in the sandbox
  assert.match(hd[2], /PanelRightClose/); assert.match(hd[1], /\bjustify-end\b/)   // fold button at the right end, where the open button was
  assert.doesNotMatch(hd[2], /pageBtn/)   // no page tab next to the window buttons
  const pg = f.match(/className="fpg [^"]*"[^>]*>([\s\S]*?)<\/div>/); assert.ok(pg, 'page row'); assert.match(pg[1], /pages\.map/)
  for (const t of ['workspaces', 'sessions', 'files', 'outline']) assert.match(f, new RegExp("\\['" + t + "', <"), t)
  assert.ok(f.indexOf('className="fhd') < f.indexOf('className="fpg'))
  assert.match(src('styles/global.css'), /html\.shell #files \.fhd \{ padding-right: var\(--wcr\); \}/)   // window buttons still keep clear of the fold button
})
test('default width = the minimum, 160; a width saved at an earlier default (280, 256, 240) moves to 160, a dragged width is kept', () => {
  assert.equal(FILES_W, 160); assert.equal(FILES_W, FILES_MIN); assert.deepEqual(FILES_W_OLD, [280, 256, 240])
  const s = slice({ layout: 'sessions' }); assert.equal(s.get().filesW, 160)
  for (const [w, v] of [[280, 0], [280, 1], [280, 3], [256, 2], [240, 3]]) assert.equal(migratePrefs({ filesW: w, theme: 'slate' }, v).filesW, 160, w + '@' + v)
  assert.equal(migratePrefs({ filesW: 330 }, 3).filesW, 330); assert.equal(migratePrefs({ filesW: 200 }, 3).filesW, 200)
  assert.equal(migratePrefs({ theme: 'slate' }, 3).filesW, undefined)   // nothing saved: the default applies
  assert.equal(migratePrefs({ filesW: 240 }, 4).filesW, 240)   // already on v4: the user's
  assert.match(src('components/workspace/Files.tsx'), /onDoubleClick=\{\(\) => setFilesW\(FILES_W\)\}/)
})

test('page tabs are icons only: the name on hover and as the accessible name, the open one highlighted; nothing measured', () => {
  const f = src('components/workspace/Files.tsx')
  assert.match(f, /title=\{label\} aria-label=\{label\}/); assert.match(f, /tabNow === t && 'bg-sel text-fg'/)
  assert.match(f, /\(\[t, icon, label\]: \[RightTab, ReactNode, string\]\) =>[\s\S]*?>\{icon\}<\/span>/)   // no label drawn
  for (const [t, l] of [['workspaces', 'Workspaces'], ['sessions', 'Sessions'], ['files', 'Files'], ['outline', 'Outline']]) assert.match(f, new RegExp("\\['" + t + "', <[^\\]]*'" + l + "'\\]"), t)
  assert.doesNotMatch(f + src('lib/files.ts'), /tabFold|TAB_ROW_PAD|ResizeObserver|aria-hidden/)
  assert.equal(clampW(100, 1600), FILES_MIN); assert.equal(FILES_MIN, 160)
  assert.match(src('components/workspace/Rail.tsx'), /ml-auto min-w-0 truncate[^"]*" title=\{r\.open\.length/)   // the count gives way in a narrow sidebar
  assert.ok(fs.existsSync(new URL('./hscroll-e2e.mjs', import.meta.url)))   // the browser check: 856 / 1288 / 1920 x 160 / 200 / 240 / 320
})

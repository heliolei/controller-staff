// #161: the sidebar's rows as a one-level tree: a branch line under the session it came from. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldRows, inTree, shortName, shortRole, sidebarRows, treeGuides } from '../src/lib/branches.ts'

const line = (name, role, parent = null) => ({ name, role, parent, status: 'idle', pid: 1, cwd: role, target: 't', since: '', last: '', title: '', state: '', sid: name })
const br = (parent, role, stopped, closed = null, result = null, date = '2026-11-17') => ({ parent, role, date, stopped, closed, result })
const ws = (lines, branches) => ({ root: '/w', tmux: 'w', lines, branches })
const show = rows => rows.map(r => r.kind === 'line' ? `${'  '.repeat(r.depth)}${r.l.role}${r.path.length ? ' via ' + r.path.join('>') : ''}`
  : r.kind === 'stopped' ? `${'  '.repeat(r.depth)}stopped(${r.of}): ${r.text}` : r.kind === 'more' ? `  more ${r.n}` : `  ${r.kind} ${r.b.role}`)

test('a workspace without branches lists its sessions as before: controller first, then a–z', () => {
  const w = ws([line('zeta', 'zeta'), line('ctl', 'controller'), line('alpha', 'alpha')])
  assert.deepEqual(show(sidebarRows(w)), ['controller', 'alpha', 'zeta'])
  assert.deepEqual(show(sidebarRows({ ...w, branches: [] })), ['controller', 'alpha', 'zeta'])
})

test('running branches sit under their parent, after where the parent stopped; closed ones follow, newest first', () => {
  const w = ws([line('ctl', 'controller'), line('oss-from-research', 'research-oss', 'research'), line('fix1-standby', 'fix1'), line('r', 'research'), line('mac-vm-from-research', 'research-mac-vm', 'research')],
    [br('research', 'research-old', 's0', '2026-11-15', 'kept'), br('research', 'research-mac-vm', 's1'), br('research', 'research-done', 's2', '2026-11-16', 'dropped'), br('research', 'research-oss', 'half of the table')])
  assert.deepEqual(show(sidebarRows(w)), ['controller', 'fix1', 'research', 'stopped(research): half of the table',
    '  research-mac-vm', '  research-oss', '  closed research-done', '  closed research-old'])
})

test('a branch of a branch sits one level further in; deeper ones stay at the second level and carry their path', () => {
  const w = ws([line('r', 'research'), line('a', 'research-a', 'research'), line('b', 'research-a-b', 'research-a'), line('c', 'research-a-b-c', 'research-a-b')],
    [br('research', 'research-a', 'top stop'), br('research-a', 'research-a-b', 'a stop'), br('research-a-b', 'research-a-b-c', 'b stop')])
  assert.deepEqual(show(sidebarRows(w)), ['research', 'stopped(research): top stop', '  research-a', '  stopped(research-a): a stop',
    '    research-a-b', '    stopped(research-a-b): b stop', '    research-a-b-c via research-a-b'])
})

test('more than three closed branches: three shown, the rest behind one row; expanded shows all', () => {
  const closed = [1, 2, 3, 4, 5].map(n => br('fix1', 'fix1-t' + n, 's', '2026-11-1' + n, 'r' + n))
  const w = ws([line('f', 'fix1')], closed)
  assert.deepEqual(show(sidebarRows(w)), ['fix1', '  closed fix1-t5', '  closed fix1-t4', '  closed fix1-t3', '  more 2'])
  assert.deepEqual(show(sidebarRows(w, { fix1: true })), ['fix1', '  closed fix1-t5', '  closed fix1-t4', '  closed fix1-t3', '  closed fix1-t2', '  closed fix1-t1', '  more 0'])
})

test('a branch whose parent does not run is a top row; one whose parent closed hangs on the nearest running ancestor', () => {
  const w = ws([line('x', 'gone-x', 'gone'), line('r', 'research'), line('deep', 'research-a-b', 'research-a')],
    [br('research', 'research-a', 's', '2026-11-17', 'done'), br('research-a', 'research-a-b', 'a stop')])
  assert.deepEqual(show(sidebarRows(w)), ['research', '  research-a-b via research-a', '  closed research-a', 'gone-x'])
})

test('an open record with no session shows as off; a loop in the records does not hang', () => {
  const w = ws([line('r', 'research')], [br('research', 'research-idle', 'left here')])
  assert.deepEqual(show(sidebarRows(w)), ['research', 'stopped(research): left here', '  off research-idle'])
  const loop = ws([line('a', 'a', 'b'), line('b', 'b', 'a')], [])
  assert.equal(sidebarRows(loop).filter(r => r.kind === 'line').length, 2)
  const twins = ws([line('one', 'fix1'), line('two', 'fix1')], [])   // two sessions in one role directory: both listed
  assert.deepEqual(sidebarRows(twins).map(r => r.l.name), ['one', 'two'])
})

test('short names drop what the place already says', () => {
  assert.equal(shortRole('research-mac-vm', 'research'), 'mac-vm'); assert.equal(shortRole('ctl-pricing', 'controller'), 'pricing'); assert.equal(shortRole('other', 'research'), 'other')
  assert.equal(shortName('mac-vm-from-research', 'research'), 'mac-vm'); assert.equal(shortName('research2', 'research'), 'research2')
})

// B194: the connectors. One string per row: a mark per level above it, then '.' when a line starts under its dot.
const guides = rows => treeGuides(rows).map(g => g.cols.join('') + (g.stem ? '.' : ''))
test('tree connectors: the line runs from the parent to its last branch, which ends it with a corner', () => {
  const w = ws([line('r', 'research'), line('a', 'research-a', 'research'), line('b', 'research-a-b', 'research-a'), line('o', 'research-o', 'research'), line('f', 'fix1')],
    [br('research', 'research-a', 'top stop'), br('research-a', 'research-a-b', 'a stop'), br('research', 'research-o', 's'),
      ...[1, 2, 3, 4].map(n => br('research', 'research-t' + n, 's', '2026-11-1' + n, 'r' + n))])
  const rows = sidebarRows(w)
  assert.deepEqual(show(rows), ['fix1', 'research', 'stopped(research): s', '  research-a', '  stopped(research-a): a stop', '    research-a-b', '  research-o',
    '  closed research-t4', '  closed research-t3', '  closed research-t2', '  more 1'])
  assert.deepEqual(guides(rows), ['', '.', '│', '├.', '││', '│└', '├', '├', '├', '├', '└'])
  // the last row of a parent is the corner, whatever its kind; a session without branches draws nothing
  assert.deepEqual(guides(sidebarRows(ws([line('r', 'research'), line('a', 'research-a', 'research')], [br('research', 'research-a', 's')]))), ['.', '│', '└'])
  assert.deepEqual(guides(sidebarRows(ws([line('r', 'research')], [br('research', 'research-idle', 'left')]))), ['.', '│', '└'])
  assert.deepEqual(guides(sidebarRows(ws([line('a', 'a'), line('b', 'b')], []))), ['', ''])
  // rows filtered off the screen: a branch whose parent is hidden moves up and draws no elbow into nothing
  assert.deepEqual(guides(rows.filter(r => !(r.kind === 'line' && r.l.role === 'research-a'))).slice(1, 5), ['.', '│', '│', '├'])
})

// #161 (fold): a session with branches can be folded. '[+n]' = folded with n running sessions below, '[-]' = can fold, open
const showF = rows => show(rows).map((t, n) => t + (rows[n].fold ? (rows[n].fold.folded ? ` [+${rows[n].fold.kids.length}]` : ' [-]') : ''))
const nested = () => ws([line('ctl', 'controller'), line('r', 'research'), line('a', 'research-a', 'research'), line('b', 'research-a-b', 'research-a'), line('o', 'research-o', 'research'), line('f', 'fix1'), line('m', 'monitor')],
  [br('research', 'research-a', 'top stop'), br('research-a', 'research-a-b', 'a stop'), br('research', 'research-o', 's'), br('research', 'research-t1', 's', '2026-11-11', 'r1'), br('fix1', 'fix1-t1', 's', '2026-11-12', 'r')])
const idx = (w, role) => w.lines.findIndex(l => l.role === role)

test('fold: only a session with branches can fold; a folded one keeps its own row and counts the sessions that run below it', () => {
  const w = nested(), rows = sidebarRows(w)
  assert.deepEqual(showF(foldRows(rows, () => false)), ['controller', 'fix1 [-]', '  closed fix1-t1', 'monitor', 'research [-]', 'stopped(research): s', '  research-a [-]',
    '  stopped(research-a): a stop', '    research-a-b', '  research-o', '  closed research-t1'])
  // research folded: where it stopped, its running branches (and theirs) and its closed branch are not rendered; closed ones are not counted
  const f = foldRows(rows, r => r === 'research' || r === 'fix1')
  assert.deepEqual(showF(f), ['controller', 'fix1 [+0]', 'monitor', 'research [+3]'])
  assert.deepEqual(f[3].fold.kids.map(i => w.lines[i].role), ['research-a', 'research-a-b', 'research-o'])
  assert.deepEqual(guides(f), ['', '', '', ''])            // nothing hangs under a folded row
})

test('fold: a branch with its own branches folds on its own', () => {
  const w = nested(), f = foldRows(sidebarRows(w), r => r === 'research-a')
  assert.deepEqual(showF(f).slice(4), ['research [-]', 'stopped(research): s', '  research-a [+1]', '  research-o', '  closed research-t1'])
  assert.deepEqual(guides(f).slice(4), ['.', '│', '├', '├', '└'])
})

test('fold: the session on screen is never folded away, and showing it does not change what is folded', () => {
  const w = nested(), rows = sidebarRows(w), all = () => true
  // research-a-b on screen: research and research-a open for it; fix1 stays folded
  assert.deepEqual(showF(foldRows(rows, all, idx(w, 'research-a-b'))), ['controller', 'fix1 [+0]', 'monitor', 'research [-]', 'stopped(research): s', '  research-a [-]',
    '  stopped(research-a): a stop', '    research-a-b', '  research-o', '  closed research-t1'])
  // research-o on screen: research opens, research-a (not above it) stays folded
  assert.deepEqual(showF(foldRows(rows, all, idx(w, 'research-o'))).slice(3), ['research [-]', 'stopped(research): s', '  research-a [+1]', '  research-o', '  closed research-t1'])
  // the folded session itself on screen: still folded
  assert.deepEqual(showF(foldRows(rows, all, idx(w, 'research'))), ['controller', 'fix1 [+0]', 'monitor', 'research [+3]'])
  // a workspace without branches: nothing to fold
  assert.ok(foldRows(sidebarRows(ws([line('a', 'a'), line('b', 'b')], [])), all).every(r => !r.fold))
})

test('fold (#202): an open session carries the same branch count as when folded, for the always-on badge', () => {
  const w = nested(), open = foldRows(sidebarRows(w), () => false), folded = foldRows(sidebarRows(w), r => r === 'research')
  const at = (rows, role) => rows.find(r => r.kind === 'line' && r.l.role === role)
  assert.equal(at(open, 'research').fold.folded, false)
  assert.deepEqual(at(open, 'research').fold.kids, at(folded, 'research').fold.kids)   // ⑂ 3 open and folded
  assert.equal(at(open, 'research-a').fold.kids.length, 1)
  assert.equal(at(open, 'fix1').fold.kids.length, 0)                                    // closed branches only: no badge
  assert.equal(at(open, 'monitor').fold, undefined)                                     // no branches: no badge
})

// #221: a line and its branch lines stay one family in the tree whichever of them sleeps
const zz = (role, name, parent = null) => ({ role, name, parent, cwd: role, last: null, days: 0, sid: null, title: '', state: '' })
const showZ = rows => rows.map(r => r.kind === 'zz' ? `${'  '.repeat(r.depth)}zz ${r.a.role}` : show([r])[0])

test('#221 parent asleep, branches awake: the grey parent heads its family where it was, the branches under it', () => {
  const w = { ...ws([line('ctl', 'controller'), line('fix1-standby', 'fix1'), line('figure-4-colors-from-research', 'research-figure-4-colors', 'research'), line('reader-notes-from-research', 'research-reader-notes', 'research'), line('pipeline-intake', 'intake')],
    [br('research', 'research-figure-4-colors', 's', null, null, '2026-12-02')]), asleep: [zz('research', 'background-survey'), zz('oss', 'api-reference-pass')] }
  const rows = sidebarRows(w)
  assert.deepEqual(showZ(rows), ['controller', 'zz research', 'stopped(research): s', '  research-figure-4-colors', '  research-reader-notes', 'fix1', 'intake'])
  const t = rows.find(r => r.kind === 'zz')
  assert.ok(t.top < 0 && rows.filter(r => r.top === t.top).length === 4)       // one family: the same top
  assert.deepEqual([...inTree(rows)], ['research'])                              // oss (no family) stays in the asleep list
  assert.deepEqual(treeGuides(rows).map(g => g.cols.join('')), ['', '', '│', '├', '└', '', ''])
})

test('#221 parent asleep, branches asleep; parent awake, branches asleep: still indented under the parent', () => {
  const both = { ...ws([line('ctl', 'controller')], []), asleep: [zz('line1', 'fam-parent'), zz('line1-a', 'a-from-line1', 'line1'), zz('line1-b', 'b-from-line1', 'line1')] }
  assert.deepEqual(showZ(sidebarRows(both)), ['controller', 'zz line1', '  zz line1-a', '  zz line1-b'])
  const kids = { ...ws([line('ctl', 'controller'), line('fam-parent', 'line1')], []), asleep: [zz('line1-a', 'a-from-line1', 'line1'), zz('line1-b', 'b-from-line1', 'line1')] }
  const rows = sidebarRows(kids)
  assert.deepEqual(showZ(rows), ['controller', 'line1', '  zz line1-a', '  zz line1-b'])
  const f = foldRows(rows, () => true)                                            // folding the parent hides its asleep branches too
  assert.deepEqual(showZ(f), ['controller', 'line1'])
  assert.deepEqual(showZ(foldRows(rows, () => false)), ['controller', 'line1', '  zz line1-a', '  zz line1-b'])
})

test('#221 a branch asleep whose parent is only known from the parent\'s branches record is still drawn under it', () => {
  const w = { ...ws([line('fam-parent', 'line1')], [br('line1', 'line1-b', 's')]), asleep: [zz('line1-b', 'b-from-line1')] }
  assert.deepEqual(showZ(sidebarRows(w)), ['line1', 'stopped(line1): s', '  zz line1-b'])   // no "off · no session" row for it any more
})

test('#221 asleep lines with no family, and workspaces without branches, are listed as before', () => {
  const w = { ...ws([line('zeta', 'zeta'), line('ctl', 'controller')], []), asleep: [zz('controller', 'ctl'), zz('alpha', 'alpha')] }
  const rows = sidebarRows(w)
  assert.deepEqual(showZ(rows), ['controller', 'zeta'])
  assert.equal(inTree(rows).size, 0)
})

// #161: the sidebar's session rows as a tree two levels deep. A line that branched from another (the skill's branch-line:
// board.json's line.parent and workspace.branches) is listed under the session it came from; a branch of a branch one
// level further in; anything deeper stays at the second level, with the roles in between as its path. treeGuides()
// says which connector each row draws (a vertical line down from the parent's dot, an elbow to each branch). Under a session: where it stopped when its
// newest open branch left it, its running branches, then its closed branches (newest first, `shown` of them, the
// rest behind one "more" row).
import type { Asleep, Branch, Line, Workspace } from './types'
import { sortedLines } from './names.ts'

export type Depth = 0 | 1 | 2
// a session with branches under it can be folded. kids: the board.json indexes of the sessions that run below it
// (closed branches and records without a session are not counted); folded: its rows are left out
export type Fold = { folded: boolean; kids: number[] }
export type Row =
  | { kind: 'line'; top: number; l: Line; i: number; depth: Depth; path: string[]; under: string; fold?: Fold }   // under: the role it is drawn under ('' at the top)
  | { kind: 'stopped'; top: number; depth: Depth; of: string; text: string; date: string }
  | { kind: 'off'; top: number; b: Branch }       // recorded and not closed, but no session runs in it
  | { kind: 'closed'; top: number; b: Branch }
  | { kind: 'more'; top: number; n: number; of: string }   // of: the role whose closed branches it shows more of
  // #221: a line of the family with no session (asleep), drawn where it would be awake: grey, with Wake. top: its top
  // session's board.json index, or -1 - its index in workspace.asleep when the top of the family is itself asleep
  | { kind: 'zz'; top: number; a: Asleep; n: number; depth: Depth; path: string[]; under: string }

// a branch's name under its parent: the role is <parent>-<topic> (ctl-<topic> under the controller), the session <topic>-from-<parent>
export const shortRole = (role: string, parent: string) => {
  const p = parent === 'controller' ? 'ctl-' : parent + '-'
  return role.startsWith(p) && role.length > p.length ? role.slice(p.length) : role
}
export const shortName = (name: string, parent: string) => {
  const s = '-from-' + parent
  return name.endsWith(s) && name.length > s.length ? name.slice(0, -s.length) : name
}

export function sidebarRows(w: Workspace, expanded: Record<string, boolean> = {}, shown = 3): Row[] {
  const lines = sortedLines(w), B = w.branches ?? []
  const live = new Map<string, readonly [Line, number]>()
  for (const x of lines) if (!live.has(x[0].role)) live.set(x[0].role, x)
  // #221: a line with no session keeps its place in its family: a parent asleep is still the top its branches hang under
  const zz = new Map<string, readonly [Asleep, number]>()
  ;(w.asleep ?? []).forEach((a, n) => { if (a.role !== 'other' && !live.has(a.role) && !zz.has(a.role)) zz.set(a.role, [a, n]) })
  const parentOf = (role: string) => live.get(role)?.[0].parent ?? zz.get(role)?.[0].parent ?? B.find(b => b.role === role)?.parent ?? null
  const here = (role: string) => live.has(role) || zz.has(role)
  // the roles above `role`, nearest first; a loop in the records ends the walk
  const chain = (role: string) => { const out: string[] = []; let p = parentOf(role)
    while (p && p !== role && !out.includes(p) && out.length < 20) { out.push(p); p = parentOf(p) }
    return out }
  // the line a role is listed under: its highest ancestor on the board, awake or asleep; none ⇒ itself
  const topOf = (role: string) => { const up = chain(role).filter(here); return up.length ? up[up.length - 1] : role }
  const openOf = (role: string) => B.filter(b => b.parent === role && !b.closed)
  const rows: Row[] = [], listed = new Set<number>()
  const stopped = (role: string, top: number, depth: Depth) => { const o = openOf(role)
    if (o.length) rows.push({ kind: 'stopped', top, depth, of: role, text: o[o.length - 1].stopped, date: o[o.length - 1].date }) }
  // the members of the board in one order (controller first, then by the name the user knows it by), awake or asleep, so a line keeps its place when it sleeps
  type M = { role: string; name: string; l?: Line; i?: number; a?: Asleep; n?: number }
  const cmp = (x: M, y: M) => +(y.role === 'controller') - +(x.role === 'controller') || x.name.localeCompare(y.name, undefined, { numeric: true, sensitivity: 'base' })
  const members: M[] = [...lines.map(([l, i]) => ({ role: l.role, name: l.name, l, i })),
    ...[...zz.values()].map(([a, n]) => ({ role: a.role, name: a.name || a.role, a, n }))].sort(cmp)
  // an asleep line heads the list only when part of its family is drawn under it; alone it stays in the asleep list
  const family = (role: string) => members.some(m => m.role !== role && topOf(m.role) === role)
  const tops = members.filter(m => m.role === 'other' || (topOf(m.role) === m.role && (m.l || family(m.role))))
  for (const t of tops) {
    const tid = t.l ? t.i! : -1 - t.n!
    if (t.l) { listed.add(t.i!); rows.push({ kind: 'line', top: tid, l: t.l, i: t.i!, depth: 0, path: [], under: '' }) }
    else rows.push({ kind: 'zz', top: tid, a: t.a!, n: t.n!, depth: 0, path: [], under: '' })
    stopped(t.role, tid, 0)
    if (t.role === 'other') continue
    const under = (role: string) => topOf(role) === t.role && role !== t.role
    // its branches, awake or asleep, a branch's own branches right after it
    const put = new Set<string>(), key = (c: M) => c.l ? 'L' + c.i : 'Z' + c.role
    const first = (c: M) => !c.l || live.get(c.role)?.[1] === c.i   // two sessions in one role: only the first is drawn as a branch
    // d: the level it is drawn at; at: the role it is drawn under (deeper than the second level: the first-level branch above it)
    const add = (c: M, d: 1 | 2, at: string) => { const up = chain(c.role), path = up.slice(0, up.indexOf(at)).reverse()
      put.add(key(c))
      if (c.l) { listed.add(c.i!); rows.push({ kind: 'line', top: tid, l: c.l, i: c.i!, depth: d, path, under: at }) }
      else rows.push({ kind: 'zz', top: tid, a: c.a!, n: c.n!, depth: d, path, under: at })
      stopped(c.role, tid, d)
      kids(c.role, 2, d === 1 ? c.role : at) }
    const kids = (role: string, d: 1 | 2, at: string): void => { for (const c of members) if (!put.has(key(c)) && first(c) && parentOf(c.role) === role && under(c.role)) add(c, d, at) }
    kids(t.role, 1, t.role)
    for (const c of members) if (!put.has(key(c)) && first(c) && under(c.role)) add(c, 1, t.role)   // its own parent is not on the board
    const mine = B.filter(b => b.parent === t.role || under(b.parent))
    for (const b of mine) if (!b.closed && !here(b.role)) rows.push({ kind: 'off', top: tid, b })
    const closed = mine.filter(b => b.closed).map((b, n) => [b, n] as const)
      .sort(([a, x], [b, y]) => (b.closed! > a.closed! ? 1 : b.closed! < a.closed! ? -1 : y - x)).map(([b]) => b)
    const all = expanded[t.role] || closed.length <= shown
    for (const b of all ? closed : closed.slice(0, shown)) rows.push({ kind: 'closed', top: tid, b })
    if (closed.length > shown) rows.push({ kind: 'more', top: tid, n: all ? 0 : closed.length - shown, of: t.role })
  }
  // records that loop (a from b, b from a), two sessions in one role: no session is ever left out
  for (const [l, i] of lines) if (!listed.has(i)) rows.push({ kind: 'line', top: i, l, i, depth: 0, path: [], under: '' })
  return rows
}
/** #221: the asleep lines the tree already draws (in a family); the rest stay in the asleep list below it */
export const inTree = (rows: Row[]) => new Set(rows.flatMap(r => r.kind === 'zz' ? [r.a.role] : []))

// #161 (fold): a session that has branches under it gets `fold`, and when the user folded it (`isFolded(role)`) every row
// below it is left out: where it stopped, its running branches and theirs, its closed branches. A first-level branch
// with its own branches folds on its own. The session on screen (`cur`, its board.json index) is never folded away:
// what is above it opens for as long as it is on screen, and what the user chose is not changed.
export function foldRows(rows: Row[], isFolded: (role: string) => boolean, cur = -1): Row[] {
  const out: Row[] = []
  for (let n = 0; n < rows.length; n++) {
    const r = rows[n]
    if (r.kind !== 'line' || r.depth === 2 || r.l.role === 'other') { out.push(r); continue }
    let e = n + 1
    for (; e < rows.length && rows[e].top === r.top; e++) { const x = rows[e]
      if (r.depth === 0) { if (x.kind === 'line' && x.depth === 0) break; continue }   // two sessions in one role: the next one is not below this one
      if (x.kind === 'line' || x.kind === 'zz' ? x.depth > r.depth : x.kind === 'stopped' && (x.depth > r.depth || x.of === r.l.role)) continue
      break }
    const sub = rows.slice(n + 1, e)
    if (!sub.some(x => x.kind !== 'stopped')) { out.push(r); continue }
    const kids = sub.flatMap(x => x.kind === 'line' ? [x.i] : []), folded = isFolded(r.l.role) && !kids.includes(cur)
    out.push({ ...r, fold: { folded, kids } })
    if (folded) n = e - 1
  }
  return out
}

// The tree's connectors for the rows that are on screen (pass the rows after filtering). Per row: one mark per level
// above it ('│' the line passes, '├' an elbow and the line goes on, '└' the last elbow, ' ' nothing), and `stem`: a
// line starts under this row's dot because a branch follows. "stopped at" is not a branch: the line only passes it.
export type Guide = { cols: ('│' | '├' | '└' | ' ')[]; stem: boolean }
export function treeGuides(rows: Row[]): Guide[] {
  const lv: number[] = []; let top = NaN, prev = -1
  rows.forEach((r, n) => {
    if (r.top !== top) { top = r.top; prev = -1 }
    const want = r.kind === 'line' || r.kind === 'zz' ? r.depth : r.kind === 'stopped' ? r.depth + 1 : 1
    lv[n] = Math.min(want, prev + 1)                 // a row whose parent is not on screen moves up to what is
    if (r.kind !== 'stopped') prev = lv[n]
  })
  return rows.map((r, n) => {
    // does a branch at level c+1 follow, before the tree goes back to level c or above?
    const more = (c: number) => { for (let m = n + 1; m < rows.length && rows[m].top === r.top; m++) {
      if (rows[m].kind === 'stopped') continue
      if (lv[m] === c + 1) return true
      if (lv[m] <= c) return false }
      return false }
    const L = lv[n], cols: Guide['cols'] = []
    for (let c = 0; c < L; c++) { const go = more(c); cols.push(c < L - 1 || r.kind === 'stopped' ? (go ? '│' : ' ') : go ? '├' : '└') }
    return { cols, stem: r.kind !== 'stopped' && more(L) }
  })
}

// #225: the Overview's Sessions table in the sidebar's tree order (#161, #221): a branch line under the session it came
// from, its name and role shortened as in the sidebar (its place says where it came from), with the sidebar's
// connectors. Only sessions are rows: asleep and closed branches stay in the sidebar, so a branch whose parent has no
// row here (asleep, or not on the board) is drawn at the top level under its full name and says where it came from.
import { shortName, shortRole, sidebarRows, treeGuides, type Depth, type Row } from './branches.ts'
import type { Workspace } from './types'

// the name the user knows a role by: its session's, awake or asleep; else the role
export const roleName = (w: Workspace, role: string) => w.lines.find(x => x.role === role)?.name || w.asleep?.find(a => a.role === role)?.name || role
export function tableRows(w: Workspace) {
  const rows = sidebarRows(w).filter((r): r is Row & { kind: 'line' } => r.kind === 'line'), roles = new Set(rows.map(r => r.l.role))
  // an asleep line has no row: what hangs under it moves up one level and, under an asleep top, starts a family of its own
  // (else treeGuides would hang a branch under the sibling before it)
  let fresh = -1
  const placed = rows.map(r => { const d = r.depth - +(r.top < 0) - +(r.depth === 2 && !roles.has(r.under))
    if (r.top < 0 && d === 0) fresh--
    return { ...r, depth: Math.max(0, d) as Depth, top: r.top < 0 ? -1e6 + fresh : r.top } })
  const g = treeGuides(placed)
  return rows.map((r, n) => {
    const L = g[n].cols.length, l = r.l, from = [...r.path, l.parent || ''].filter(Boolean)
    const under = L > 0 && L === r.depth   // drawn under its parent (or the branch above it): its place says where it came from
    return { r, g: g[n], name: under ? shortName(l.name, from[from.length - 1]) : l.name, role: under ? shortRole(l.role, from[from.length - 1]) : l.role,
      path: under ? r.path.map((p, x) => shortRole(p, x ? r.path[x - 1] : r.under)) : [], from: !under && l.parent ? l.parent : null }
  })
}

// #215: what a board.json refresh does to the open session tabs (store/tabs.ts pruneTabs calls this; pure, so it is tested).
// #50: a tab whose session ended or lost its pane closes; if it was on screen the Overview shows, never another session.
// #212: a tab of a workspace role's session stays, marked ended (the "asleep / session ended" placeholder with Wake), and
// follows that role's next session. #215: it is marked ended only when the board itself says the line is down — the role
// is in the workspace's asleep or closed list (a Sleep from this page is laid over board.json as asleep, so it counts).
// A line merely missing from one round, or a pid health once reported exited, leaves the tab exactly as it was: when
// the line is listed again the tab simply follows it. curT never names a session tab that is not open.
// B285: a line that runs again in the tab's own pane under a new pid gives the tab that pid at once.
// #216: and only when two board.json rounds in a row say so (one bad round cannot do it), except after this page's own Sleep.
import type { Line, Workspace } from './types'

export interface PruneTab { id: string; t: string; pid: number | null; hold?: boolean; role?: string | null; ended?: number | null; downGen?: string | null }
export interface PruneCtx<T> {
  w: Workspace
  live: (x: T) => { l: Line | null; pid: number | null }   // the line the tab stands for now (store/tabs liveLine)
  moving: (pid: number) => boolean                         // a restart (#36) is moving this pid to a new process
  newId: () => string
  now: number
  isFile: (t: string | null) => boolean                    // #206: a file tab's key in curT is not a session tab
  gen: string                                              // #216: board.json's "generated" this refresh stands on
  sleptHere: (role: string) => boolean                     // #216: this page put the line to sleep (no second round needed)
}
export function down(w: Workspace, role?: string | null): boolean {
  return !!role && (!!w.asleep?.some(a => a.role === role) || !!w.closed?.some(c => c.role === role))
}
export function pruneList<T extends PruneTab>(tabs: T[], curT: string | null, c: PruneCtx<T>): { tabs: T[]; curT: string | null; changed: boolean } {
  const w = c.w
  let changed = false
  const out = tabs.flatMap((x): T[] => {
    if (x.ended) {
      const nl = x.role ? w.lines.find(y => y.role === x.role && y.target) : null, nt = nl?.target
      if (!nl || !nt) return [x]
      changed = true
      if (tabs.some(y => y !== x && y.t === nt)) { if (curT === x.t) curT = nt; return [] }   // #215: not itself
      if (curT === x.t) curT = nt
      return [{ ...x, id: c.newId(), t: nt, pid: nl.pid, ended: null }]
    }
    const { l } = c.live(x)
    const gone = !x.hold && !(x.pid != null && c.moving(x.pid)) && (!l || (x.t && !l.target))
    if (!gone) return [x]
    if (x.role && !w.other) {
      // B285: its line runs again in the same pane under another pid (restarted by hand): the tab stands for that session
      // now. With the old pid kept it was dropped the next time the workspace was left and opened again (restoreTabs).
      const same = w.lines.find(y => y.role === x.role && y.target === x.t)
      if (same) { changed = true; return [{ ...x, pid: same.pid, downGen: null }] }
      if (!down(w, x.role)) return [x]                     // #215: not listed this round is not ended: keep the tab as it is
      // #216: down in two board.json rounds in a row before the placeholder, unless this page slept it
      if (!c.sleptHere(x.role) && (!x.downGen || x.downGen === c.gen)) { if (x.downGen) return [x]; changed = true; return [{ ...x, downGen: c.gen }] }
      changed = true
      return [{ ...x, ended: c.now, downGen: null }]
    }
    changed = true
    if (x.t === curT) curT = null
    return []
  }).map(x => {
    if (x.ended) return x
    if (x.downGen && !down(w, x.role)) { x = { ...x, downGen: null }; changed = true }   // #216: back up: start counting again
    const { l, pid } = c.live(x); if (!l) return x
    let y = x
    if (l.role && l.role !== x.role) { y = { ...y, role: l.role }; changed = true }   // #212
    if (x.pid == null || pid !== x.pid) { y = { ...y, pid: x.pid == null ? l.pid : pid }; changed = true }
    if (l.target && l.target !== x.t) { if (curT === x.t) curT = l.target; y = { ...y, t: l.target }; changed = true }
    return y
  })
  if (curT && !c.isFile(curT) && !out.some(x => x.t === curT)) { curT = null; changed = true }   // #215: never a dangling tab
  return { tabs: out, curT, changed }
}

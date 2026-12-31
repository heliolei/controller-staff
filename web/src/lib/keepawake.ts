// B264 step 3: "Don't auto-sleep" — the line's marker (_beacons/<role>/keep-awake) the skill's line-sleep --auto looks
// for. The page shows the marker at once after a toggle: a local value laid over board.json until a board.json says the
// same (the collector's next round), then board.json alone holds. Also the words of the automatic-sleep reading.
import type { Asleep, AutoSleep, AutoSleepRow, Line } from './types'

let local: Record<string, boolean> = {}, subs = new Set<() => void>()
const key = (ws: string, role: string) => ws + '/' + role
export const onKeepAwake = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const keepAwakeState = () => local
/** what the page shows: the local value while board.json has not caught up, else board.json's */
export function keptAwake(loc: Record<string, boolean>, ws: string, l: Pick<Line | Asleep, 'role' | 'keep_awake'>): boolean {
  const v = loc[key(ws, l.role)]
  return v === undefined ? !!l.keep_awake : v
}
/** drop the local values board.json now agrees with (called on every data refresh) */
export function settleKeepAwake(ws: string, rows: Pick<Line | Asleep, 'role' | 'keep_awake'>[]) {
  let ch = false; const n = { ...local }
  for (const r of rows) { const k = key(ws, r.role); if (k in n && n[k] === !!r.keep_awake) { delete n[k]; ch = true } }
  if (ch) { local = n; subs.forEach(f => f()) }
}
/** the toggle went through: show it now (components/chrome/ContextMenu posts it; kept free of the api here for tests) */
export function markKeepAwake(ws: string, role: string, on: boolean) { local = { ...local, [key(ws, role)]: on }; subs.forEach(f => f()) }

const WHY: Record<string, string> = {
  busy: 'a turn is running', draft: 'a draft in its input box', 'no-input-box': 'no input box on screen', 'bg-procs': 'background work running',
  'bg-shell': 'a background shell', wakeup: 'a timed wake-up pending', cron: 'a scheduled task in the session', 'order-open': 'its work order is not done',
  'staff-open': 'a staff line still owes it a report', 'keep-awake': "marked Don't auto-sleep", 'round-cap': 'this round\'s limit reached (next hour)',
  'not-in-tmux': 'not in a tmux pane', 'bg-session': 'a background session', 'two-live': 'two sessions in one folder', 'caller-self': 'it ran the round',
  'pane-not-unique': 'its tmux pane is not unique', 'idle-unknown': 'idle time unknown',
}
export const autoWhy = (r: AutoSleepRow) => WHY[r.why] || r.why || r.reason || 'skipped'
/** this workspace's part of the last round: would / did sleep, skipped (with why), left for the next round */
export function autoFor(a: AutoSleep | null | undefined, ws: string) {
  if (!a) return null
  const f = (x?: AutoSleepRow[]) => (x || []).filter(r => r.workspace === ws)
  return { mode: a.mode, days: a.days, ts: a.ts, would: f(a.would_sleep), slept: f(a.slept), skipped: f(a.skipped), later: f(a.deferred) }
}

// #209: lines with no session running ("asleep"): how long each has slept, and the workspace's own label.
import type { Asleep, Workspace } from './types'
import type { WakeResult } from './api'

/** whole days since the line was last active (its newest transcript, else its work order); null when unknown */
export const asleepDays = (a: Asleep, now = Date.now()) => a.last ? Math.max(0, Math.floor((now / 1000 - a.last) / 86400)) : null

/** days since the workspace was last active: its most recently active asleep line; null when none says */
export function wsAsleepDays(w: Workspace, now = Date.now()): number | null {
  const d = (w.asleep || []).map(a => asleepDays(a, now)).filter((x): x is number => x !== null)
  return d.length ? Math.min(...d) : null
}

/** the home page's label for a workspace with no session running: "asleep · 3 d"; null when it has sessions or no lines */
export function asleepLabel(w: Workspace, now = Date.now()): string | null {
  if (w.other || w.lines.length || !w.asleep?.length) return null
  const d = wsAsleepDays(w, now)
  return 'asleep' + (d === null ? '' : ' · ' + d + ' d')
}

/** one asleep line's second row: its last work order's title and state ("no work order" when it has none) */
export const asleepWork = (a: Asleep) => a.title ? a.title + (a.state ? ' · ' + a.state : '') : a.role === 'controller' ? '' : 'no work order'

/** #210: what a wake answered, in one line for the row (the details go in its tooltip); ok = nothing left to do */
export function wakeMsg(r: WakeResult): { text: string; ok: boolean } {
  const t = r.secs != null ? ' in ' + Math.round(r.secs) + ' s' : '', n = r.note ? ' · ' + r.note : ''
  if (!r.ran) return { text: 'Not woken: ' + (r.reason || 'no answer'), ok: false }
  if (r.stage === 'started') return { text: (r.mode === 'resume' ? 'Resumed its conversation' : 'Started a clean session' + (r.sent ? ', /boot sent' : '')) + t + n, ok: true }
  if (r.stage === 'trust') return { text: 'Claude Code asks whether to trust this folder: answer it in a terminal (' + (r.attach || 'tmux attach -t ' + r.tmux) + ')', ok: false }
  if (r.stage === 'bypass-warning') return { text: 'Claude Code asks to accept bypass-permissions mode: answer it in a terminal (' + (r.attach || 'tmux attach -t ' + r.tmux) + ')', ok: false }
  if (r.stage === 'waiting') return { text: 'Still starting after' + t.replace(' in', '') + ': it goes on loading (' + (r.attach || 'tmux attach -t ' + r.tmux) + ')' + n, ok: false }
  return { text: 'Not woken: ' + (r.reason || 'the session ended right after it started'), ok: false }
}

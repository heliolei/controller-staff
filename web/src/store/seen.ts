// Slice: waiting for you (#61). A line waits when a dialog is open in it, or when its last reply to you (line.wait)
// ended after you last looked at it on the board. Looked at = its tab shown in a focused, visible board window for
// 1.5 s or more (viewTick); kept by sid and by pid (board.json's sid lags a /clear), shared by every board window.
// Replies that ended before this board first ran count as seen (seen0). A busy session shows as working.
import type { StateCreator } from 'zustand'
import type { Line } from '@/lib/types'
import { viewing } from '@/lib/api'
import { WID } from '@/lib/broadcast'
import { readStored, type Store } from '.'

export interface WaitInfo { k: 'ask' | 'reply'; ts?: number; what?: string; text?: string; full?: string }
export interface SeenSlice {
  seen: Record<string, number>
  seen0: number
  snap: { pid: number; ts: number } | null   // what "Since you looked" counts from during this stay (#92)
  seenSave: (l: Line, ts: number) => void
  viewTick: (quiet?: boolean, leaving?: boolean) => void
}

export function waitOf(l: Line, seen: Record<string, number>, seen0: number): WaitInfo | null {
  if (l.status === 'waiting') return { k: 'ask', ts: l.ask?.ts, what: l.ask?.what || 'input needed' }
  const w = l.wait
  return l.status !== 'busy' && w && w.ts && w.ts > Math.max(seen[l.sid] || 0, seen['p' + l.pid] || 0, seen0) ? { k: 'reply', ...w } : null
}
export const sinceOf = (s: Pick<Store, 'snap' | 'seen' | 'seen0'>, l: Line) => s.snap && s.snap.pid === l.pid ? s.snap.ts : Math.max(s.seen[l.sid] || 0, s.seen['p' + l.pid] || 0, s.seen0)
export const waitCount = (s: Store, ws: string | null) =>
  (ws ? [s.data?.workspaces[ws] || { lines: [] as Line[] }] : Object.values(s.data?.workspaces || {})).reduce((n, w) => n + w.lines.filter(l => waitOf(l, s.seen, s.seen0)).length, 0)

// the stay on the session being looked at; it also tells the server (/api/viewing) so the notify hook stays quiet for it
let viewT: string | null = null, viewAt = 0, viewL: Line | null = null, viewFrom = 0

export const seenSlice: StateCreator<Store, [], [], SeenSlice> = (set, get) => ({
  seen: {},
  seen0: 0,
  snap: null,
  // merge with what other windows wrote meanwhile; forget marks older than the floor or 14 days
  seenSave: (l, ts) => {
    const cur: Record<string, number> = { ...(readStored().seen || {}) }, seen0 = get().seen0
    ;[l.sid, 'p' + l.pid].forEach(k => { if (k) cur[k] = Math.max(cur[k] || 0, ts) })
    Object.keys(cur).forEach(k => { if (!(cur[k] > Math.max(seen0, ts - 14 * 86400))) delete cur[k] })
    set({ seen: cur })
  },
  // runs every 2 s and on every tab, page, focus or visibility change, so a stay is timed from when it starts and ends
  viewTick: (_quiet, leaving) => {
    const s = get(), w = s.curWs && s.data?.workspaces[s.curWs], l = !leaving && w && s.curT ? w.lines.find(l => l.target === s.curT) || null : null
    const on = !!(l && document.visibilityState === 'visible' && document.hasFocus()), now = Date.now()
    if (viewL && (!on || l!.pid !== viewL.pid)) { if (now - viewFrom >= 1500) s.seenSave(viewL, Math.floor(now / 1000)); viewL = null }   // looked away: stamp up to now
    if (on && !viewL) { viewL = l; viewFrom = now; set({ snap: { pid: l!.pid, ts: Math.max(s.seen[l!.sid] || 0, s.seen['p' + l!.pid] || 0, s.seen0) } }) }
    if (on && now - viewFrom >= 1500) get().seenSave(l!, Math.floor(now / 1000))
    const t = on ? l!.target : null
    if (t !== viewT || (t && now - viewAt >= 5000)) { viewT = t; viewAt = now; viewing(t || '', WID) }
  },
})

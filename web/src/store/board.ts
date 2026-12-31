// Slice: board.json (30 s), the restarts in flight (MOVED, #36) and the server's health (5 s, #54).
import type { StateCreator } from 'zustand'
import type { Board, Health, Workspace } from '@/lib/types'
import { getBoard, getHealth, getMoved, type Moved } from '@/lib/api'
import { dropExited, overlay, sameActivity, withSlept, type Slept } from '@/lib/live'
import { rememberSeen } from '@/lib/outage'
import type { Store } from '.'

export interface BoardSlice {
  data: Board | null   // what the page shows: board.json with each line's live status laid over it (#150)
  raw: Board | null    // board.json as fetched
  loadError: string | null
  moved: Record<string, Moved>
  health: Health | null
  healthMiss: number
  healthLast: Health | null   // #237: the last answer /api/health gave, kept while the server does not answer
  load: () => Promise<void>
  pollHealth: () => Promise<void>
  // #212: lines line-sleep has just put to sleep, by workspace/role, until a collector round newer than the sleep comes in
  slept: Record<string, Slept>
  markSlept: (ws: string, rows: { role: string; pid: number | null }[], by: 'manual' | 'workspace') => void
}

export const boardWs = (s: Store): Record<string, Workspace> => (s.data && s.data.workspaces) || {}

// what the page shows: board.json, each line's live status over it (#150), the lines whose process ended dropped (#168)
const lineCount = (b: Board | null) => Object.values(b?.workspaces || {}).reduce((n, w) => n + w.lines.length, 0)
// A failed poll (h null) keeps the last answer's list, so an ended session does not come back meanwhile (review of #168)
let lastExited: number[] = []
const shown = (raw: Board, h: Health | null | undefined, moved: Record<string, Moved>, slept: Record<string, Slept>) => {
  if (h) lastExited = h.exited || []
  // #212 (v0.1.185): the sleep is laid over board.json first, so a line health already found exited still turns into its asleep row
  return dropExited(overlay(withSlept(raw, slept), h?.live), lastExited, p => !!moved[p])
}
// #212: the collector's time as /api/health last told it; a newer one means board.json changed: fetch it now, not at the
// page's next 30 s turn (no new timer: the 5 s health poll carries it)
let liveAt = 0

export const boardSlice: StateCreator<Store, [], [], BoardSlice> = (set, get) => ({
  data: null,
  raw: null,
  loadError: null,
  moved: {},
  health: null,
  healthMiss: 0,
  healthLast: null,
  // the board, then MOVED, then the look timer and the route: tabs follow renumbered windows and restarted pids
  load: async () => {
    try {
      const data = await getBoard(), moved = await getMoved()
      // #212: a sleep stays laid over until a board.json made after it is here; from then on the collector's word holds
      const slept = Object.fromEntries(Object.entries(get().slept).filter(([, x]) => x.gen === data.generated))
      set({ raw: data, data: shown(data, get().health, moved, slept), moved, slept, loadError: null }); get().viewTick(true); get().route()
    } catch (e) { set({ loadError: String(e) }) }
  },
  pollHealth: async () => {
    const { h, gone } = await getHealth()
    // #150: lay the registry's status over board.json; the board object changes only when a line's activity did, so a
    // poll that found nothing new re-renders nothing
    const was = get().data
    rememberSeen(h)   // #237
    set(s => {
      const d = s.raw ? shown(s.raw, h, s.moved, s.slept) : s.data
      return { health: h, healthMiss: gone ? s.healthMiss + 1 : 0, healthLast: h || s.healthLast, data: d && s.data && sameActivity(d, s.data) ? s.data : d }
    })
    // #168: a session that ended since board.json leaves now: its tab closes and the Overview shows (#50's rule)
    const s = get()
    if (s.data !== was && lastExited.length && s.raw && s.data && lineCount(s.data) < lineCount(was)) s.route()
    const at = h?.live?.at || 0
    if (at && at !== liveAt) { const first = !liveAt; liveAt = at; if (!first) void get().load() }   // #212
  },
  slept: {},
  markSlept: (ws, rows, by) => {
    const s = get(); if (!s.raw || !rows.length) return
    const slept = { ...s.slept }, at = Date.now()
    for (const r of rows) if (r.pid) slept[ws + '/' + r.role] = { ws, role: r.role, pid: r.pid, at, gen: s.raw.generated, by }
    set({ slept, data: shown(s.raw, s.health, s.moved, slept) }); get().route()
  },
})

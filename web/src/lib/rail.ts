// #223: the workspace rail, the left sidebar of the rail layout. One row per workspace with a session running (sorted by
// key, as Home sorts its cards), then "Other sessions" (tmux sessions outside every workspace), then the workspaces with
// no session folded into one "Others" row that carries their total. A row's count is the workspace's pending rulings
// (the same items as "Waiting for you"); its hover card lists them oldest first. Pure: loaded by node in the tests.
import type { Workspace } from './types'
import { itemsOf, parseItem, type Waiting } from './waiting.ts'

export const OTHER_WS = 'other'   // the collector's key for tmux sessions outside every workspace (#129)

export interface RailRow { k: string; n: number }
export interface Rail { open: RailRow[]; other: RailRow | null; closed: RailRow[]; closedTotal: number }

export function railRows(W: Record<string, Workspace>): Rail {
  const row = (k: string): RailRow => ({ k, n: itemsOf(W[k]).length })
  const keys = Object.keys(W).sort().filter(k => k !== OTHER_WS)
  const closed = keys.filter(k => !W[k].lines.length).map(row)
  const o = W[OTHER_WS]
  return { open: keys.filter(k => W[k].lines.length > 0).map(row), other: o && o.lines.length ? row(OTHER_WS) : null,
    closed, closedTotal: closed.reduce((a, x) => a + x.n, 0) }
}

// the hover card: every item, the one that has waited longest first; items with no date last, in their own order
export function railWaiting(w: Workspace | null | undefined, now = Date.now()): Waiting[] {
  const xs = itemsOf(w).map((x, i) => ({ x: parseItem(x, now), i }))
  return xs.sort((a, b) => (b.x.days ?? -1) - (a.x.days ?? -1) || a.i - b.i).map(y => y.x)
}

// Narrow windows (the user lays board windows side by side, 856 px wide on 12-10): below RAIL_COMPACT the rail narrows
// to RAIL_NARROW_PX and each name is cut in the middle to NARROW_CHARS (midName), so names that share a start
// (datapipeline_ingest_study / datapipeline_ws_paper) still differ; the full name stays in the hover card. Below
// RIGHT_STRIP the right sidebar folds into a strip of page buttons and opens over the terminal when one is pressed.
// User's ruling 12-10: short names, never icons only.
export const RAIL_COMPACT = 1440, RIGHT_STRIP = 1100, RAIL_NARROW_PX = 176
export const narrowMode = (width: number, layout: 'sessions' | 'rail' = 'rail') => layout === 'rail'
  ? { compact: width < RAIL_COMPACT, strip: width < RIGHT_STRIP }
  // the default layout (sessions on the left): below RAIL_COMPACT the right sidebar folds away entirely and the tab row's
  // workspaces button (with the count waiting elsewhere) opens it over the terminal: no strip, the terminal keeps the
  // columns the classic layout had (user's 856 px windows)
  : { compact: false, strip: width < RAIL_COMPACT }
// what waits for the user in every workspace but this one: the number on the workspaces button of a narrow window
export const elsewhere = (W: Record<string, Workspace>, k: string | null) => Object.keys(W).reduce((n, x) => n + (x === k ? 0 : itemsOf(W[x]).length), 0)

// what another window saved for each workspace's tabs since this one loaded (zustand reads localStorage once): theirs for
// every workspace but the one on screen here, so a switch in this window restores what was last open there (store/route railGo)
export function freshSaved<T>(mine: Record<string, T>, stored: Record<string, T> | undefined, cur: string | null): Record<string, T> {
  const out = { ...mine, ...(stored || {}) }
  if (cur && mine[cur]) out[cur] = mine[cur]
  return out
}

export const NARROW_CHARS = 14
// a name cut in the middle: its start and its end around one ellipsis, at most `max` characters
export function midName(s: string, max = NARROW_CHARS): string {
  if (s.length <= max) return s
  const head = Math.ceil((max - 1) * 0.4), tail = max - 1 - head
  return s.slice(0, head) + '…' + s.slice(s.length - tail)
}

// #153: where a session's tab goes. A workspace shows at most two tabs unless the user asks for more: the controller's
// tab, which nothing replaces, and one staff slot that the next opened session takes over. Every way of opening a
// session (sidebar, Overview, a name in a session's output, notification, another workspace or window, Open as) goes
// through placeTab; a reload goes through keepTwo. Only `fresh` (Ctrl / middle click) adds a tab.
export interface Slot { t: string; hold?: boolean }   // hold: a restart is in flight or failed (#36), the tab stays
// keep (#154): tabs that must not be taken over this time, e.g. one whose Chat box holds an unsent draft

// index of the tab a newly opened session takes over: the one on screen if it may be replaced, else the last that may; -1: none
export function staffSlot<T extends Slot>(tabs: T[], curT: string | null, isCtl: (x: T) => boolean, keep?: (x: T) => boolean): number {
  const ok = (x: T) => !x.hold && !isCtl(x) && !keep?.(x)
  const i = tabs.findIndex(x => x.t === curT && ok(x)); if (i >= 0) return i
  for (let j = tabs.length - 1; j >= 0; j--) if (ok(tabs[j])) return j
  return -1
}

// the tabs after opening `tab`. A session that has a tab keeps it (same array back); the controller's own tab is added
// beside the staff slot, never into it; the replaced slot hands its place to the new tab (the caller keeps its mode).
export function placeTab<T extends Slot>(tabs: T[], curT: string | null, tab: T, fresh: boolean, isCtl: (x: T) => boolean, keep?: (x: T) => boolean): T[] {
  if (tabs.some(x => x.t === tab.t)) return tabs
  const i = fresh || isCtl(tab) ? -1 : staffSlot(tabs, curT, isCtl, keep)
  return i < 0 ? [...tabs, tab] : tabs.map((x, j) => j === i ? tab : x)
}

// a reload: the controller's tab and one staff tab (the one that was on screen, else the last one)
export function keepTwo<T extends Slot>(tabs: T[], cur: string | null, isCtl: (x: T) => boolean): T[] {
  const i = staffSlot(tabs, cur, isCtl)
  return tabs.filter((x, j) => isCtl(x) || j === i)
}

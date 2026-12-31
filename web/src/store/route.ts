// Slice: which workspace and session are shown, the per-window lock (#44, sessionStorage), and the moves between
// workspaces and windows (#57): goLine, goWs, openLine, setLock and route() itself.
import type { StateCreator } from 'zustand'
import type { Line } from '@/lib/types'
import { parseHash, wsHash } from '@/lib/hash'
import { WID, chan, findWin, newWin, raiseMe } from '@/lib/broadcast'
import { SHELL } from '@/lib/shell'
import { placeTab } from '@/lib/tabslot'
import { hasDraft } from '@/lib/drafts'
import { liveLine, newTabId, type Mode, type Tab } from './tabs'
import { readStored } from './stored'
import { freshSaved } from '@/lib/rail'
import type { Store } from '.'

export interface RouteSlice {
  curWs: string | null
  curT: string | null
  lockWs: string | null
  pendOpen: { ws: string; t: string; name: string | null; fresh?: boolean } | null
  route: () => void
  openLine: (t: string, ws: string, name: string, fresh?: boolean) => void
  goLine: (ws: string, l: Line, fresh?: boolean) => void
  sessNames: () => Map<string, string>
  openNamed: (name: string, fresh?: boolean) => boolean
  goWs: (ws: string, l?: Line | null, fresh?: boolean) => Promise<void>
  setLock: (k: string | null) => void
  setMode: (m: Mode) => void
  railGo: (ws: string, win?: boolean) => void
  focusT: string | null           // #223: a terminal to give the keyboard to once it has loaded (the controller a rail click landed on)
}

// a new board window locked to a workspace, optionally on one session (#57); a double click opens one window
async function openWindow(ws: string, l?: Line | null) {
  const key = ws + '|' + (l ? l.target : ''), now = Date.now(); if (now - (newWin[key] || 0) < 5000) return; newWin[key] = now
  try {
    const r = await fetch('/api/window', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ws, target: l ? l.target : '' }) })
    if (!r.ok) alert('Could not open a window for ' + ws + ': ' + ((await r.json()).error || r.status))
  } catch (e) { alert('Could not open a window for ' + ws + ': ' + e) }
}


// A window opened for one workspace (#57): #ws=<k>&lock=1[&t=<target>] locks it and opens that session
let lock0: string | null = null, pend0: RouteSlice['pendOpen'] = null
try { lock0 = sessionStorage.getItem('lockWs') } catch { /* no storage */ }
{ const h = parseHash()
  if (h.ws && h.lock) { lock0 = h.ws; try { sessionStorage.setItem('lockWs', h.ws) } catch { /* ignore */ }
    if (h.t) pend0 = { ws: h.ws, t: h.t, name: null }
    history.replaceState(null, '', wsHash(h.ws)) } }

export const routeSlice: StateCreator<Store, [], [], RouteSlice> = (set, get) => ({
  curWs: null,
  curT: null,
  lockWs: lock0,
  pendOpen: pend0,
  route: () => {
    const s = get(); if (!s.data) return
    const h = parseHash(), k = h.ws
    // #ws=<k>&t=<target> from outside (#134: a notification click, `board open electron <URL>`): open that session,
    // and reduce the hash to #ws=<k> as for a locked window's
    if (k && h.t && !h.lock) { set({ pendOpen: { ws: k, t: h.t, name: null } }); history.replaceState(null, '', wsHash(k)) }
    if (k !== s.curWs) { const was = s.curWs; set({ curWs: k }); get().viewTick(true); set({ curWs: was }) }   // leaving a workspace ends the stay on its tab
    let lockWs = get().lockWs
    if (lockWs && !s.data.workspaces[lockWs]) { lockWs = null; set({ lockWs }); try { sessionStorage.removeItem('lockWs') } catch { /* ignore */ } }   // workspace gone
    if (lockWs && k !== lockWs) { location.replace(wsHash(lockWs)); return }   // a locked window stays put (#44)
    if (k !== get().curWs) {
      get().closeAllTabs(); set({ curWs: k })
      if (k) {
        get().restoreTabs(k); const p = get().pendOpen; set({ pendOpen: null })
        const pl = p && p.ws === k && s.data.workspaces[k]?.lines.find(l => l.target === p.t)
        if (pl) get().openLine(p!.t, k, p!.name || pl.name, p!.fresh); else get().showTab(get().curT)
      }
      return
    }
    if (k && get().pruneTabs(k)) get().showTab(get().curT)
    const p = get().pendOpen, pl = p && p.ws === k && s.data.workspaces[k!]?.lines.find(l => l.target === p.t)
    if (p && p.ws === k) { set({ pendOpen: null }); if (pl) get().openLine(p.t, k!, p.name || pl.name, p.fresh) }   // same workspace: just the tab
  },
  // Every way of opening a session ends here (#142, #153): a session with a tab already goes to that tab; otherwise it
  // takes over the staff slot (lib/tabslot: the tab on screen, else the last one; never the controller's tab, never one
  // held by a restart, never one whose Chat box holds an unsent draft #154), in the same place and mode, with a fresh id so its terminal / chat reconnect. A new tab opens
  // only when there is no such slot, when the session is the controller, or with fresh (Ctrl / middle click).
  openLine: (t, ws, name, fresh) => {
    const s = get(), isCtl = (x: { t: string; pid: number | null }) => liveLine(s, ws, x).l?.role === 'controller'
    const l = s.data?.workspaces[ws]?.lines.find(l => l.target === t)
    const tab: Tab = { id: newTabId(), t, name, mode: 'term', pid: l ? l.pid : null, role: l?.role || null }
    const tabs = placeTab(s.tabs, s.curT, tab, !!fresh, isCtl, x => hasDraft(x.id))   // #154: an unsent Chat draft keeps its tab
    if (tabs !== s.tabs) { const i = tabs.indexOf(tab), was = s.tabs[i]; if (was) tab.mode = was.mode; set({ tabs }) }
    get().showTab(t)
  },
  // a session named in another session's output (#143): the names of this workspace's sessions that have a terminal, and
  // a click on one, which goes to its tab or opens it in the staff slot (#153); Ctrl+click opens a new tab
  sessNames: () => { const g = get(), ls = g.curWs ? g.data?.workspaces[g.curWs]?.lines || [] : []
    return new Map(ls.filter(l => l.target && l.name).map(l => [l.name, l.target!])) },
  openNamed: (name, fresh) => { const g = get(), t = g.sessNames().get(name); if (!t || !g.curWs) return false
    g.openLine(t, g.curWs, name, fresh); return true },
  goLine: (ws, l, fresh) => { if (ws === get().curWs) get().openLine(l.target!, ws, l.name, fresh); else get().goWs(ws, l, fresh) },
  // Another workspace (#57): a board window already showing it opens the session and is raised; with none, a locked
  // window asks the server for a new window locked to it; an unlocked one switches in place.
  goWs: async (ws, l, fresh) => {
    const w = await findWin(ws)
    if (ws === get().curWs) { l ? get().openLine(l.target!, ws, l.name, fresh) : get().showTab(null); return }   // the first of a double click already switched here
    if (w && chan) { chan.postMessage({ q: 'open', to: w.wid, ws, t: l ? l.target : null, pid: l ? l.pid : null, fresh: !!fresh }); return }
    if (!get().lockWs) { if (l) set({ pendOpen: { ws, t: l.target!, name: l.name, fresh } }); location.hash = wsHash(ws); return }
    await openWindow(ws, l)
  },
  // #223: a click on a workspace in the rail switches this window in place, whatever window shows it already, and lands on
  // its controller's terminal with the keyboard in it (no controller running: the Overview, where its row offers Wake).
  // A locked window takes the new workspace as its lock: the lock is what this window remembers across a reboot (#78).
  // Ctrl / middle click (win): a new window for that workspace instead.
  focusT: null,
  railGo: (ws, win) => {
    const s = get(), w = s.data?.workspaces[ws]; if (!w) return
    set({ peek: false })
    const ctl = w.lines.find(l => l.role === 'controller' && l.target) || null
    if (win) { void openWindow(ws, ctl); return }
    if (ws === s.curWs) { if (ctl) { get().openLine(ctl.target!, ws, ctl.name); set({ focusT: ctl.target }) } else get().showTab(null); return }
    set({ tabsSaved: freshSaved(s.tabsSaved, readStored().tabsSaved, s.curWs) })
    if (s.lockWs) get().setLock(ws)
    set({ pendOpen: ctl ? { ws, t: ctl.target!, name: ctl.name } : null, focusT: ctl ? ctl.target : null })
    if (!ctl) set({ tabsSaved: { ...get().tabsSaved, [ws]: { ...(get().tabsSaved[ws] || { tabs: [] }), cur: null } } })   // no controller: the Overview, not the staff tab left open last time
    location.hash = wsHash(ws)
  },
  // per window; the shell keeps the lock too, to restore the window after a reboot (#78)
  setLock: k => {
    set({ lockWs: k }); try { if (k) sessionStorage.setItem('lockWs', k); else sessionStorage.removeItem('lockWs') } catch { /* ignore */ }
    if (SHELL && window.boardShell!.lock) window.boardShell!.lock(k)
  },
  setMode: m => { const { curT } = get(); if (!get().tabs.find(x => x.t === curT)) return; get().patchTab(get().tabs.find(x => x.t === curT)!.id, { mode: m }); get().showTab(curT) },
})

// another board window asks who shows a workspace, or hands this one a session to open (#57). The asker's board.json may
// be newer than ours: a target we do not know, or know with another pid, reloads first.
export function listenWindows(get: () => Store, inApp: () => boolean) {
  chan?.addEventListener('message', async e => {
    const m = e.data || {}, s = get(), w = s.data && s.curWs === m.ws && s.data.workspaces[m.ws]
    if (m.q === 'who' && w && inApp()) chan!.postMessage({ q: 'here', id: m.id, wid: WID, lock: s.lockWs === m.ws })
    if (m.q === 'open' && m.to === WID && w) {
      const find = () => { const g = get(); return m.t && g.curWs === m.ws && g.data?.workspaces[m.ws]?.lines.find(l => l.target === m.t && (!m.pid || l.pid === m.pid)) }
      let l = find(); if (m.t && !l) { await get().load(); l = find() }
      if (get().curWs !== m.ws) return
      if (l) get().openLine(l.target!, m.ws, l.name, !!m.fresh); else get().showTab(null)
      raiseMe()
    }
  })
}

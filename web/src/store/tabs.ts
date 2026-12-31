// Slice: the open tabs of the workspace on screen. A tab belongs to one session, identified by the claude pid seen when
// it was opened; the tmux target is only where that session lives now (tmux reuses and renumbers window indexes). Saved
// per workspace so a reload restores them. Also the restart state of each tab (#36), which RestartFlow drives.
// #206: file tabs live beside them in fileTabs: no session, one file read only (lib/fileview). Their key starts with 'f:'
// and sits in curT like a target, so every session-tab lookup (tabs.find(x => x.t === curT)) simply finds none.
import type { StateCreator } from 'zustand'
import type { ChatMsg, Line, RestartCheck } from '@/lib/types'
import type { OlJump } from '@/lib/outline'
import { focusPane } from '@/lib/api'
import { keepTwo } from '@/lib/tabslot'
import { pruneList } from '@/lib/prune'
import { isFileKey, restoreFile, type FileTab, type SavedFile } from '@/lib/fileview'
import type { Store } from '.'

export type Mode = 'term' | 'chat'
export interface RsMsg { cls: 'run' | 'ok' | 'bad'; text: string; title?: string; detail?: string }
export interface Tab {
  id: string                      // stable while t follows renumbers and pid follows restarts
  t: string; name: string; mode: Mode; pid: number | null
  hold?: boolean                  // kept open while a restart is in flight or failed
  role?: string | null            // #212: the workspace role of its session, learnt while it runs
  ended?: number | null           // #212: when its session was found gone (ms): the tab shows that and Wake, not ttyd's "[exited]"
  downGen?: string | null         // #216: the board.json round that first listed its line asleep / closed (ended needs a second)
  rs?: RestartCheck | null; rsMsg?: RsMsg | null; rsBusy?: boolean; veilT0?: number | null
}
export interface Saved { tabs: { t: string; name: string; mode: Mode; pid: number | null }[]; cur: string | null; files?: SavedFile[] }

export interface TabsSlice {
  tabs: Tab[]
  fileTabs: FileTab[]             // #206
  openFile: (f: FileTab) => void
  patchFile: (t: string, p: Partial<FileTab>) => void
  tabsSaved: Record<string, Saved>
  lastFocus: string | null
  saveTabs: () => void
  restoreTabs: (ws: string) => boolean
  pruneTabs: (ws: string) => boolean
  showTab: (t: string | null) => void
  closeTab: (t: string) => void
  closeAllTabs: () => void
  closeCurTab: () => boolean
  patchTab: (id: string, p: Partial<Tab>) => void
  // #205: what a mounted Chat has loaded, by tab id, for the right sidebar's outline (its ▸ and jump targets); not saved
  chatMsgs: Record<string, { msgs: ChatMsg[]; key: string }>
  setChatMsgs: (id: string, v: { msgs: ChatMsg[]; key: string } | null) => void
  // #205: a prompt the outline asked a tab's Chat to show; the Chat clears it once it has (or has asked for) that prompt
  olJump: OlJump | null
  setOlJump: (j: OlJump | null) => void
}

let tabSeq = 0
export const newTabId = () => 'tab' + (++tabSeq)

// The line a tab stands for: by pid (by target for tabs saved before pids were), following a restart to its new pid
export function liveLine(s: Store, ws: string, x: { t: string; pid: number | null }): { l: Line | null; pid: number | null } {
  const w = s.data?.workspaces[ws]; if (!w) return { l: null, pid: x.pid }
  let l = w.lines.find(l => x.pid != null ? l.pid === x.pid : l.target === x.t) || null, pid = x.pid
  const mv = x.pid != null && !l && s.moved[x.pid]
  if (mv && mv.newpid) { l = w.lines.find(l => l.pid === mv.newpid) || null; if (l) pid = mv.newpid }   // restarted (#36)
  return { l, pid }
}

export const tabsSlice: StateCreator<Store, [], [], TabsSlice> = (set, get) => ({
  tabs: [],
  fileTabs: [],
  // #206: the same file again goes to its tab; a new one is added at the end, never in a session's place
  openFile: f => { if (!get().fileTabs.some(x => x.t === f.t)) set({ fileTabs: [...get().fileTabs, f] }); get().showTab(f.t) },
  patchFile: (t, p) => set(s => ({ fileTabs: s.fileTabs.map(x => x.t === t ? { ...x, ...p } : x) })),
  tabsSaved: {},
  chatMsgs: {},
  setChatMsgs: (id, v) => set(s => { const { [id]: _, ...rest } = s.chatMsgs; return { chatMsgs: v ? { ...rest, [id]: v } : rest } }),
  olJump: null,
  setOlJump: olJump => set({ olJump }),
  lastFocus: null,
  saveTabs: () => {
    const { curWs, tabs, fileTabs, curT, tabsSaved } = get(); if (!curWs) return
    set({ tabsSaved: { ...tabsSaved, [curWs]: { tabs: tabs.map(x => ({ t: x.t, name: x.name, mode: x.mode, pid: x.pid })), cur: curT,
      ...(fileTabs.length ? { files: fileTabs.map(x => ({ base: x.base, rel: x.rel, from: x.from })) } : {}) } } })
  },
  restoreTabs: ws => {
    const s = get(), st = s.tabsSaved[ws]
    const files = (st?.files || []).filter(x => x && x.base && typeof x.rel === 'string').map(restoreFile)   // #206: every file tab comes back
    if (!st || (!st.tabs.length && !files.length)) return false
    let cur: string | null = null; const tabs: Tab[] = []
    st.tabs.forEach(x => {
      let { l, pid } = liveLine(s, ws, x)
      if (!l && x.pid != null && s.moved[x.pid] && !s.moved[x.pid].done) l = { target: x.t, pid: x.pid } as Line   // mid-restart (#36): keep it
      if (!l || !l.target || tabs.find(y => y.t === l!.target)) return
      if (x.t === st.cur) cur = l.target
      tabs.push({ id: newTabId(), t: l.target, name: x.name, mode: x.mode || 'term', pid: l.pid ?? pid, role: l.role || null })
    })
    // #153: a reload keeps the controller's tab and one staff tab, whatever was open (Ctrl-opened extras included)
    const kept = keepTwo(tabs, cur, x => liveLine(s, ws, x).l?.role === 'controller')
    const fc = isFileKey(st.cur) && files.some(x => x.t === st.cur) ? st.cur : null
    set({ tabs: kept, fileTabs: files, curT: fc || (kept.find(x => x.t === cur) ? cur : null) })
    return true
  },
  // Every data refresh: close tabs whose session ended or lost its pane (#50), follow renumbered windows. If the shown
  // tab closes, fall back to Overview, never another session's terminal, so keys meant for it land nowhere else.
  // #212: a tab whose session was a workspace role's (put to sleep, or a plain /exit) stays, marked ended: it says so and
  // offers Wake; once a session of that role runs again the tab follows it (a fresh id, so the terminal connects anew),
  // or gives way when that session already has a tab of its own. A session with no role closes its tab as before.
  pruneTabs: ws => {
    const s = get(), w = s.data?.workspaces[ws]; if (!w) return false
    const r = pruneList(s.tabs, s.curT, { w, live: x => liveLine(s, ws, x), moving: p => !!s.moved[p], newId: newTabId, now: Date.now(), isFile: isFileKey,
      gen: s.raw?.generated || '', sleptHere: role => !!s.slept[ws + '/' + role] })
    if (r.changed) set({ tabs: r.tabs, curT: r.curT })
    return r.changed
  },
  showTab: t => {
    set({ curT: t }); const s = get(), tb = s.tabs.find(x => x.t === t)
    s.viewTick(true)
    const fk = tb && tb.mode === 'term' ? t : null
    if (fk && fk !== s.lastFocus) focusPane(fk)   // only on a real switch, not on refreshes (#28)
    set({ lastFocus: fk }); get().saveTabs()
  },
  closeTab: t => {
    if (isFileKey(t)) {   // #206: the last file tab left, else the last session tab
      const fileTabs = get().fileTabs.filter(x => x.t !== t), tabs = get().tabs; set({ fileTabs })
      if (get().curT === t) get().showTab(fileTabs.length ? fileTabs[fileTabs.length - 1].t : tabs.length ? tabs[tabs.length - 1].t : null); else get().saveTabs()
      return
    }
    const tabs = get().tabs.filter(x => x.t !== t); set({ tabs })
    if (get().curT === t) get().showTab(tabs.length ? tabs[tabs.length - 1].t : null); else get().saveTabs()
  },
  closeAllTabs: () => set({ tabs: [], fileTabs: [], curT: null }),
  // Ctrl+W / Ctrl+Shift+W (#89): the Overview is pinned, so there it is a no-op
  closeCurTab: () => { const { curWs, curT } = get(); if (!curWs || !curT) return false; get().closeTab(curT); return true },
  patchTab: (id, p) => set(s => ({ tabs: s.tabs.map(x => x.id === id ? { ...x, ...p } : x) })),
})

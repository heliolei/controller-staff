// The one store (1-4): five slices, components subscribe to the part they draw, so a change redraws only what uses it.
// Persisted under one localStorage entry 'csb' (theme termZoom homeDensity homeView tabs seen seen0 flowLegend flowFx chatWide
// nosb aboutOpen folds files filesW filesSort rightTab layout railTab railRight), replacing app.html's eleven keys and their try/catch blocks. Several board windows share the entry, so a
// write merges only the fields this window changed: one window's theme or tabs never overwrite another's.
import { create } from 'zustand'
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware'
import { boardSlice, type BoardSlice } from './board'
import { routeSlice, type RouteSlice } from './route'
import { tabsSlice, type TabsSlice } from './tabs'
import { seenSlice, type SeenSlice } from './seen'
import { prefsSlice, migratePrefs, PREFS_VERSION, type PrefsSlice } from './prefs'

export type Store = BoardSlice & RouteSlice & TabsSlice & SeenSlice & PrefsSlice

import { KEY, readStored } from './stored'
export { KEY, readStored }

// First run on an origin that served app.html: take its eleven keys over once, so theme, tabs and seen marks carry on
try {
  if (!localStorage.getItem(KEY)) {
    const g = (k: string) => localStorage.getItem(k), j = (k: string) => { try { return JSON.parse(g(k) || 'null') } catch { return null } }
    const st: Record<string, unknown> = {}
    if (g('theme')) st.theme = g('theme')
    if (g('termZoom')) st.termZoom = parseFloat(g('termZoom')!)
    if (g('homeDensity')) st.homeDensity = g('homeDensity')
    if (j('tabs')) st.tabsSaved = j('tabs')
    if (j('csbSeen')) st.seen = j('csbSeen')
    if (g('csbSeen0')) st.seen0 = +g('csbSeen0')!
    if (g('flowLegend')) st.flowLegend = g('flowLegend') === '1'
    if (g('flowFx')) st.flowFx = g('flowFx')
    if (g('chatWide') !== null) st.chatWide = g('chatWide') === '1'
    if (g('nosb') !== null) st.nosb = g('nosb') === '1'
    if (Object.keys(st).length) localStorage.setItem(KEY, JSON.stringify({ state: st, version: 0 }))
  }
} catch { /* no storage */ }

let written: Record<string, string> = {}
const mergingStorage: StateStorage = {
  getItem: name => { try { const v = localStorage.getItem(name); if (v) written = Object.fromEntries(Object.entries(JSON.parse(v).state || {}).map(([k, x]) => [k, JSON.stringify(x)])); return v } catch { return null } },
  setItem: (name, value) => {
    try {
      const mine = JSON.parse(value), cur = JSON.parse(localStorage.getItem(name) || '{}'), state = cur.state || {}
      for (const [k, x] of Object.entries(mine.state)) { const s = JSON.stringify(x); if (s !== written[k]) { state[k] = x; written[k] = s } }
      localStorage.setItem(name, JSON.stringify({ state, version: mine.version }))
    } catch { /* no storage: the page still works, it only forgets */ }
  },
  removeItem: name => { try { localStorage.removeItem(name) } catch { /* ignore */ } },
}

export const useStore = create<Store>()(
  persist(
    (...a) => ({ ...boardSlice(...a), ...routeSlice(...a), ...tabsSlice(...a), ...seenSlice(...a), ...prefsSlice(...a) }),
    {
      name: KEY,
      version: PREFS_VERSION, migrate: (st, v) => migratePrefs(st as Record<string, unknown>, v) as unknown as Store,   // #223
      storage: createJSONStorage(() => mergingStorage),
      partialize: s => ({ theme: s.theme, termZoom: s.termZoom, homeDensity: s.homeDensity, homeView: s.homeView, tabsSaved: s.tabsSaved, seen: s.seen, seen0: s.seen0,
        flowLegend: s.flowLegend, flowFx: s.flowFx, chatWide: s.chatWide, olStarred: s.olStarred, nosb: s.nosb, stateFilter: s.stateFilter, aboutOpen: s.aboutOpen, folds: s.folds,
        files: s.files, filesW: s.filesW, filesSort: s.filesSort, rightTab: s.rightTab, layout: s.layout, railTab: s.railTab, railRight: s.railRight }),
    },
  ),
)

// another window looked at a session: take its seen marks (app.html's 'storage' listener on csbSeen)
addEventListener('storage', e => {
  if (e.key !== KEY) return
  const st = readStored(), s = useStore.getState()
  if (JSON.stringify(st.seen || {}) !== JSON.stringify(s.seen) || (st.seen0 || 0) !== s.seen0) useStore.setState({ seen: st.seen || {}, seen0: st.seen0 || s.seen0 })
})

// Replies that ended before this board first ran count as seen: the floor is set once, on the first run
if (!useStore.getState().seen0) useStore.setState({ seen0: Math.floor(Date.now() / 1000) })

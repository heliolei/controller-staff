// Slice: theme, terminal zoom (#30), home density (#56), sidebar shown, chat width, the flow
// view's legend / effect and the Files panel (#204).
import type { StateCreator } from 'zustand'
import type { Store } from '.'
import type { Filter } from '@/lib/state'
import type { FileSort } from '@/lib/files'

export const THEMES = [
  { id: 'dark', name: 'Dark', sw: '#141413' },
  { id: 'graphite', name: 'Graphite', sw: '#27292d' },
  { id: 'slate', name: 'Slate', sw: '#232a33' },
  { id: 'light', name: 'Light', sw: '#f4f3ef' },
  { id: 'sepia', name: 'Sepia', sw: '#efe7d8' },
] as const
export type Theme = (typeof THEMES)[number]['id']
export type Density = 'auto' | 'comfy' | 'compact'
export type RightTab = 'files' | 'outline' | 'sessions' | 'workspaces'   // #205: the right sidebar's pages; #223: Workspaces in the default layout, Sessions in the rail one
// #223: 'sessions' (default): the sessions on the left as before, the workspaces on the right sidebar's first page;
// 'rail': the workspaces on the left, the sessions on the right. Stored before the swap (12-10, version 0): moved to 'sessions'.
export type Layout = 'sessions' | 'rail'
export type HomeView = 'detail' | 'summary'   // #196: the workspace list, every session per card or one line per workspace
export const ZOOMS = [.6, .7, .8, .9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2]

export interface PrefsSlice {
  theme: Theme
  termZoom: number
  homeDensity: Density
  homeView: HomeView
  nosb: boolean
  chatWide: boolean
  olStarred: boolean     // #190: the outline shows the starred prompts only
  flowLegend: boolean
  flowFx: string
  aboutOpen: boolean    // #156: the sidebar's About block, folded by default
  folds: Record<string, boolean>   // #161: the sidebar sessions whose branches are folded, by '<workspace>/<role>'; absent = open
  stateFilter: Filter   // #144: the session lists' state filter, on Home and in the sidebar
  files: boolean        // #204: the right sidebar (Files) open; closed by default
  filesW: number        // #204: its width in px
  filesSort: FileSort   // #204: folders first, then by name or newest first
  rightTab: RightTab    // #205: the right sidebar's page last chosen (the Chat outline moved there from its own column); #223: Workspaces first
  layout: Layout        // #223
  railTab: RightTab     // #223: the right sidebar's page in the rail layout, kept apart from the default one's (Sessions first)
  railRight: boolean    // #223: the right sidebar open in the rail layout (open by default: the sessions live there)
  setTheme: (t: Theme) => void
  stepZoom: (d: number) => void
  setDensity: (d: Density) => void
  setView: (v: HomeView) => void
  toggleSide: () => void
  setChatWide: (on: boolean) => void
  toggleOlStarred: () => void
  setFlowLegend: (on: boolean) => void
  setFlowFx: (fx: string) => void
  setStateFilter: (f: Filter) => void
  toggleAbout: () => void
  toggleFold: (key: string) => void
  toggleFiles: () => void
  setFilesW: (w: number) => void
  setFilesSort: (by: FileSort) => void
  setRightTab: (t: RightTab) => void
  showOutline: () => void
  setLayout: (l: Layout) => void
  peek: boolean         // #223: a narrow window's folded right sidebar laid over the terminal; not saved
  setPeek: (on: boolean) => void
}

// #223: the right sidebar as the current layout has it: open or not, and on which page (each layout has its own first page)
export const panelOpen = (s: Pick<PrefsSlice, 'layout' | 'files' | 'railRight'>) => s.layout === 'rail' ? s.railRight : s.files
export const panelPage = (s: Pick<PrefsSlice, 'layout' | 'rightTab' | 'railTab'>): RightTab =>
  s.layout === 'rail' ? (s.railTab === 'workspaces' ? 'sessions' : s.railTab) : s.rightTab === 'sessions' ? 'workspaces' : s.rightTab
// #223: the store's stored prefs from before the swap (version 0): the default layout, its right sidebar open on Workspaces
export const PREFS_VERSION = 4
// #226: the right sidebar's default width is its narrowest, FILES_MIN in lib/files (160; the user's choice). Earlier
// defaults: 280, 256 and 240 in the v0.1.199 rounds. A width still at one of them was never dragged (or was reset by a
// double click on the edge), so it moves to the new default; a width the user dragged to is kept
export const FILES_W = 160, FILES_W_OLD = [280, 256, 240]
export const migratePrefs = (st: Record<string, unknown>, v: number) => {
  let s = v < 1 ? { ...st, layout: 'sessions', files: true, rightTab: 'workspaces' } : st
  if (v < 4 && FILES_W_OLD.includes(s.filesW as number)) s = { ...s, filesW: FILES_W }
  return s
}

export const prefsSlice: StateCreator<Store, [], [], PrefsSlice> = (set, get) => ({
  theme: 'dark',
  termZoom: 1,
  homeDensity: 'auto',
  homeView: 'detail',
  nosb: false,
  chatWide: false,
  olStarred: false,
  flowLegend: false,
  flowFx: 'dash',
  stateFilter: 'all',
  aboutOpen: false,
  folds: {},
  files: true,
  filesW: FILES_W,
  filesSort: 'name',
  rightTab: 'workspaces',
  layout: 'sessions',
  railTab: 'sessions',
  railRight: true,
  setTheme: theme => set({ theme }),
  stepZoom: d => { const i = ZOOMS.indexOf(get().termZoom); set({ termZoom: d === 0 ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + d))] }) },
  setDensity: homeDensity => set({ homeDensity }),
  setView: homeView => set({ homeView }),
  toggleSide: () => set(s => ({ nosb: !s.nosb })),
  setChatWide: chatWide => set({ chatWide }),
  toggleOlStarred: () => set(s => ({ olStarred: !s.olStarred })),
  setFlowLegend: flowLegend => set({ flowLegend }),
  setFlowFx: flowFx => set({ flowFx }),
  setStateFilter: stateFilter => set({ stateFilter }),
  toggleAbout: () => set(s => ({ aboutOpen: !s.aboutOpen })),
  toggleFiles: () => set(s => s.layout === 'rail' ? { railRight: !s.railRight } : { files: !s.files }),
  setFilesW: filesW => set({ filesW }),
  setFilesSort: filesSort => set({ filesSort }),
  setRightTab: t => set(s => s.layout === 'rail' ? { railTab: t } : { rightTab: t }),
  // #205: the Chat page's outline button: open the right sidebar on Outline; already there, close it
  showOutline: () => set(s => s.layout === 'rail'
    ? (s.railRight && s.railTab === 'outline' ? { railRight: false } : { railRight: true, railTab: 'outline' })
    : (s.files && s.rightTab === 'outline' ? { files: false } : { files: true, rightTab: 'outline' })),
  setLayout: layout => set({ layout, peek: false }),
  peek: false,
  setPeek: peek => set({ peek }),
  toggleFold: key => set(s => { const { [key]: was, ...rest } = s.folds; return { folds: was ? rest : { ...rest, [key]: true } } }),
})

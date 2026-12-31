// Inner tab strip: pinned Overview, then the controller (by pid, so a renumbered window keeps its place, #40), then
// the other sessions by name, fix2 before fix10 (#97). No scrollbar: the wheel scrolls it and the open tab stays in view (#18).
import { useEffect, useRef } from 'react'
import { panelOpen } from '@/store/prefs'
import { elsewhere, narrowMode } from '@/lib/rail'
import { useWidth } from './useWidth'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '@/store'
import { liveLine } from '@/store/tabs'
import { lineName } from '@/lib/names'
import { cn } from '@/lib/cn'
import { lineState, TabIcon } from '../LineState'
import { FileText, FileX, LayoutList, PanelRightOpen } from 'lucide-react'

export const SideIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"><rect x="1.5" y="2.5" width="13" height="11" rx="2.2" /><path d="M6 2.5v11" /></svg>
export const LockIcon = ({ on }: { on: boolean }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="7" width="10" height="7" rx="1.6" />
    <path d={on ? 'M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2' : 'M5.2 7V5a2.8 2.8 0 0 1 5.5-.7'} /></svg>)

export default function Tabs({ k }: { k: string }) {
  const s = useStore(useShallow(s => ({ tabs: s.tabs, fileTabs: s.fileTabs, curT: s.curT, nosb: s.nosb, files: panelOpen(s), seen: s.seen, seen0: s.seen0, data: s.data, moved: s.moved })))
  const bar = useRef<HTMLDivElement>(null)
  const rail = useStore(s => s.layout === 'rail'), peek = useStore(s => s.peek), width = useWidth(), fold = !rail && narrowMode(width, 'sessions').strip   // the hook runs whatever the layout (a short-circuit here broke the layout switch)
  const away = useStore(s => elsewhere(s.data!.workspaces, k))
  const st = useStore.getState()
  const lines = s.data!.workspaces[k].lines
  const isCtl = (x: { t: string; pid: number | null }) => liveLine(st, k, x).l?.role === 'controller'
  const abc = (a: { name: string }, b: { name: string }) => String(a.name || '').localeCompare(String(b.name || ''), 'en', { numeric: true, sensitivity: 'base' })
  const order = [...s.tabs.filter(isCtl).sort(abc), ...s.tabs.filter(x => !isCtl(x)).sort(abc)]
  useEffect(() => { bar.current?.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [s.curT, s.tabs.length])
  useEffect(() => {
    const b = bar.current!
    const wheel = (e: WheelEvent) => { if (b.scrollWidth > b.clientWidth && !e.deltaX) { b.scrollLeft += e.deltaY; e.preventDefault() } }
    b.addEventListener('wheel', wheel, { passive: false }); return () => b.removeEventListener('wheel', wheel)
  }, [])

  const w = s.data!.workspaces[k]
  const tab = (t: string | null, name: string, pin: boolean, ll?: ReturnType<typeof liveLine>['l']) => {
    const l = t ? lines.find(l => l.target === t) : null, ls = l ? lineState(l, w, s.seen, s.seen0) : null   // waiting for you (#61), and the ball (#144)
    const shown = ll ? lineName(ll, k, w) : name
    return (
      <div key={t ?? ''} data-t={t ?? ''} onClick={() => st.showTab(t)}
        className={cn('tab flex max-w-65 cursor-pointer items-center gap-2 rounded-t-md border border-b-0 border-transparent px-3.5 py-2 text-body whitespace-nowrap select-none',
          s.curT === t ? 'on relative top-px border-line bg-bg font-semibold text-fg shadow-[inset_0_3px_0_var(--acc),0_-2px_10px_rgba(0,0,0,.25)]' : 'text-dim hover:bg-hover hover:text-fg')}>
        {ls && <TabIcon s={ls} />}{/* #144: one icon, the most urgent; the sidebar has the words */}
        <span className="truncate" title={shown !== name ? name : undefined}>{shown}</span>{/* #132: same fold as card and sidebar */}
        {!pin && <span className="x rounded-sm px-0.5 text-meta leading-none text-dim hover:bg-line hover:text-fg" title="Close" onClick={e => { e.stopPropagation(); st.closeTab(t!) }}>✕</span>}
      </div>
    )
  }
  return (
    <div id="tabs" ref={bar} className="flex min-h-10 items-end gap-0.5 overflow-x-auto border-b border-b-line bg-panel px-2.5 pt-1.5 [scrollbar-width:none]">
      {s.nosb && <span id="sbtn" className="sbt mr-1.5 mb-1 self-center" title="Show sidebar (Ctrl+B)" onClick={st.toggleSide}><SideIcon /></span>}
      {tab(null, 'Overview', true)}
      {order.map(x => tab(x.t, x.name, false, liveLine(st, k, x).l))}
      {/* #206: file tabs after the sessions, in the order opened; the tooltip has the whole path */}
      {s.fileTabs.map(f => (
        <div key={f.t} data-t={f.t} onClick={() => st.showTab(f.t)} title={f.rel + (f.gone ? '\nFile no longer exists' : '')}
          className={cn('tab ftab flex max-w-65 cursor-pointer items-center gap-2 rounded-t-md border border-b-0 border-transparent px-3.5 py-2 text-body whitespace-nowrap select-none',
            s.curT === f.t ? 'on relative top-px border-line bg-bg font-semibold text-fg shadow-[inset_0_3px_0_var(--acc),0_-2px_10px_rgba(0,0,0,.25)]' : 'text-dim hover:bg-hover hover:text-fg')}>
          {f.gone ? <FileX className="size-3.5 flex-none text-warn" strokeWidth={1.8} /> : <FileText className="size-3.5 flex-none" strokeWidth={1.8} />}
          <span className={cn('truncate', f.gone && 'line-through')}>{f.name}</span>
          <span className="x rounded-sm px-0.5 text-meta leading-none text-dim hover:bg-line hover:text-fg" title="Close" onClick={e => { e.stopPropagation(); st.closeTab(f.t) }}>✕</span>
        </div>))}
      {/* #204: the Files panel's open button, kept in view at the right end however many tabs scroll; open, its header has the close button */}
      {fold ? !peek && <span id="wsbtn" className="sbt sticky right-0 mb-1 ml-auto inline-flex w-auto items-center gap-1 self-center bg-panel px-1.5"
          title={'Workspaces' + (away ? ' · ' + away + ' item' + (away > 1 ? 's' : '') + ' wait for you in other workspaces' : '') + '\nOpens over the terminal; Esc or picking one folds it back'}
          onClick={() => { st.setRightTab('workspaces'); st.setPeek(true) }}>{/* #223: a narrow window folds the right sidebar; this opens it over the terminal */}
          <LayoutList className="size-4" strokeWidth={1.6} />{away > 0 && <span data-away={away} className="text-meta font-semibold text-acc">{away}</span>}</span>
      : !s.files && <span id="fbtn" className="sbt sticky right-0 mb-1 ml-auto self-center bg-panel" title="Show files (Ctrl+Shift+E)" onClick={st.toggleFiles}><PanelRightOpen className="size-4" strokeWidth={1.6} /></span>}
    </div>
  )
}

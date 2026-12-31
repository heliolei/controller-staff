// Workspace page: Sidebar (classic) or the workspace rail (#223) | inner tabs + frames (Overview, terminals, chats, restart veils) + status bar | Files (#204).
// Terminals stay mounted while hidden (#30); a chat stays mounted once opened, so its draft and scroll survive.
import { useRef } from 'react'
import { useWidth } from './useWidth'
import { useStore } from '@/store'
import { cn } from '@/lib/cn'
import { cardTitle, lineName } from '@/lib/names'
import { liveLine } from '@/store/tabs'
import Sidebar from './Sidebar'
import Rail from './Rail'
import { narrowMode } from '@/lib/rail'
import { panelOpen } from '@/store/prefs'
import Tabs from './Tabs'
import Overview from './Overview'
import Terminal from './Terminal'
import Ended, { SleepVeil } from './Ended'
import Chat from './Chat'
import Files from './Files'
import FileView from './FileView'
import { FileText } from 'lucide-react'
import { AlertChip } from '../chrome/Outage'
import UsageStrip from '@/components/chrome/Usage'
import { RestartButton, RestartFlow, Veil } from '../restart/RestartFlow'

const seg = 'inline-flex overflow-hidden rounded-sm border border-line ml-2'
const segI = (on: boolean) => cn('cursor-pointer px-2 py-px text-meta text-mute', on && 'bg-sel font-semibold text-fg')

function Bar({ k }: { k: string }) {
  const curT = useStore(s => s.curT), tb = useStore(s => s.tabs.find(x => x.t === s.curT)), ft = useStore(s => s.fileTabs.find(x => x.t === s.curT))
  const termZoom = useStore(s => s.termZoom), chatWide = useStore(s => s.chatWide)
  const W = useStore(s => s.data!.workspaces)
  const { setMode, stepZoom, setChatWide } = useStore.getState()
  const ll = tb && liveLine(useStore.getState(), k, tb).l, shown = tb ? (ll ? lineName(ll, k, W[k]) : tb.name) : ''   // #133: same fold as the tab
  return (
    <div id="bar" className="flex min-h-7 items-center gap-2.5 border-t border-line bg-panel px-3 py-1 text-meta text-mute">
      {ft ? <>{/* #206: a file tab has no session: no Terminal / Chat, no restart */}
        <FileText className="size-3.5 flex-none" strokeWidth={1.8} /><b className="truncate font-semibold text-fg" title={ft.rel}>{ft.name}</b><span>read only</span>
      </> : curT && tb ? <>
        <b className="font-semibold text-fg" title={tb.name}>{shown}</b>
        <span className={seg}><span className={segI(tb.mode === 'term')} onClick={() => setMode('term')}>Terminal</span><span className={segI(tb.mode === 'chat')} onClick={() => setMode('chat')}>Chat</span></span>
        {tb.mode === 'term'
          ? <span className={seg} title="Terminal text size (all terminal tabs)">
              <span className={segI(false)} title="Smaller" onClick={() => stepZoom(-1)}>A−</span>
              <span className={cn(segI(false), 'min-w-9.5 text-center')} title="Reset to 100%" onClick={() => stepZoom(0)}>{Math.round(termZoom * 100)}%</span>
              <span className={segI(false)} title="Larger" onClick={() => stepZoom(1)}>A+</span></span>
          : <span className={seg} title="Chat column width (all chat tabs)">
              <span className={segI(!chatWide)} onClick={() => setChatWide(false)}>Narrow</span><span className={segI(chatWide)} onClick={() => setChatWide(true)}>Wide</span></span>}
        <RestartButton />
      </> : <span title={k}>{cardTitle(k, W)}</span>}
      <span className="ml-auto flex min-w-0 items-center gap-2.5"><AlertChip /><UsageStrip /></span>{/* #200: plan usage at the right end, in Overview and session tabs alike; hover for the card */}   {/* #146: no fixed labels here; the web version stays on Home */}
    </div>
  )
}

export default function Workspace({ k }: { k: string }) {
  const curT = useStore(s => s.curT)
  const tabs = useStore(s => s.tabs)
  const fileTabs = useStore(s => s.fileTabs)
  const nosb = useStore(s => s.nosb)
  const files = useStore(s => panelOpen(s)), rail = useStore(s => s.layout === 'rail')
  const nm = narrowMode(useWidth(), rail ? 'rail' : 'sessions')   // #223: a narrow window folds the right sidebar (and the rail's names)
  const chatsOpened = useRef(new Set<string>())
  tabs.forEach(x => { if (x.mode === 'chat') chatsOpened.current.add(x.id) })
  return (
    <div id="ws" className={cn('h-full', files && !nm.strip && 'files-open')}>
      <div id="wrap" className="relative flex h-full">
        {!nosb && (rail ? <Rail k={k} compact={nm.compact} /> : <Sidebar k={k} />)}
        <main id="main" className="flex min-w-0 flex-1 flex-col">
          <Tabs k={k} />
          <div id="frames" className="relative min-h-0 flex-1 overflow-hidden">
            {!curT && <div id="dash" className="absolute inset-0 overflow-auto"><Overview k={k} /></div>}
            {tabs.map(x => <Terminal key={x.id} tab={x} shown={x.t === curT && x.mode === 'term'} />)}
            {tabs.filter(x => chatsOpened.current.has(x.id)).map(x => <Chat key={'c' + x.id} tab={x} shown={x.t === curT && x.mode === 'chat'} />)}
            {tabs.map(x => <Veil key={'v' + x.id} tab={x} />)}
            {tabs.filter(x => x.ended).map(x => <Ended key={'e' + x.id} tab={x} k={k} shown={x.t === curT} />)}{/* #212: over its terminal or chat */}
            {tabs.map(x => <SleepVeil key={'s' + x.id} tab={x} k={k} shown={x.t === curT} />)}
            {fileTabs.map(x => <FileView key={x.t} tab={x} ws={k} shown={x.t === curT} />)}{/* #206 */}
          </div>
          <Bar k={k} />
        </main>
        {(files || (!rail && nm.strip)) && <Files k={k} strip={nm.strip} />}{/* #223: folded, the default layout's sidebar is only its peek */}{/* #204: the right sidebar; the main column shrinks and the terminal fits itself, as with the left one */}
      </div>
      <RestartFlow />
    </div>
  )
}

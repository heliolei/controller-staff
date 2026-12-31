// #223: the workspace rail, the left sidebar of the rail layout (lib/rail.ts says what is listed). A row is the workspace's
// state dot, its name and how many items wait for you; the one on screen is highlighted. A click switches this window to
// it and lands on its controller's terminal (store/route railGo); Ctrl / middle click opens it in a new window; resting
// the pointer on a row shows what waits there, oldest first. Compact (a narrow window, lib/rail narrowMode): 176 px,
// each name cut in the middle (midName); the full name in the hover card. inPanel (#223, the default layout): the same
// list as the right sidebar's Workspaces page, without the header; its hover card opens to the left.
import { useRef, useState } from 'react'
import { ChevronRight, Flag, SquareTerminal } from 'lucide-react'
import { useStore } from '@/store'
import { cn } from '@/lib/cn'
import { cardTitle, sortedLines } from '@/lib/names'
import { summarize } from '@/lib/summary'
import { waitingCount } from '@/lib/waiting'
import { OTHER_WS, midName, railRows, railWaiting, type RailRow } from '@/lib/rail'
import { mdi } from '@/lib/md'
import { lineState } from '../LineState'
import { WsLead } from '../home/WorkspaceRow'
import Logo from '../Logo'
import { SideIcon } from './Tabs'

let othersOpen0 = false   // the "Others" fold, kept while the rail is redrawn for another workspace

function Dot({ k }: { k: string }) {
  const w = useStore(s => s.data!.workspaces[k]), seen = useStore(s => s.seen), seen0 = useStore(s => s.seen0)
  if (k === OTHER_WS) return <SquareTerminal className="size-3.5 flex-none text-dim" strokeWidth={2} />
  const rs = sortedLines(w).map(([l]) => [l, lineState(l, w, seen, seen0)] as const)
  const sum = summarize(rs.map(([l, s]) => ({ s, rulings: waitingCount(w, l.role) })))
  return <WsLead lead={sum.top >= 0 ? rs[sum.top][1] : null} sum={sum} />
}

const Count = ({ n }: { n: number }) => n > 0
  ? <span data-n={n} className="inline-flex flex-none items-center gap-0.5 text-meta font-semibold text-acc"><Flag className="size-3" strokeWidth={2.25} />{n}</span> : null

function Card({ k, top, left }: { k: string; top: number; left: number }) {
  const W = useStore(s => s.data!.workspaces), w = W[k], xs = railWaiting(w), MAX = 8
  return (
    <div id="rail-card" data-ws={k} style={{ top, left }}
      className="pointer-events-none fixed z-30 w-96 max-w-[60vw] rounded-md border border-line bg-panel py-2 shadow-card [&_code]:font-mono [&_code]:text-meta">
      <div className="flex items-baseline gap-2 px-3 pb-1.5">
        <span className="truncate text-body font-semibold">{cardTitle(k, W)}</span>
        <span className="ml-auto flex-none text-meta text-dim">{xs.length ? 'waiting for you · ' + xs.length + ' · ' : ''}{w.lines.length ? w.lines.length + ' session' + (w.lines.length > 1 ? 's' : '') : 'no session running'}</span>
      </div>
      {xs.length === 0 ? <div className="px-3 text-meta text-dim">Nothing is waiting for you</div>
        : xs.slice(0, MAX).map((x, i) => (
          <div key={i} data-wait={x.role} className="border-t border-line px-3 py-1">
            <div className="text-meta text-dim">{x.date || 'no date'} · {x.role}{i === 0 && x.days != null && <b className="ml-1.5 text-acc">oldest</b>}</div>
            <div className="line-clamp-2 text-body" dangerouslySetInnerHTML={{ __html: mdi(x.q) }} />
          </div>))}
      {xs.length > MAX && <div className="border-t border-line px-3 pt-1 text-meta text-dim">and {xs.length - MAX} more</div>}
    </div>
  )
}

export default function Rail({ k, compact, inPanel }: { k: string; compact: boolean; inPanel?: boolean }) {
  const W = useStore(s => s.data!.workspaces), lockWs = useStore(s => s.lockWs)
  const { railGo, toggleSide } = useStore.getState()
  const r = railRows(W)
  const [others, setOthers] = useState(othersOpen0 || r.closed.some(x => x.k === k))
  const [card, setCard] = useState<{ k: string; top: number; left: number } | null>(null), timer = useRef(0)
  const enter = (x: string, e: React.MouseEvent) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCard({ k: x, top: Math.max(8, Math.min(b.top - 8, innerHeight - 320)), left: inPanel ? Math.max(8, b.left - 6 - 384) : b.right + 6 }), 250)
  }
  const leave = () => { clearTimeout(timer.current); setCard(null) }
  const row = (x: RailRow, faint?: boolean) => (
    <div key={x.k} data-ws={x.k} title={compact ? undefined : x.k}
      onClick={e => { leave(); railGo(x.k, e.ctrlKey || e.metaKey) }}
      onMouseDown={e => { if (e.button === 1) e.preventDefault() }}
      onAuxClick={e => { if (e.button === 1) { e.preventDefault(); leave(); railGo(x.k, true) } }}
      onMouseEnter={e => enter(x.k, e)} onMouseLeave={leave}
      className={cn('wr mx-2 flex cursor-pointer items-center gap-2 rounded-sm py-1.5 text-body hover:bg-hover', compact ? 'mx-1 gap-1.5 px-1.5' : 'px-2.5',
        x.k === k && 'on bg-sel font-semibold shadow-[inset_3px_0_0_var(--acc)]', faint && x.k !== k && 'text-mute')}>
      <Dot k={x.k} />
      <span data-name className="min-w-0 flex-1 truncate">{compact ? midName(x.k === OTHER_WS ? 'Other' : cardTitle(x.k, W)) : x.k === OTHER_WS ? 'Other sessions' : cardTitle(x.k, W)}{faint && !compact && <span className="ml-1.5 text-meta text-dim">no session</span>}</span>
      {x.k === OTHER_WS ? <span className="flex-none text-meta text-dim">{W[x.k].lines.length}</span> : <Count n={x.n} />}
    </div>
  )
  return (
    <aside id={inPanel ? 'wslist' : 'rail'} data-compact={compact ? '1' : undefined}
      className={cn('flex flex-col', inPanel ? 'pt-1' : cn('flex-none overflow-auto border-r border-line bg-panel', compact ? 'w-44' : 'w-60'))}>
      {!inPanel && <>
      <div className={cn('sbhd flex items-center pt-2.5 pb-1.5', compact ? 'px-1.5' : 'px-2.5')}>
        <span className="sbt" title="Hide the workspaces (Ctrl+B)" onClick={toggleSide}><SideIcon /></span>
        {lockWs
          ? <span className={cn('back off flex flex-1 items-center justify-center gap-2 text-body font-semibold text-dim', !compact && 'pr-7')} title={'This window is locked to ' + k + ': unlock it next to the workspace name to leave'}><Logo className="size-4.5" />{!compact && 'Controller-Staff Board'}</span>
          : <a href="#" className={cn('back flex flex-1 items-center justify-center gap-2 text-body font-semibold text-fg hover:text-acc', !compact && 'pr-7')} title="Back to the board"><Logo className="size-4.5" />{!compact && 'Controller-Staff Board'}</a>}
      </div>
      </>}
      {!compact && <div className="flex items-baseline gap-2 px-4 pt-2 pb-1.5 text-meta tracking-wider text-dim uppercase"><span className="flex-none">Workspaces</span><span className="ml-auto min-w-0 truncate tracking-normal normal-case" title={r.open.length + ' with sessions'}>{r.open.length} with sessions</span></div>}
      <div className="flex flex-col gap-px pb-2">
        {r.open.map(x => row(x))}
        {r.other && row(r.other)}
        {r.closed.length > 0 && <>
          <div id="rail-others" role="button" aria-expanded={others} onClick={() => { othersOpen0 = !others; setOthers(!others) }}
            title={(others ? 'Fold' : 'Show') + ' the ' + r.closed.length + ' workspaces with no session running' + (r.closedTotal ? ' · ' + r.closedTotal + ' items wait for you there' : '')}
            className={cn('mx-2 mt-1 flex cursor-pointer items-center gap-1.5 rounded-sm border-t border-line py-1.5 text-meta text-dim hover:bg-hover hover:text-mute', compact ? 'mx-1 px-1.5' : 'px-2.5')}>
            <ChevronRight className={cn('size-3 flex-none', others && 'rotate-90')} strokeWidth={2.5} />
            <span className="min-w-0 flex-1 truncate">{compact ? 'Others · ' + r.closed.length : 'Others · ' + r.closed.length + ' with no session'}</span>
            <Count n={r.closedTotal} />
          </div>
          {others && r.closed.map(x => row(x, true))}
        </>}
      </div>
      {card && <Card {...card} />}
    </aside>
  )
}

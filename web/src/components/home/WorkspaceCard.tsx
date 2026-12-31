// One workspace on the home page: name, tmux, its sessions (no count badges in the title since #111); a waiting session opens directly (#61).
// home-always: a workspace whose controller has never run offers Start controller (off, saying why, while Claude Code is
// missing or not signed in: `noStart`, from the machine's checks).
import { useSyncExternalStore } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useStore } from '@/store'
import { lineState, StateTag, TabIcon, WaitCount } from '../LineState'
import { waitingCount } from '@/lib/waiting'
import { matches } from '@/lib/state'
import { wsHash } from '@/lib/hash'
import { cn } from '@/lib/cn'
import { cardTitle, lineName, sortedLines } from '@/lib/names'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import { Badge } from '../ui/badge'
import { PendingLine } from './PendingCard'
import { asleepLabel, wakeMsg } from '@/lib/asleep'
import { neverStarted } from '@/lib/setup'
import { onWake, wakeKey, wakeLine, wakeState } from '@/lib/wake'
import type { WakeResult } from '@/lib/api'

export default function WorkspaceCard({ k, head, dense, noStart }: { k: string; head?: boolean; dense?: boolean; noStart?: string | null }) {
  const W = useStore(s => s.data!.workspaces), w = W[k]
  const seen = useStore(s => s.seen), seen0 = useStore(s => s.seen0)
  const goLine = useStore(s => s.goLine), filter = useStore(s => s.stateFilter)
  return (
    <Card title={k} onClick={() => { location.hash = wsHash(k) }}   // the name may be cut short in Compact (#56)
      className={cn('card cursor-pointer transition hover:-translate-y-0.5 hover:border-acc', head && 'border-head-accent/55 shadow-[0_0_0_1px_color-mix(in_srgb,var(--head-accent)_15%,transparent),0_10px_36px_color-mix(in_srgb,var(--head-accent)_14%,transparent)]')}>
      <CardHeader className={cn(dense && 'border-t-2 px-3 py-1.5', head && 'bg-head-accent/10 text-center')}>
        <CardTitle className={cn('flex items-center gap-2', head && 'justify-center', dense && 'text-body')}>
          {/* #109: the shell name, not the registration name; its project prefix is a tag on the subtitle line (Compact has none: the tooltip carries the full name).
              #111: no count / active / waiting badges here — the rows below carry each session's state and the page header the totals; the badges only cut the name short.
              #130: two cards with the same shell name both show their registration name, in every density. */}
          <span className="min-w-0 truncate">{cardTitle(k, W)}</span>
        </CardTitle>
        {!dense && <div className="mt-0.5 flex items-center gap-1.5 text-meta text-mute">{w.project && <Badge variant="outline">{w.project}</Badge>}<span className="min-w-0 truncate">{w.other ? 'outside every workspace' : w.tmux ? 'tmux ' + w.tmux : 'no session running'}</span></div>}
      </CardHeader>
      <CardContent className={cn(head && 'grid grid-cols-2 max-sm:grid-cols-1', dense && 'py-1')}>
        <PendingLine k={k} dense={dense} />{/* #188: the line of the New workspace job that created it */}
        {/* #179: a registered workspace with no session running is on the board too, saying so */}
        {neverStarted(w) ? <FirstStart k={k} root={w.root} dense={dense} noStart={noStart ?? null} />
          : w.lines.length === 0 && !w.other && <div className={cn('text-body text-dim', dense ? 'px-3 py-0.5' : 'px-4 py-1.5')} title={w.root}>{(z => z ? z[0].toUpperCase() + z.slice(1) : 'No session running')(asleepLabel(w))} · {w.root}</div>}{/* #209 */}
        {sortedLines(w).map(([l, i]) => {   // #131: controller first, same order as the sidebar
          const s = lineState(l, w, seen, seen0), x = s.wx, go = !!(x && l.target)
          if (!matches(s, filter)) return null   // #144
          return (
            <div key={i} data-i={i} onClick={go ? e => { e.stopPropagation(); goLine(k, l, e.ctrlKey || e.metaKey) } : undefined}
              className={cn('ln flex items-center gap-2 truncate text-body', dense ? 'px-3 py-0.5' : 'border-b border-fg/4 px-4 py-1.5 last:border-b-0', l.status !== 'busy' && 'text-fg/75', go && 'cursor-pointer hover:bg-hover')}>
              <TabIcon s={s} dot />
              <span className="min-w-0 flex-1 truncate" title={l.name}>{lineName(l, k, w)}</span>{/* #130: 'controller' when it only repeats the card name */}
              {waitingCount(w, l.role) > 0 && s.ball !== 'decide' && <WaitCount n={waitingCount(w, l.role)} />}{/* #156 */}
              <StateTag s={s} quiet />
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

// home-always: the first start of a controller that has never run: the skill's start-controller, through the same wake
// request as the sidebar's asleep rows (#210), which answers the same way (started, Claude Code's trust question, …)
function FirstStart({ k, root, dense, noStart }: { k: string; root: string; dense?: boolean; noStart: string | null }) {
  const woke = useSyncExternalStore(onWake, wakeState), wk = woke[wakeKey(k, 'controller')]
  const busy = wk === 'waking', msg = wk && wk !== 'waking' ? wakeMsg(wk as WakeResult) : null
  return (
    <div id="first-start" className={cn('text-body', dense ? 'px-3 py-0.5' : 'px-4 py-1.5')} title={root} onClick={e => e.stopPropagation()}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-fg/85">Controller not started yet</span>
        <button id="first-start-go" disabled={!!noStart || busy || !!msg?.ok} onClick={() => wakeLine(k, 'controller')}
          title={noStart || 'Start this workspace’s controller: a tmux session with Claude Code in this folder, then /boot'}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border border-line bg-transparent px-2 py-0.5 text-meta text-mute hover:border-acc hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-mute">
          {busy && <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.5} />}{busy ? 'Starting…' : 'Start controller'}</button>
      </div>
      {/* #238: the folder on a line of its own, keeping its end (its own name) and losing its start when it does not fit */}
      <div id="first-start-root" className="truncate text-left text-meta text-mute [direction:rtl]"><bdi>{root}</bdi></div>
      {noStart && <div id="first-start-why" className="mt-0.5 text-meta text-bad">{noStart}</div>}
      {msg && <div data-wake-msg="controller" className={cn('mt-0.5 text-meta break-words', msg.ok ? 'text-ok' : 'text-bad')} title={(wk as WakeResult).lines?.join('\n') || undefined}>{msg.text}</div>}
    </div>
  )
}

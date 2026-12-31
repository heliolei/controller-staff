// #196: one workspace as one line, for the home page's Summary view. Left: the icon of its most urgent session and the
// name. Right: what waits on the user, one icon + count per kind (a dialog, rulings, reviews, talks, unread replies);
// a workspace with nothing waiting says how many sessions run and how many there are, faintly ("1 running · 4"). Clicking a count opens
// the first session of that kind (as a waiting row does on a card, #61); clicking anywhere else opens the workspace.
import type { ComponentType } from 'react'
import { ClipboardCheck, Hand, LoaderCircle, MessageCircle, MessageSquareDot, Scale } from 'lucide-react'
import { useStore } from '@/store'
import { TabIcon, type RowState } from '../LineState'
import { NEEDS, needTip, type Need, type WsSummary } from '@/lib/summary'
import { wsHash } from '@/lib/hash'
import { cn } from '@/lib/cn'
import { cardTitle, lineName } from '@/lib/names'
import type { Line } from '@/lib/types'
import { asleepLabel } from '@/lib/asleep'

const ICON: Record<Need, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  ask: Hand, decide: Scale, review: ClipboardCheck, talk: MessageCircle, reply: MessageSquareDot,
}
const isNeed = (n: Need, s: RowState) =>
  n === 'ask' ? s.act === 'ask' : n === 'reply' ? s.act === 'reply' && s.ball !== 'decide' && s.ball !== 'review' && s.ball !== 'talk' : s.act !== 'ask' && s.ball === n

// the icon that leads a workspace's line: its most urgent session's, else a spinner while one runs, else a quiet dot
// (hollow: no session). Also the state dot of a row in the workspace rail (#223).
export function WsLead({ lead, sum }: { lead: RowState | null; sum: WsSummary }) {
  return lead ? <TabIcon s={lead} dot /> : sum.busy > 0 ? <LoaderCircle className="size-3.5 flex-none animate-spin text-mute" strokeWidth={2.5} />
    : <span className="inline-flex size-3.5 flex-none items-center justify-center"><span className={cn('inline-block size-2 rounded-full', sum.total ? 'bg-idle' : 'border border-idle')} /></span>
}

export default function WorkspaceRow({ k, rows, sum }: { k: string; rows: [Line, RowState][]; sum: WsSummary }) {
  const W = useStore(s => s.data!.workspaces), w = W[k]
  const goLine = useStore(s => s.goLine)
  const quiet = sum.needs === 0
  // the tooltip lists the sessions that wait, with their tags, so the line can be read without opening the workspace
  const tip = [cardTitle(k, W) === k ? k : cardTitle(k, W) + ' (' + k + ')', w.tmux ? 'tmux ' + w.tmux : w.other ? 'outside every workspace' : 'no session running' + (w.asleep?.length ? ' · ' + w.asleep.length + ' line' + (w.asleep.length > 1 ? 's' : '') + ' asleep' : ''),
    ...rows.filter(([, s]) => NEEDS.some(n => isNeed(n, s))).map(([l, s]) => '· ' + lineName(l, k, w) + ' — ' + (s.act === 'ask' ? 'dialog open' : s.tag || 'new reply'))].join('\n')
  const lead = sum.top >= 0 ? rows[sum.top][1] : null
  const zz = asleepLabel(w)   // #209: no session running ⇒ how long it has slept, not "no sessions"
  return (
    <div title={tip} onClick={() => { location.hash = wsHash(k) }}
      className={cn('wsrow flex min-w-0 cursor-pointer items-center gap-2 rounded-sm border bg-panel px-2.5 py-1 text-body transition hover:border-acc',
        quiet ? 'border-line/60 text-fg/70' : 'border-line shadow-card')}>
      <WsLead lead={lead} sum={sum} />
      <span className={cn('min-w-0 flex-1 truncate', !quiet && 'font-semibold')}>{cardTitle(k, W)}</span>
      {quiet
        ? <span className="flex-none text-meta text-dim">{sum.busy > 0 ? sum.busy + ' running · ' + sum.total : zz ?? (sum.total || 'no') + ' session' + (sum.total === 1 ? '' : 's')}</span>
        : <span className="flex flex-none items-center gap-2">
            {NEEDS.filter(n => sum.need[n] > 0).map(n => {
              const I = ICON[n], first = rows.find(([l, s]) => isNeed(n, s) && l.target)
              return (
                <span key={n} title={needTip(n, sum.need[n]) + (first ? '\nClick: open ' + lineName(first[0], k, w) : '')}
                  onClick={first ? e => { e.stopPropagation(); goLine(k, first[0], e.ctrlKey || e.metaKey) } : undefined}
                  className={cn('inline-flex items-center gap-0.5 text-meta font-semibold', n === 'ask' ? 'text-ask' : 'text-acc', first && 'hover:underline')}>
                  <I className="size-3" strokeWidth={2.25} />{sum.need[n]}
                </span>
              )
            })}
          </span>}
    </div>
  )
}

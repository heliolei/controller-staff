// A session's state in the lists (#144): the activity as an icon (Claude Code's own state), the ball as a tag
// (beacons + latest report). Replaces the single status dot (busy green / dialog red / unread accent / else grey).
import { Ban, Check, ChevronDown, ClipboardCheck, Hand, ListFilter, LoaderCircle, MessageCircle, MessageSquareDot, Pause, Scale } from 'lucide-react'
import { useStore } from '@/store'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { waitOf, type WaitInfo } from '@/store/seen'
import { ACT_LABEL, FILTERS, MINE, matches, stateOf, type Act, type LineState } from '@/lib/state'
import { hm, dur } from '@/lib/time'
import type { Line, Workspace } from '@/lib/types'
import { cn } from '@/lib/cn'

export type RowState = LineState & { wx: WaitInfo | null }
export function lineState(l: Line, w: Workspace | undefined, seen: Record<string, number>, seen0: number): RowState {
  const wx = waitOf(l, seen, seen0)
  return { ...stateOf(l, w, wx), wx }
}

const ACT_TIP: Record<Act, string> = {
  ask: 'A dialog is open: it waits for you to pick an answer or allow a tool',
  reply: 'Replied to you, not looked at on the board since',
  busy: 'Running',
  starting: 'Starting: Claude Code has not reported a state for it yet (still starting, or held on a first-run or trust screen). Not free for work yet',
  dispatched: 'A work order is assigned to it and it has not answered yet: not free, not started either',
  fresh: 'Fresh: no reply yet in this session (just /clear-ed or new), ready for new work',
  idle: 'Idle, with context: carry on talking, or /clear before new work',
  detached: 'No terminal (background process)',
}
export function actTip(s: LineState & { wx?: WaitInfo | null }) {
  const x = s.wx
  if (s.act === 'ask' && x) return ACT_TIP.ask + ' (' + x.what + ')' + (x.ts ? ' since ' + hm(x.ts) : '')
  if (s.act === 'reply' && x) return 'Replied to you at ' + hm(x.ts!) + ', not looked at on the board since' + (x.full ? ':\n\n' + x.full : '')
  return ACT_TIP[s.act]
}

export function StateIcon({ s, className }: { s: LineState & { wx?: WaitInfo | null }; className?: string }) {
  const box = cn('inline-flex size-3.5 flex-none items-center justify-center', className), tip = actTip(s)
  if (s.act === 'ask') return <span className={box} title={tip}><Hand className="size-3.5 text-ask" strokeWidth={2.25} /></span>
  if (s.act === 'reply') return <span className={box} title={tip}><MessageSquareDot className="size-3.5 text-acc" strokeWidth={2.25} /></span>
  if (s.act === 'busy') return <span className={box} title={tip}><LoaderCircle className="size-3.5 animate-spin text-mute" strokeWidth={2.5} /></span>
  return <span className={box} title={tip}><span className={cn('inline-block size-2 rounded-full',
    s.act === 'fresh' ? 'bg-ok' : s.act === 'dispatched' ? 'border border-ok' : s.act === 'idle' ? 'bg-idle' : s.act === 'starting' ? 'border border-dashed border-idle' : 'border border-idle')} /></span>
}

// the tab strip (#144, agreed with the user): one icon per tab, the most urgent of activity and ball; the sidebar keeps
// the words. Nothing for idle-with-context, the controller's move, another line, a job or standby: the strip lights up
// only what needs the user
export function TabIcon({ s, dot }: { s: RowState; dot?: boolean }) {
  if (s.act === 'ask' || s.act === 'reply' || s.act === 'busy') return <StateIcon s={s} />
  const tip = s.tag + (s.why ? ':\n' + s.why : ''), c = 'size-3.5 flex-none', i = { strokeWidth: 2.25 }   // dot: the lists' fallback, so rows line up
  if (s.ball === 'decide') return <span title={tip}><Scale className={cn(c, 'text-acc')} {...i} /></span>
  if (s.ball === 'review') return <span title={tip}><ClipboardCheck className={cn(c, 'text-acc')} {...i} /></span>
  if (s.ball === 'talk') return <span title={tip}><MessageCircle className={cn(c, 'text-acc')} {...i} /></span>
  if (s.ball === 'paused') return <span title={tip}><Pause className={cn(c, 'text-dim')} {...i} /></span>
  if (s.ball === 'retired') return <span title={tip}><Ban className={cn(c, 'text-dim')} {...i} /></span>
  if (s.act === 'fresh' || s.act === 'dispatched' || dot) return <StateIcon s={s} />
  return null
}

// #156: how many items of this session wait for the user, on its row
export const WaitCount = ({ n }: { n: number }) =>
  <span className="flex-none rounded-full border border-acc/40 px-1.5 text-meta text-acc" title={n + ' item' + (n > 1 ? 's' : '') + ' of this session wait' + (n > 1 ? '' : 's') + ' for you'}>{n}</span>

// the tag on the right of a row: a dialog first, then the ball, then (when asked for) the activity in words
export function StateTag({ s, quiet, className }: { s: LineState & { wx?: WaitInfo | null }; quiet?: boolean; className?: string }) {
  const c = cn('text-meta whitespace-nowrap', className)
  if (s.act === 'ask') return <span className={cn(c, 'text-ask')} title={actTip(s)}>{ACT_LABEL.ask}</span>
  if (s.tag) return <span className={cn(c, MINE.includes(s.ball) ? 'font-semibold text-acc' : s.ball === 'paused' || s.ball === 'retired' || s.ball === 'parked' ? 'text-dim' : 'text-mute')}
    title={s.tag + (s.why ? ':\n' + s.why : '')}>{s.tag}</span>
  if (s.act === 'reply' && s.wx?.ts) return <span className={cn(c, 'text-acc')} title={actTip(s)}>{ACT_LABEL.reply + ' ' + dur(s.wx.ts)}</span>
  return quiet ? null : <span className={cn(c, 'text-mute')} title={actTip(s)}>{ACT_LABEL[s.act]}</span>
}

// the filter menu over a list of rows, with a count per entry; the choice is one pref shared by Home and the sidebar
export function StateFilter({ rows, className }: { rows: LineState[]; className?: string }) {
  const f = useStore(s => s.stateFilter), set = useStore(s => s.setStateFilter)
  const cur = FILTERS.find(x => x.id === f) ?? FILTERS[0], n = (id: typeof f) => rows.filter(r => matches(r, id)).length
  return (
    <DropdownMenu>
      <DropdownMenuTrigger title="Show only the sessions in one state"
        className={cn('flex cursor-pointer items-center gap-1.5 rounded-sm border px-2 py-px text-meta outline-none select-none hover:text-fg',
          f === 'all' ? 'border-line bg-panel text-mute' : 'border-acc bg-acc/10 text-acc', className)}>
        <ListFilter className="size-3" />{cur.name}{f !== 'all' && <span className="opacity-80">· {n(f)}</span>}<ChevronDown className="size-2.5 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {FILTERS.map(x => (
          <DropdownMenuItem key={x.id} onSelect={() => set(x.id)} className={cn(x.sub && 'pl-6 text-mute', x.id === 'running' && 'mt-1 border-t border-line')}>
            <Check className={cn('size-3 text-acc', x.id !== f && 'invisible')} />{x.name}
            <span className="ml-auto pl-4 text-meta text-dim">{n(x.id)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// #156: what waits for the user, always in the sidebar, below the session list. With a session on screen: only that session's items,
// the rest of the workspace (the controller's included) folded into one "Other sessions · N" line that a click opens (#165);
// with none: the whole workspace. An item is how long it
// has waited and the question on one line, the advice (if it has one) on a second, each cut with an ellipsis; a click
// opens the full text.
import { useState } from 'react'
import { useStore } from '@/store'
import { mdi } from '@/lib/md'
import { cn } from '@/lib/cn'
import { lineName } from '@/lib/names'
import { waitedFor, waitingFor, type Waiting as Item } from '@/lib/waiting'

const sub = 'px-4 pt-1.5 pb-0.5 text-meta text-dim'

export default function Waiting({ k }: { k: string }) {
  const w = useStore(s => s.data!.workspaces[k]), curT = useStore(s => s.curT)
  const l = curT ? w.lines.find(x => x.target === curT) : null
  const [open, setOpen] = useState<string | null>(null)
  const [oo, setOo] = useState<string | null>(null), othersOpen = !!curT && oo === curT   // #165: opened for this session only; another session starts folded
  const { mine, others } = waitingFor(w, l ? l.role : null), n = mine.length + others.length
  const who = (role: string) => { const x = w.lines.find(y => y.role === role); return x ? lineName(x, k, w) : role }
  const row = (x: Item, i: number, grp: string) => {
    const id = grp + i + x.full, on = open === id
    return (
      <div key={id} data-wait={x.role} title={on ? undefined : x.full} onClick={() => setOpen(on ? null : id)}
        className="flex cursor-pointer items-baseline gap-2 px-4 py-0.5 text-body hover:bg-hover">
        <span className="w-8 flex-none text-meta whitespace-nowrap text-dim" title={x.date ? 'Asked ' + x.date : undefined}>{waitedFor(x) || '·'}</span>
        <span className="min-w-0 flex-1">
          <span className={cn('block', on ? 'break-words' : 'truncate')} dangerouslySetInnerHTML={{ __html: mdi(x.q) }} />
          {x.advice && <span className={cn('block text-mute', on ? 'break-words' : 'truncate')}><span className="text-meta text-dim">Suggested · </span><span dangerouslySetInnerHTML={{ __html: mdi(x.advice) }} /></span>}
        </span>
      </div>
    )
  }
  // the rest of the workspace, a small name before each session's items
  const rest = (xs: Item[]) => xs.map((x, i) => <div key={i}>
    {(i === 0 || xs[i - 1].role !== x.role) && (l || new Set(xs.map(y => y.role)).size > 1) && <div className={cn(sub, 'pt-1')}>{who(x.role)}</div>}
    {row(x, i, 'o')}
  </div>)
  return (
    <div id="waiting" className="mt-3 min-h-16 flex-1 basis-0 overflow-auto border-t border-line pb-2 [&_code]:font-mono [&_code]:text-meta">
      <div className="px-4 pt-3 pb-1 text-meta tracking-wider text-dim uppercase">Waiting for you{n > 0 && <span className="font-semibold text-acc"> · {n}</span>}</div>
      {n === 0 ? <div className="px-4 py-0.5 text-body text-dim">Nothing is waiting for you</div> : l ? <>
        <div className={sub}>This session · {mine.length}</div>
        {mine.length ? mine.map((x, i) => row(x, i, 'm')) : <div className="px-4 py-0.5 text-body text-dim">Nothing from this session</div>}
        {others.length > 0 && <>
          <div id="waiting-others" role="button" aria-expanded={othersOpen} onClick={() => setOo(othersOpen ? null : curT)}
            title={othersOpen ? 'Fold the other sessions\' items' : 'Show the other sessions\' items'}
            className={cn(sub, 'mt-1.5 flex cursor-pointer items-center gap-1 border-t border-line pt-1.5 hover:bg-hover hover:text-fg')}>
            <span className={cn('inline-block w-3 text-center transition-transform', othersOpen && 'rotate-90')}>▸</span>
            Other sessions · <span className="font-semibold text-acc">{others.length}</span>
          </div>
          {othersOpen && rest(others)}
        </>}
      </> : rest(others)}
    </div>
  )
}

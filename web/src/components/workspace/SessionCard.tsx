// The sidebar's session card (#60, redone in #92), from board.json's line.card (no model calls). It answers four
// questions: whose move is it (a dialog, a running turn, or what the latest report says), what is the session on (the
// newest of the issue it opened, its work order or handoff, and the user's last real prompt), what did it report last,
// and what came after the user last looked. Files written only at dispatch or /save are one footer line with ages.
import { useEffect, useRef } from 'react'
import { ChevronRight } from 'lucide-react'
import { useStore } from '@/store'
import { sinceOf, waitOf } from '@/store/seen'
import { ago, hm } from '@/lib/time'
import { mdi } from '@/lib/md'
import { cn } from '@/lib/cn'
import { lineName } from '@/lib/names'
import type { Line } from '@/lib/types'

const H = ({ __html, className, title, onClick }: { __html: string; className?: string; title?: string; onClick?: () => void }) => <div className={className} title={title} onClick={onClick} dangerouslySetInnerHTML={{ __html }} />
const head = 'mt-3 mb-1.5 flex items-baseline gap-1.5 border-t border-dashed border-line pt-2.5 text-meta font-bold tracking-wider text-acc uppercase'
const age = 'font-normal tracking-normal normal-case text-dim'
const w0 = 'mr-1.5 text-meta text-dim'

function About({ l }: { l: Line }) {
  const seen = useStore(s => s.seen), seen0 = useStore(s => s.seen0), snap = useStore(s => s.snap)
  const wx = waitOf(l, seen, seen0), since = sinceOf({ seen, seen0, snap }, l)
  const cd = l.card || {}, g = cd.goal, r = cd.recent || {}, st = cd.story, du = cd.duty, ctl = l.role === 'controller', reps = r.rep || []
  const busy = l.status === 'busy', run = reps.length && reps[reps.length - 1].open ? reps[reps.length - 1] : null
  const rs = busy && run ? reps.slice(0, -1) : reps, lr = rs[rs.length - 1]
  const b = cd.ball || {}; let bk: string, bl: string, bw = '', bts: number | null | undefined = null
  if (l.status === 'waiting') { bk = 'ask'; bl = 'Needs your input'; bw = l.ask?.what || ''; bts = l.ask?.ts }
  else if (busy) { bk = 'work'; bl = 'Working'; if (run) { bw = run.text; bts = run.ts } }
  else if (!lr) { bk = 'quiet'; bl = 'Nothing reported yet' }
  else { bts = lr.ts; bw = b.why || ''
    if (b.k === 'you') { bk = 'you'; bl = 'Your move' }
    else if (b.k === 'controller') { bk = 'other'; bl = 'Controller’s move' }
    else if (b.k === 'line') { bk = 'other'; bl = 'Waiting on ' + (b.name || 'another line') }
    else if (b.k === 'job') { bk = 'work'; bl = 'Job running' }
    else if (b.k === 'parked' || Date.now() / 1000 - lr.ts > 48 * 3600) { bk = 'quiet'; bl = 'Parked'; if (!bw) bw = 'Idle since ' + hm(lr.ts) }
    else { bk = 'quiet'; bl = 'Reported, nothing asked' } }
  const ballC: Record<string, string> = { ask: 'border-ask text-ask', you: 'border-acc text-acc', work: 'border-ok text-ok', other: 'border-busy text-busy', quiet: 'border-dim text-mute' }
  // On: the newest topic source wins; a delivered work order still names the task of a task-named line
  const is = r.issue, done = g && /deliver|done|closed|完成|交付|收尾/i.test(g.state || ''), task = !ctl && !/standby$/i.test(l.name)
  const tops: { t: string; src: string; ts: number; tip: string }[] = []
  if (is) tops.push({ t: '#' + is.num + ' · ' + is.title, src: 'issue it opened', ts: is.ts, tip: (is.repo ? is.repo + ' ' : '') + '#' + is.num + ' · ' + is.title })
  if (g && (ctl || !done || task)) tops.push({ t: ctl ? (g.purpose || g.title) : g.title, src: ctl ? 'handoff' : done ? 'work order, delivered' : 'work order', ts: g.mtime, tip: g.file + '\n' + g.title + (g.state ? '\nState: ' + g.state : '') })
  let top = tops.sort((x, y) => y.ts - x.ts)[0]
  if (!top && du) top = { t: du.text, src: 'standing duty', ts: du.mtime, tip: du.file + '\n' + du.text }
  if (!top && g) top = { t: g.title, src: 'work order, delivered', ts: g.mtime, tip: g.file + '\n' + g.title }
  const stale = !!top && Math.max(r.ts || 0, lr ? lr.ts : 0) - top.ts > 24 * 3600, ak = r.asked, lead = !!(stale && ak && top && ak.ts > top.ts)
  const tH = top && <H key="t" className={cn('line-clamp-2 break-words', lead ? 'text-mute' : 'font-semibold')} title={top.tip} __html={mdi(top.t)} />
  const aH = ak && <H key="a" className={cn('mt-1 line-clamp-3 break-words', lead ? 'mb-1 font-semibold text-fg' : 'text-mute')} title={ak.full || ak.text}
    __html={'<span class="' + w0 + ' font-normal">you asked ' + hm(ak.ts) + '</span>' + mdi(ak.text)} />
  const nw = rs.filter(x => x.ts > since && x !== lr).reverse(), who = (x: { src?: string }) => x.src === 'report' ? ' · staff report' : x.src === 'xsession' ? ' · to a line' : ''
  const ft: React.ReactNode[] = []
  if (g) ft.push(<span key="g" title={g.file + '\n' + g.title + (g.state ? '\nState: ' + g.state : '')}>{(ctl ? 'Handoff' : 'Work order') + ' · ' + ago(g.mtime)}</span>)
  if (du) ft.push(<span key="d" title={du.file + '\n' + du.text}>Standing duty</span>)
  if (st) ft.push(<span key="s" title={st.file + '\n' + st.title + (st.next && st.next.length ? '\n\nNext:\n· ' + st.next.join('\n· ') : '')}>Storyline {st.chapter} · {ago(st.mtime)}</span>)
  return <>
    <div className={cn('mb-2 rounded-md border-l-3 bg-fg/8 px-2.5 pt-1.5 pb-2', ballC[bk].split(' ')[0])} title={bw}>
      <div className={cn('flex items-baseline gap-1.5 text-meta font-bold tracking-wide uppercase', ballC[bk].split(' ')[1])}>
        {bl}{wx && wx.k === 'reply' && <span className="font-normal tracking-normal normal-case text-acc">· unread</span>}
        {bts ? <span className={cn('ml-auto', age)}>{hm(bts)}</span> : null}
      </div>
      {bw && <H className={cn('mt-0.5 line-clamp-3 break-words', bk === 'quiet' && 'text-mute')} __html={mdi(bw)} />}
    </div>
    <div className={head}>On{top && <span className={cn(age, stale && 'text-warn')} title={top.tip}>· {top.src} · {ago(top.ts)}{stale ? ', older than its work' : ''}</span>}</div>
    {lead ? [aH, tH] : [tH, aH]}
    {!top && !ak && <div className="text-dim">No issue, work order or prompt to tell</div>}
    <div className={head}>Latest report{lr && <>
      <span className={age}>· {hm(lr.ts)}{lr.ts > since && <> · <b className="font-semibold text-acc">new</b></>}</span>
      <span className="ml-auto cursor-pointer font-normal tracking-normal normal-case text-mute hover:text-fg" title="Open this session in Chat" onClick={() => useStore.getState().setMode('chat')}>Chat ›</span></>}
    </div>
    {lr ? <H className="line-clamp-4 break-words" title={lr.full} __html={mdi(lr.para || lr.text)} /> : <div className="text-dim">Nothing reported yet</div>}
    {nw.length > 0 && <>
      <div className={head}>Since you looked <span className={age}>· {hm(since)} · {nw.length + (lr && lr.ts > since ? 1 : 0)}{rs.length && rs[0].ts > since ? '+' : ''} reports</span></div>
      {nw.slice(0, 3).map((x, i) => <H key={i} className="mb-1.5 line-clamp-2 break-words" title={x.full} __html={'<span class="' + w0 + '">' + hm(x.ts) + who(x) + '</span>' + mdi(x.text)} />)}
      {nw.length > 3 && <div className="text-dim">+{nw.length - 3} earlier, in Chat</div>}
    </>}
    {ft.length > 0 && <div className="mt-3.5 border-t border-dashed border-line pt-2 text-meta text-dim">{ft.map((x, i) => <span key={i}>{i > 0 && <i className="mx-1.5 not-italic">·</i>}{x}</span>)}</div>}
  </>
}

// #156: About sits folded at the bottom of the sidebar; one click opens it, and the choice is kept (prefs.aboutOpen).
// No session on screen: nothing to tell, so nothing is drawn.
export default function SessionCard({ k }: { k: string }) {
  const w = useStore(s => s.data!.workspaces[k])
  const curT = useStore(s => s.curT), open = useStore(s => s.aboutOpen)
  const l = curT ? w.lines.find(x => x.target === curT) : null
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (ref.current) ref.current.scrollTop = 0 }, [curT])   // another session: its card from the top
  if (!l) return null
  return (
    <div className={cn('scard flex flex-none flex-col border-t border-line text-body [&_code]:font-mono [&_code]:text-meta', open && 'max-h-1/2')}>
      <div className="flex flex-none cursor-pointer items-center gap-1.5 px-4 py-2 text-meta tracking-wider text-dim uppercase select-none hover:text-fg"
        title={(open ? 'Fold' : 'Show') + ' what this session is on and its latest report\n' + l.name} onClick={useStore.getState().toggleAbout}>
        <ChevronRight className={cn('size-3 flex-none', open && 'rotate-90')} /><span className="min-w-0 truncate">About · {lineName(l, k, w)}</span>{/* #133: same fold as the tab */}
      </div>
      {open && <div ref={ref} className="min-h-0 flex-1 overflow-auto px-4 pb-4.5"><About l={l} /></div>}
    </div>
  )
}

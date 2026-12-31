// Chat outline (#189): the user's own prompts by day, from the whole transcript. #205: a page of the right sidebar, for
// the session on screen whether it is shown as Chat or as a terminal (it used to be a column inside the Chat view). The
// index is asked once when the page opens or the session changes (no polling: rows the Chat loads later come from what
// the Chat publishes, store.chatMsgs); ▸ follows the Chat log's scroll events, as Chat only. A click scrolls the Chat to
// that prompt; from a terminal it turns the tab to Chat first (a terminal has no scrollback to jump in).
// #190: under each prompt, its answer's first line; ☆ on a row stars it (kept by the server, per transcript), and the
// header's ★ button lists the starred prompts only.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { OutlineReply } from '@/lib/types'
import { getJ, postJ } from '@/lib/api'
import { atRow, hover, outline, outlinePick, type Item } from '@/lib/outline'
import { useStore } from '@/store'
import { liveLine } from '@/store/tabs'
import { cn } from '@/lib/cn'
import { chatLog } from './Chat'

const NONE: never[] = []

export default function Outline({ k }: { k: string }) {
  const tab = useStore(s => s.tabs.find(x => x.t === s.curT) || null)
  const line = useStore(s => { const tb = s.tabs.find(x => x.t === s.curT); return tb ? liveLine(s, k, tb).l : null })
  const sid = line?.sid || '', pid = line?.pid ?? ''
  const chat = useStore(s => tab ? s.chatMsgs[tab.id] : undefined)
  const msgs = chat?.msgs || NONE, ckey = chat?.key || ''   // ckey: the transcript the chat shows (it follows /clear at once; sid, from board.json, up to a minute later)
  const asChat = tab?.mode === 'chat'
  const [index, setIndex] = useState<OutlineReply['items']>([]), [err, setErr] = useState('')
  const [key, setKey] = useState(''), [stars, setStars] = useState<Set<string>>(new Set())
  const keyNow = useRef(''); keyNow.current = key
  const starred = useStore(s => s.olStarred)
  const [cur, setCur] = useState(-1)   // the page row (msgs index) the reader is at
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => {   // once per opening, and when the session or its transcript changes
    setIndex([]); setKey(''); setStars(new Set()); setErr('')
    if (!sid) return
    let live = true
    getJ<OutlineReply>('/api/outline?sid=' + sid + '&pid=' + pid).then(j => { if (live) { setIndex(j?.items || []); setKey(j?.key || ''); setStars(new Set(j?.stars || [])) } },
      e => { if (live) setErr(String(e)) })
    return () => { live = false }
  }, [sid, pid, ckey])

  const toggle = (it: Item) => {   // shown at once; the server's answer is the truth, a failure puts the old set back
    if (!key || !it.ts || (ckey && ckey !== key)) return   // the chat moved to another transcript: wait for its outline
    const k = key, before = stars, next = new Set(stars); it.star ? next.delete(it.ts) : next.add(it.ts); setStars(next)
    postJ<{ stars: string[] }>('/api/star', { key: k, ts: it.ts, on: !it.star })
      .then(j => { if (keyNow.current === k) setStars(new Set(j.stars || [])) }, () => { if (keyNow.current === k) setStars(before) })
  }
  const pick = (it: Item) => {
    if (!tab) return
    const p = outlinePick(tab, it), S = useStore.getState()
    if (p.toChat) S.setMode('chat')
    S.setOlJump(p.jump)
  }

  const days = useMemo(() => outline(msgs, index, stars, starred), [msgs, index, stars, starred])
  const n = days.reduce((a, d) => a + d.items.length, 0)

  useEffect(() => {   // ▸ (Chat only): on scroll, at most once a frame; the prompts' tops are read then, so an opened tool group is counted
    const g = asChat && tab ? chatLog(tab.id) : null; if (!g) { setCur(-1); return }
    let queued = false
    const at = () => {
      queued = false
      const els = g.querySelectorAll<HTMLElement>('.msg.user[data-i]'), tops = Array.from(els, e => e.offsetTop)
      const k = atRow(tops, g.scrollTop + g.clientHeight / 3)
      setCur(k < 0 ? -1 : +els[k].dataset.i!)
    }
    const on = () => { if (!queued) { queued = true; requestAnimationFrame(at) } }
    on(); g.addEventListener('scroll', on, { passive: true })
    return () => g.removeEventListener('scroll', on)
  }, [asChat, tab?.id, msgs])

  useEffect(() => {   // keep ▸ in sight inside the column
    const b = body.current, x = b?.querySelector<HTMLElement>('.oi.at'); if (!b || !x) return
    if (x.offsetTop < b.scrollTop || x.offsetTop + x.offsetHeight > b.scrollTop + b.clientHeight) b.scrollTop = x.offsetTop - b.clientHeight / 3
  }, [cur, days])

  if (!tab || !sid) return (
    <div className="outline"><div className="none" data-empty="outline">{!tab
      ? 'Open a session to see its outline: the prompts you typed, by day.'
      : 'No transcript for this session yet, so no outline.'}</div></div>)
  return (
    <div className="outline">
      <div className="oh">{n} {starred ? 'starred' : 'prompt' + (n === 1 ? '' : 's')}{!asChat && ' · click one to read it in Chat'}
        <button className={cn('ols', starred && 'on')} title={starred ? 'Show all prompts' : 'Show starred prompts only'}
          onClick={() => useStore.getState().toggleOlStarred()}>★ {stars.size}</button></div>
      <div ref={body} className="ob relative">
        {err ? <div className="none">{err}</div>
          : !n ? <div className="none">{starred ? 'No starred prompts. Hover a prompt and click ☆ to star it.' : 'No prompts yet'}</div>
          : days.map(d => <div key={d.key}>
              <div className="day">{d.label}</div>
              {d.items.map(it => <div key={it.ts + '|' + (it.i ?? '')} className={cn('oi', it.i !== null && it.i === cur && 'at', it.star && 'starred')} title={hover(it)} onClick={() => pick(it)}>
                <span className="m">{it.i !== null && it.i === cur ? '▸' : ''}</span><span className="t">{it.hm}</span>
                <span className="s">{it.snip}</span>
                <button className="st" title={it.star ? 'Unstar' : 'Star this prompt'} onClick={e => { e.stopPropagation(); toggle(it) }}>{it.star ? '★' : '☆'}</button>
                {it.reply && <span className="r">↳ {it.reply}</span>}</div>)}
            </div>)}
      </div>
    </div>
  )
}

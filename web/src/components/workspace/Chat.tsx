// Chat view of a session: the transcript as messages (markdown + KaTeX), tool runs folded like the terminal's
// "Called gitlab-com 3 times" (#5), a jump-to-latest button (#35), the usage bar (#13)
// and the send box. Polled every second while shown (#27): the server answers {same:true} while nothing changed, and
// every 10th poll asks in full so the usage bar's "… ago" keeps moving. A refresh never runs while the user holds a
// selection in the log (#8); React only touches messages that changed, so open tool groups stay open. Thinking blocks
// fold into the tool groups as "thought for N s" and a pulsing "working · N s" row ends the log mid-turn (#123).
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { panelOpen, panelPage } from '@/store/prefs'
import type { Tab } from '@/store/tabs'
import type { ChatMsg, ChatReply, Usage } from '@/lib/types'
import { esc, md } from '@/lib/md'
import { dayKey, dayLabel, hhmm } from '@/lib/time'
import { List } from 'lucide-react'
import { getJ, termPaths } from '@/lib/api'
import { pathWords } from '@/lib/fileview'
import { openPrinted } from '@/lib/pathlink'
import { fileDrag } from '@/lib/shell'
import { cn } from '@/lib/cn'
import { draftReader, isDraft } from '@/lib/drafts'
import SendBar, { type Img } from './SendBar'

// ---- the chat on screen, for the context menu and Ctrl+Shift+L (attach selection as context, #8)
interface Pane { el: HTMLElement | null; log: HTMLElement | null; attach: (q: string) => void }
const panes = new Map<string, Pane>()
export function selIn(log: HTMLElement) { const s = getSelection(); return s && !s.isCollapsed && s.rangeCount && log.contains(s.getRangeAt(0).commonAncestorContainer) ? s : null }
export const chatLog = (id: string) => panes.get(id)?.log || null   // #205: the right sidebar's outline follows this log's scroll
export function curChat(): Pane | null { const s = useStore.getState(), tb = s.tabs.find(x => x.t === s.curT); return tb && tb.mode === 'chat' ? panes.get(tb.id) || null : null }
export function attachSel(): boolean {
  const pane = curChat(); if (!pane || !pane.log) return false; const s = selIn(pane.log); if (!s) return false
  const q = s.toString().replace(/\r/g, '').replace(/[ \t]+$/gm, '').replace(/^\n+|\s+$/g, ''); if (!q) return false
  pane.attach(q); s.removeAllRanges(); return true
}

// ---- session names as links (#143): after a render, the names of this workspace's other sessions in the messages'
// text (code spans included; fenced code, links and math left alone) are wrapped in <span class=sess>; a click goes to
// that session's tab or opens one. A message whose HTML React has not replaced since is not walked again.
const sessDone = new WeakMap<Element, { k: string; first: Node | null }>()
const reEsc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function linkNames(log: HTMLElement, names: string[], k: string) {
  const re = names.length ? new RegExp('(?<![\\w./~@-])(' + names.map(reEsc).join('|') + ')(?![\\w/@-]|\\.\\w)', 'g') : null
  log.querySelectorAll('.msg').forEach(m => {
    const d = sessDone.get(m); if (d && d.k === k && d.first === m.firstChild) return
    m.querySelectorAll('span.sess').forEach(x => x.replaceWith(x.textContent || ''))   // names changed: start over
    m.normalize()
    if (re) {
      const w = document.createTreeWalker(m, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement?.closest('pre, a, .katex, .ts') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT })
      const hits: Text[] = []; for (let n = w.nextNode(); n; n = w.nextNode()) { re.lastIndex = 0; if (re.test(n.nodeValue || '')) hits.push(n as Text) }
      hits.forEach(n => { const v = n.nodeValue || '', f = document.createDocumentFragment(); let at = 0
        v.replace(re, (x, _g, i: number) => { f.append(v.slice(at, i), Object.assign(document.createElement('span'), { className: 'sess', textContent: x, title: 'Go to session ' + x })); at = i + x.length; return x })
        f.append(v.slice(at)); n.replaceWith(f) })
    }
    sessDone.set(m, { k, first: m.firstChild })
  })
}

// ---- file paths as links (#222): after a render, the path-like words of the messages (code spans and fenced code
// included; links and math left alone) go to the board, which keeps the existing files (relative ones against the
// session's directory, as in its terminal, #71); those are wrapped in <span class=fpath>. A click opens the file: under
// the workspace root in a file tab, else in its default app. Answers are kept 60 s per word; a message is walked again
// only when React replaced its HTML.
const pathDone = new WeakMap<Element, Node | null>(), pathSeen = new Map<string, { t: number; ok: boolean }>()
let pathBusy = false, pathAgain: [HTMLElement, string] | null = null   // a render while the board was being asked: once more after
async function linkPaths(log: HTMLElement, target: string): Promise<void> {
  if (pathBusy) { pathAgain = [log, target]; return }
  const todo: { m: Element; n: Text; ws: { w: string; i: number }[] }[] = []
  log.querySelectorAll('.msg').forEach(m => {
    if (pathDone.has(m) && pathDone.get(m) === m.firstChild) return
    const tw = document.createTreeWalker(m, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement?.closest('a, .katex, .ts, .fpath, .sess') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT })
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { const ws = pathWords(n.nodeValue || ''); if (ws.length) todo.push({ m, n: n as Text, ws }) }
    if (!todo.length || todo[todo.length - 1].m !== m) pathDone.set(m, m.firstChild)
  })
  if (!todo.length) return
  const now = Date.now(), key = (w: string) => target + '\n' + w
  const need = [...new Set(todo.flatMap(x => x.ws.map(o => o.w)))].filter(w => (pathSeen.get(key(w))?.t ?? 0) <= now - 60000).slice(0, 256)
  pathBusy = true
  try {
    for (let k = 0; k < need.length; k += 64) {
      const part = need.slice(k, k + 64), f: Record<string, unknown> = await termPaths(target, part)
      part.forEach(w => pathSeen.set(key(w), { t: now, ok: !!f[w] }))
    }
    if (pathSeen.size > 4000) pathSeen.clear()
  } finally { pathBusy = false }
  const ms = new Set<Element>()
  todo.forEach(({ m, n, ws }) => { ms.add(m); if (!n.isConnected) return
    const hits = ws.filter(o => pathSeen.get(key(o.w))?.ok); if (!hits.length) return
    const v = n.nodeValue || '', f = document.createDocumentFragment(); let at = 0
    hits.forEach(o => { f.append(v.slice(at, o.i), Object.assign(document.createElement('span'), { className: 'fpath', textContent: o.w, title: 'Open ' + o.w })); at = o.i + o.w.length })
    f.append(v.slice(at)); n.replaceWith(f) })
  ms.forEach(m => { const d = sessDone.get(m); if (d) d.first = m.firstChild; pathDone.set(m, m.firstChild) })
  const again = pathAgain; pathAgain = null; if (again && again[0].isConnected) return linkPaths(...again)
}

// Usage bar (#13): the terminal status line's segments and colours (~/.claude/statusline-command.sh)
const U: Record<string, string> = { model: 'var(--u-ok)', uc: 'var(--u-ok)', ctx: 'var(--u-warn)', '5h': 'var(--u-warn)', '7d': 'var(--u-warn)' }
export function usageHtml(u: Usage): string {
  const seg: string[] = [], c = (v: string, t: string) => '<span style="color:' + U[v] + '">' + t + '</span>'
  const pct = (v: number) => { const p = Math.round(v); return p >= 80 ? '<span class=w>' + p + '%</span>' : p + '%' }
  const ago = (s: number) => s < 90 ? Math.round(s) + 's' : s < 5400 ? Math.round(s / 60) + 'm' : Math.round(s / 3600) + 'h'
  if (u.model) seg.push(c('model', esc(u.model + (u.effort ? ' ' + u.effort : ''))))
  if (u.uc !== undefined) seg.push(u.uc ? c('uc', 'UC on') : '<span>UC off</span>')
  if (u.ctx_pct != null) seg.push(c('ctx', 'ctx ' + pct(u.ctx_pct) + (u.ctx_tok != null ? ' ' + Math.round(u.ctx_tok) + ' tok' : '')))
  else if (u.ctx_tok != null) seg.push('<span title="No status-line snapshot for this session yet; tokens from the transcript">' + c('ctx', 'ctx ~' + Math.round(u.ctx_tok) + ' tok') + '</span>')
  if (u.five != null) { const rem = u.five_reset ? u.five_reset - Date.now() / 1000 : 0
    seg.push(c('5h', '5h ' + pct(u.five) + (rem > 0 ? ' ↻ ' + Math.floor(rem / 3600) + 'h' + Math.floor(rem % 3600 / 60) + 'm' : ''))) }
  if (u.seven != null) { const d = u.seven_reset ? new Date(u.seven_reset * 1000) : null, p2 = (n: number) => String(n).padStart(2, '0')
    seg.push(c('7d', '7d ' + pct(u.seven) + (d ? ' ↻ ' + p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) : ''))) }
  const age = u.age != null ? u.age : u.rl_age
  if (seg.length && age != null && age >= 60) seg.push('<span title="Time since Claude Code last refreshed this status line">' + ago(age) + ' ago</span>')
  return seg.join('<span class=sep> · </span>')
}

const dur = (s: number) => s < 60 ? s + ' s' : Math.floor(s / 60) + ' m ' + (s % 60) + ' s'
const thought = (m: ChatMsg) => 'thought for ' + (m.secs == null ? '?' : dur(m.secs))

// mid-turn row (#123): the server says since when; the count ticks here every second and is re-based on every poll
function Working({ since }: { since: string }) {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t) }, [])
  const t0 = Date.parse(since), s = isNaN(t0) ? 0 : Math.max(0, Math.round((Date.now() - t0) / 1000))
  return <div className="working" title="The session is working on its turn: thinking or running tools"><span className="dots"><i /><i /><i /></span>working · {dur(s)}</div>
}

export function toolSummary(run: ChatMsg[]): string {
  const n: Record<string, number> = {}, order: string[] = [], add = (k: string) => { if (!(k in n)) { n[k] = 0; order.push(k) } n[k]++ }
  run.filter(m => m.role === 'tool').forEach(m => { const name = m.text.split(/\s/)[0], mcp = name.match(/^mcp__(.+?)__/); add(mcp ? 'mcp:' + mcp[1] : name) })
  const times = (c: number) => c === 1 ? 'once' : c + ' times', pl = (c: number, w: string) => c + ' ' + w + (c === 1 ? '' : 's')
  const parts = order.map(k => { const c = n[k]
    if (k.startsWith('mcp:')) return 'called ' + k.slice(4) + ' ' + times(c)
    switch (k) {
      case 'Bash': return 'ran ' + pl(c, 'shell command')
      case 'Read': return 'read ' + pl(c, 'file')
      case 'Edit': case 'Write': case 'NotebookEdit': return 'edited ' + pl(c, 'file')
      case 'Grep': case 'Glob': return 'searched ' + times(c)
      case 'ToolSearch': return ''   // schema loading; the terminal does not count it either
      case 'Agent': case 'Task': return 'ran ' + pl(c, 'agent')
      case 'WebFetch': case 'WebSearch': return 'searched the web ' + times(c)
      default: return 'used ' + k + ' ' + times(c)
    } })
  const th = run.filter(m => m.role === 'thinking'), ts = th.reduce((a, m) => a + (m.secs || 0), 0)
  if (th.length && !order.length) return 'Thought for ' + dur(ts)   // thinking alone (#123)
  const s = [...new Set(parts.filter(Boolean))].join(', ') || 'loaded tools'
  return s[0].toUpperCase() + s.slice(1) + (th.length ? ' · thought ' + dur(ts) : '')
}

const Msg = memo(function Msg({ m, i }: { m: ChatMsg; i: number }) {
  const txt = m.role === 'user' || m.role === 'assistant'
  const html = (txt ? md(m.text) : esc(m.role === 'thinking' ? thought(m) : m.text)) + (m.ts && txt ? '<span class=ts>' + hhmm(m.ts) + '</span>' : '')
  return <div className={cn('msg', m.role)} data-i={m.own ? i : undefined} dangerouslySetInnerHTML={{ __html: html }} />   // data-i: an outline target (#189)
})

// a prompt the outline jumped to: scrolled a little below the log's top and ringed once (no timer: the Web Animations API)
function land(log: HTMLElement, i: number) {
  const x = log.querySelector<HTMLElement>('.msg.user[data-i="' + i + '"]'); if (!x) return
  log.scrollTo({ top: Math.max(0, x.offsetTop - 12) })
  x.animate([{ boxShadow: '0 0 0 2px var(--acc)' }, { boxShadow: '0 0 0 2px transparent' }], { duration: 1400, easing: 'ease-out' })
}

type Group = { k: string; run: { m: ChatMsg; i: number }[] } | { m: ChatMsg; i: number }
function groups(msgs: ChatMsg[]): Group[] {
  const out: Group[] = []; let run: { m: ChatMsg; i: number }[] = []
  const flush = () => { if (!run.length) return; out.push({ k: (run[0].m.ts || '') + '|' + run[0].m.text.slice(0, 60), run }); run = [] }
  msgs.forEach((m, i) => { if (m.role === 'tool' || m.role === 'result' || m.role === 'thinking') run.push({ m, i }); else { flush(); out.push({ m, i }) } })
  flush(); return out
}

export default function Chat({ tab, shown }: { tab: Tab; shown: boolean }) {
  const line = useStore(s => s.curWs ? s.data?.workspaces[s.curWs]?.lines.find(l => l.target === tab.t) : undefined)
  const chatWide = useStore(s => s.chatWide), olOn = useStore(s => panelOpen(s) && panelPage(s) === 'outline')
  const olJump = useStore(s => s.olJump && s.olJump.id === tab.id ? s.olJump : null)   // #205: a prompt the right sidebar's outline asked for
  const sessK = useStore(s => [...s.sessNames()].filter(([, t]) => t !== tab.t).map(([n]) => n).sort((a, b) => b.length - a.length).join('\n'))   // #143
  const [r, setR] = useState<ChatReply | null>(null), [err, setErr] = useState(''), [usage, setUsage] = useState('')
  const [jump, setJump] = useState<{ hidden: boolean; fresh: boolean }>({ hidden: true, fresh: false })
  const [ctx, setCtx] = useState<string[]>([]), [imgs, setImgs] = useState<Img[]>([]), [dropping, setDropping] = useState(false)
  const dragDepth = useRef(0), dropRef = useRef<((dt: DataTransfer) => void) | null>(null)
  const fileDragOk = (e: React.DragEvent) => fileDrag(e.dataTransfer)
  const el = useRef<HTMLDivElement>(null), log = useRef<HTMLDivElement>(null), ta = useRef<HTMLTextAreaElement>(null)
  const st = useRef({ n: 0, sig: '' as string | null, last: '' as string | null, busy: false, cnt: 0, scrolled: false, open: new Set<string>(), sp: null as { sid: string; pid: number } | null, msgs: [] as ChatMsg[], hist: [] as string[],
    since: null as string | null, back: 0, shift: '' as '' | 'earlier' | 'jump', pending: null as string | null })   // #189: rows from `since` on; what the next answer is for
  const atEnd = () => { const g = log.current!; return g.scrollHeight - g.scrollTop - g.clientHeight < 80 }
  const onJump = useCallback(() => setJump(j => { const end = atEnd(); return { hidden: end, fresh: end ? false : j.fresh } }), [])

  useEffect(() => { panes.set(tab.id, { el: el.current, log: log.current, attach: q => { setCtx(c => [...c, q]); ta.current?.focus() } }); return () => { panes.delete(tab.id) } }, [tab.id])
  useEffect(() => draftReader(tab.id, () => isDraft(ta.current?.value)), [tab.id])   // #154: a tab with an unsent draft is not taken over

  const load = useCallback(async () => {
    const p = st.current, l = line
    if (!l || !l.sid) { p.last = null; setR(null); setErr('No transcript for this session'); return }
    if (p.busy) return; p.busy = true
    try {
      p.n++; const sg = (p.since || p.n % 10) && p.sig ? '&sig=' + encodeURIComponent(p.sig) : ''   // reading back (#189): no full answer every 10th poll
      const sn = p.since ? '&since=' + encodeURIComponent(p.since) + (p.back ? '&back=' + p.back : '') : ''
      const j = await getJ<ChatReply>('/api/chat?sid=' + l.sid + '&pid=' + l.pid + sg + sn + '&_=' + Date.now())
      if (!j || j.same) return
      if (p.since && j.since) { p.since = j.since; p.back = 0 }   // later polls start where this answer did
      p.sp = { sid: l.sid, pid: l.pid }; p.msgs = j.messages
      setUsage(usageHtml(j.usage || {}))
      p.hist = j.history || j.messages.filter(m => m.role === 'user').map(m => m.text.trim()).filter((t, i, a) => t && t !== a[i - 1])   // server before #26: transcript prompts
      const key = JSON.stringify([j.messages, j.found, j.working]); if (key === p.last) { p.sig = j.sig || null; return }
      if (log.current && selIn(log.current) && !p.shift) return
      p.last = key; p.sig = j.sig || null
      const bottom = !log.current || atEnd(), first = !p.scrolled, more = j.messages.length > p.cnt, shift = p.shift, pending = p.pending
      const keep = log.current ? log.current.scrollHeight - log.current.scrollTop : 0
      p.shift = ''; p.pending = null
      setErr(''); setR(j); p.cnt = j.messages.length
      requestAnimationFrame(() => { const g = log.current; if (!g) return
        if (shift === 'jump') { const i = j.messages.findIndex(m => m.own && m.ts === pending); if (i >= 0) land(g, i) }
        else if (shift === 'earlier') g.scrollTop = g.scrollHeight - keep   // the row read before stays where it was
        else if (bottom || first) g.scrollTop = g.scrollHeight; else if (more) setJump(x => ({ ...x, fresh: true }))
        p.scrolled = true; onJump() })
    } catch (e) { p.last = p.sig = null; setErr(String(e)) }
    finally { p.busy = false }
  }, [line, onJump])

  useEffect(() => { if (!shown) return; load(); const t = setInterval(load, 1000); return () => clearInterval(t) }, [shown, load])

  useEffect(() => { if (!log.current) return; linkNames(log.current, sessK ? sessK.split('\n') : [], sessK)   // #143: every render
    if (shown && line) void linkPaths(log.current, tab.t) })   // #222
  const toEnd = (smooth: boolean) => { setJump(j => ({ ...j, fresh: false })); log.current?.scrollTo({ top: log.current.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }) }
  const msgs = r?.messages || []
  const one = (m: ChatMsg, i: number) => <Msg key={i} m={m} i={i} />
  // #189: read further back. earlier = 600 more transcript records before the first row; a jump = from that prompt on
  const reload = (since: string, back: number, shift: 'earlier' | 'jump', pending: string | null = null) => {
    Object.assign(st.current, { since, back, shift, pending, sig: null, last: null }); load() }
  const earlier = () => { const t = msgs.find(m => m.ts)?.ts; if (t) reload(t, 600, 'earlier') }
  // #205: the outline lives in the right sidebar now. It reads what this Chat loaded (for ▸ and its jump targets) and
  // asks for a prompt through the store: on the page -> scrolled to; older -> read from it on (#189's jump)
  useEffect(() => { useStore.getState().setChatMsgs(tab.id, { msgs, key: r?.key || '' }) }, [r, tab.id])
  useEffect(() => () => useStore.getState().setChatMsgs(tab.id, null), [tab.id])
  useEffect(() => {
    if (!olJump || !shown || !r) return   // a Chat just opened from the terminal waits for its first answer
    useStore.getState().setOlJump(null)
    const i = olJump.i !== null && msgs[olJump.i]?.own && msgs[olJump.i].ts === olJump.ts ? olJump.i : msgs.findIndex(m => m.own && m.ts === olJump.ts)
    if (i >= 0) requestAnimationFrame(() => { if (log.current) land(log.current, i) }); else reload(olJump.ts, 6, 'jump', olJump.ts)
  }, [olJump, shown, r])
  const body = () => { const out: React.ReactNode[] = []; let day = ''   // a separator wherever the day changes, the first day too
    groups(msgs).forEach(g => { const m0 = 'run' in g ? g.run[0].m : g.m, k = dayKey(m0.ts)
      if (k && k !== day) { day = k; out.push(<div key={'d' + k} className="day">{dayLabel(m0.ts)}</div>) }
      out.push('run' in g
        ? <details key={'g' + g.k} className="tools" open={st.current.open.has(g.k)} onToggle={e => { const o = (e.target as HTMLDetailsElement).open; o ? st.current.open.add(g.k) : st.current.open.delete(g.k) }}>
            <summary>{toolSummary(g.run.map(x => x.m))}</summary>{g.run.map(x => one(x.m, x.i))}</details>
        : one(g.m, g.i)) })
    return out }
  const inner = cn('in mx-auto max-w-[900px] px-6', chatWide && 'max-w-none')

  return (
    <div ref={el} data-t={tab.t} hidden={!shown}
      className={cn('chat absolute inset-0 flex flex-col bg-bg', dropping && 'dropping')}
      onDragEnter={e => { if (fileDragOk(e)) { dragDepth.current++; setDropping(true) } }}
      onDragLeave={e => { if (fileDragOk(e) && --dragDepth.current <= 0) { dragDepth.current = 0; setDropping(false) } }}
      onDragOver={e => { if (fileDragOk(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
      onDrop={e => { if (!fileDragOk(e)) return; e.preventDefault(); dragDepth.current = 0; setDropping(false); dropRef.current?.(e.dataTransfer) }}>
      <div className="logw relative min-h-0 flex-1">
        <div ref={log} className="log absolute inset-0 overflow-auto pt-5.5 pb-4"
          onClick={e => { if (getSelection()?.isCollapsed === false) return
            const x = (e.target as HTMLElement).closest?.('span.sess'); if (x) return void useStore.getState().openNamed(x.textContent || '', e.ctrlKey || e.metaKey)
            const p = (e.target as HTMLElement).closest?.('span.fpath'); if (p) void openPrinted(tab.t, p.textContent || '') }} onScroll={onJump}>
          <div className={inner}>
            {err ? <div className="none py-15 text-center text-dim">{err}</div>
              : !r ? <div className="none py-15 text-center text-dim">Loading…</div>
              : !msgs.length ? <div className="none py-15 text-center text-dim">{r.found ? 'No messages yet' : 'Transcript not found'}</div>
              : <>{r.more && <button className="earlier" title="Show older messages of this session" onClick={earlier}>Load earlier</button>}{body()}</>}
            {shown && r?.working && msgs.length > 0 && <Working since={r.working.since} />}
          </div>
        </div>
        <button className={cn('olbtn', olOn && 'on')} title={olOn ? 'Hide the outline (right sidebar)' : 'Outline: your prompts and their answers, by day (right sidebar)'} onClick={() => useStore.getState().showOutline()}><List size={14} /></button>
        <button className={cn('jump', jump.fresh && 'new')} hidden={jump.hidden} title="Jump to the latest message" onClick={() => { toEnd(true); ta.current?.focus() }}>
          <span className="ar">↓</span><b>{jump.fresh ? 'New messages' : 'Latest'}</b></button>
      </div>
      <SendBar tab={tab} ta={ta} ctx={ctx} setCtx={setCtx} imgs={imgs} setImgs={setImgs} usage={usage} wide={chatWide} dropRef={dropRef}
        hist={() => st.current.hist} onSent={() => { toEnd(false); setTimeout(load, 1200) }} beforeSend={() => toEnd(false)} logEnd={atEnd} logRef={log} onGrow={onJump} />
    </div>
  )
}


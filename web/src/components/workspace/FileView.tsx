// #206: a file tab. One file, read only, from GET /api/file: Markdown rendered with the Chat view's renderer (formulas
// included) or as source; code and plain text in a monospace column with line numbers, long lines scrolling sideways;
// an .html file as the page it is, in a sandboxed frame (Html, below), or as source;
// an image shown as an image (an SVG through <img>, so no script of it runs); anything else (binary, past the size
// limit) only its facts and "Open with default app". A thin strip on top: the path (click to copy) · modified · size ·
// refresh · open. Nothing is reloaded behind the user's back: when the tab is shown again (or the window gets the focus
// back) one metadata request tells whether the file changed, and a line says so; Refresh reads it again. No polling.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, FileQuestion, FileX, LoaderCircle, RefreshCw } from 'lucide-react'
import { useStore } from '@/store'
import { cn } from '@/lib/cn'
import { esc, escA, md } from '@/lib/md'
import { copyText } from '@/lib/shell'
import { fmtSize } from '@/lib/files'
import { anyPane, baseAbsOf, fileTabFor, fileUrl, gutter, previewLink, resolveLink, viewOf, type FileReply, type FileTab } from '@/lib/fileview'
import { termOpen } from './SendBar'

type St = { st: 'ok'; r: FileReply; at: number } | { st: 'gone' } | { st: 'err'; err: string }
const errText = (e: string) => e === 'outside this directory' ? 'Outside this directory: not shown' : e === 'PermissionError' ? 'Permission denied'
  : e === 'unknown session' ? 'The session this file was opened from has ended' : e === 'not a file' ? 'Not a file' : e

async function read(tab: FileTab): Promise<St & { path?: string }> {
  try {
    const r = await fetch(fileUrl(tab.base, tab.rel)), j = await r.json().catch(() => ({}))   // #112: the body is always read
    if (r.ok) return { st: 'ok', r: j, at: Date.now(), path: j.path }
    if (r.status === 404 && j.error === 'gone') return { st: 'gone', path: j.path }
    return { st: 'err', err: j.error || 'HTTP ' + r.status, path: j.path }
  } catch (e) { return { st: 'err', err: 'the board server did not answer (' + (e as Error).message + ')' } }
}
const when = (m: number) => new Date(m * 1000).toLocaleString([], { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function FileView({ tab, ws, shown }: { tab: FileTab; ws: string; shown: boolean }) {
  const w = useStore(s => s.data?.workspaces[ws])
  const [st, setSt] = useState<St | null>(null)   // null: not read yet (a tab restored after a reload reads when first shown)
  const [busy, setBusy] = useState(false), [path, setPath] = useState('')
  const [raw, setRaw] = useState(false), [stale, setStale] = useState<'changed' | 'gone' | null>(null), [copied, setCopied] = useState(false)
  const live = useRef(true), stRef = useRef(st), tabRef = useRef(tab)
  stRef.current = st; tabRef.current = tab
  useEffect(() => () => { live.current = false }, [])
  const load = useCallback(() => {
    setBusy(true)
    read(tabRef.current).then(x => {
      if (!live.current) return
      setBusy(false); setStale(null); setSt(x); if (x.path) setPath(x.path)
      useStore.getState().patchFile(tabRef.current.t, { gone: x.st === 'gone', ...(x.path ? { path: x.path } : {}) })
    })
  }, [])
  // one metadata request: has the file changed (or gone, or come back) since it was read?
  const check = useCallback(async () => {
    const cur = stRef.current; if (!cur || cur.st === 'err') return
    try {
      const r = await fetch(fileUrl(tabRef.current.base, tabRef.current.rel, 'meta')), j = await r.json().catch(() => ({}))
      if (!live.current || stRef.current !== cur) return
      if (r.status === 404 && j.error === 'gone') setStale(cur.st === 'gone' ? null : 'gone')
      else if (r.ok) setStale(cur.st === 'gone' || j.m !== cur.r.m ? 'changed' : null)
    } catch { /* the server is away: the outage bar says so */ }
  }, [])
  useEffect(() => { if (shown) { if (stRef.current == null) load(); else check() } }, [shown, load, check])
  useEffect(() => {
    if (!shown) return
    const again = () => { if (!document.hidden) check() }
    addEventListener('focus', again); document.addEventListener('visibilitychange', again)
    return () => { removeEventListener('focus', again); document.removeEventListener('visibilitychange', again) }
  }, [shown, check])

  const r = st?.st === 'ok' ? st.r : null, view = r ? viewOf(r) : null
  const pane = anyPane(w), shownPath = path || tab.rel
  const open = (p = path) => { if (pane && p) termOpen(pane, p) }
  const copy = () => { copyText(shownPath); setCopied(true); setTimeout(() => live.current && setCopied(false), 1200) }

  // Markdown: relative links and images inside the same base open on the board; outside it, in their default app
  const html = useMemo(() => {
    if (!r || view !== 'md') return ''
    const abs = baseAbsOf(r.path, tab.rel)
    return md(r.text || '', {
      link: (href, text) => {
        const k = resolveLink(href, tab.rel, abs)
        if (!k || k.k === 'url') return null
        return k.k === 'in' ? '<a href="#" data-frel="' + escA(k.rel) + '" title="' + escA(k.rel) + '">' + text + '</a>'
          : '<a href="#" data-fopen="' + escA(k.abs) + '" title="' + escA(k.abs) + ' (opens in its default app)">' + text + '</a>'
      },
      img: (src, alt) => {
        const k = resolveLink(src, tab.rel, abs), a = alt.replace(/"/g, '&quot;')
        if (k?.k === 'in') return '<img src="' + escA(fileUrl(tab.base, k.rel, 'raw') + '&v=' + r.m) + '" alt="' + a + '" title="' + escA(k.rel) + '">'
        if (k?.k === 'url') return '<a href="' + escA(k.url) + '" target=_blank rel=noopener>image: ' + (alt || esc(k.url)) + '</a>'   // no outside request from the board
        if (k?.k === 'out') return '<a href="#" data-fopen="' + escA(k.abs) + '">image: ' + (alt || esc(k.abs)) + '</a>'
        return alt
      },
    })
  }, [r, view, tab.rel, tab.base])
  const onMdClick = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest('a[data-frel],a[data-fopen]') as HTMLAnchorElement | null; if (!a) return
    e.preventDefault()
    if (a.dataset.fopen) open(a.dataset.fopen)
    else openRel(a.dataset.frel!)
  }

  const openRel = (rel: string) => useStore.getState().openFile({ ...fileTabFor(w, tab.base, null, rel), from: tab.from })   // same base; the sidebar keeps its directory

  const btn = 'inline-flex h-6 cursor-pointer items-center gap-1 rounded-sm px-1.5 text-meta text-mute hover:bg-hover hover:text-fg'
  const seg = (on: boolean) => cn('cursor-pointer px-2 py-px text-meta text-mute', on && 'bg-sel font-semibold text-fg')
  return (
    <div className={cn('fview absolute inset-0 flex flex-col bg-bg', !shown && 'hidden')} data-t={tab.t}>
      <div className="flex min-h-8 items-center gap-2.5 border-b border-line bg-panel px-3 text-meta text-mute">
        <span className="min-w-0 flex-1 cursor-pointer truncate hover:text-fg" title={shownPath + '\nClick to copy the path'} onClick={copy}>{copied ? 'Path copied' : shownPath}</span>
        {r && <span title={'Modified ' + new Date(r.m * 1000).toLocaleString()}>{when(r.m)}</span>}
        {r && <span>{fmtSize(r.s)}</span>}
        {(view === 'md' || view === 'html') && <span className="inline-flex overflow-hidden rounded-sm border border-line"><span className={seg(!raw)} onClick={() => setRaw(false)}>Rendered</span><span className={seg(raw)} onClick={() => setRaw(true)}>Source</span></span>}
        <span className={btn} title="Read the file again" onClick={load}>{busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" strokeWidth={1.8} />}</span>
        <span className={cn(btn, (!pane || !path || st?.st === 'gone') && 'pointer-events-none opacity-50')} title={pane ? 'Open in its default app' : 'No pane in this workspace to open it from'} onClick={() => open()}>
          <ExternalLink className="size-3.5" strokeWidth={1.8} />Open with default app</span>
      </div>
      {stale && <div className="fstale flex items-center gap-2 border-b border-line bg-sel px-3 py-1 text-meta text-fg">
        {stale === 'gone' ? 'This file is no longer on disk.' : 'The file has changed on disk.'}<span className="cursor-pointer text-acc hover:underline" onClick={load}>Refresh</span></div>}
      <div className="min-h-0 flex-1 overflow-auto">
        {!st ? <div className="flex items-center gap-1.5 p-4 text-meta text-dim"><LoaderCircle className="size-3.5 animate-spin" />Loading…</div>
          : st.st === 'gone' ? <Note icon={<FileX className="size-8" strokeWidth={1.3} />} title="File no longer exists" sub={shownPath} />
          : st.st === 'err' ? <Note icon={<FileQuestion className="size-8" strokeWidth={1.3} />} title={errText(st.err)} sub={shownPath} />
          : view === 'md' && !raw ? <div className="mx-auto max-w-[920px] px-6 py-4"><div className="msg fvmd" onClick={onMdClick} dangerouslySetInnerHTML={{ __html: html }} /></div>
          : view === 'html' && !raw ? <Html key={st.at} src={r!.preview!} at={st.at} rel={tab.rel} name={tab.name} openRel={openRel} />
          : view === 'md' || view === 'code' || (view === 'html' && r!.kind === 'text') ? <Code text={r!.text || ''} />
          : view === 'image' ? <div className="flex min-h-full items-center justify-center p-4"><img className="fvimg max-w-full" src={fileUrl(tab.base, tab.rel, 'raw') + '&v=' + r!.m} alt={tab.name} /></div>
          : <Note icon={<FileQuestion className="size-8" strokeWidth={1.3} />} title={r!.kind === 'large' ? 'Too large to show here' : 'Not a text file or an image'}
              sub={fmtSize(r!.s) + (r!.kind === 'large' ? ' · shown up to ' + fmtSize(r!.max || 0) : '') + ' · modified ' + when(r!.m)}
              act={pane ? <span className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-line px-3 py-1 text-body text-fg hover:bg-hover" onClick={() => open()}>
                <ExternalLink className="size-3.5" strokeWidth={1.8} />Open with default app</span> : null} />}
      </div>
    </div>
  )
}

// The page's own scripts run, in an opaque origin and under the server's CSP (preview_csp): never add allow-same-origin,
// allow-popups or allow-top-navigation here. key={at}: Refresh loads the page, and the files beside it, again.
function Html({ src, at, rel, name, openRel }: { src: string; at: number; rel: string; name: string; openRel: (rel: string) => void }) {
  const ref = useRef<HTMLIFrameElement>(null), go = useRef(openRel); go.current = openRel
  useEffect(() => {
    const on = (e: MessageEvent) => {
      // only from this frame, and only while a click or key press is fresh and the focus is in the frame (a click on the
      // board, such as the one that opened this file, leaves it outside): a script does not open pages by itself
      const f = ref.current
      if (!f || e.source !== f.contentWindow || !e.data?.csbLink || !navigator.userActivation?.isActive || document.activeElement !== f) return
      const k = previewLink(e.data.csbLink, src, rel, location.origin); if (!k) return
      if ('rel' in k) go.current(k.rel); else window.open(k.url, '_blank', 'noopener')
    }
    addEventListener('message', on); return () => removeEventListener('message', on)
  }, [src, rel])
  return <iframe ref={ref} className="fvhtml block h-full w-full border-0 bg-white" title={name} sandbox="allow-scripts" referrerPolicy="no-referrer" src={src + '?v=' + at} />
}

function Note({ icon, title, sub, act }: { icon: React.ReactNode; title: string; sub: string; act?: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-1.5 p-6 text-center text-dim">
    {icon}<div className="text-title text-fg">{title}</div><div className="max-w-full text-meta break-all">{sub}</div>{act}</div>
}

// line numbers in their own column, kept in view when long lines scroll sideways
function Code({ text }: { text: string }) {
  const g = useMemo(() => gutter(text), [text])
  return <div className="fvcode flex min-h-full w-max min-w-full">
    <pre className="sticky left-0 flex-none border-r border-line bg-panel px-2.5 py-2 text-right text-dim select-none">{g}</pre>
    <pre className="flex-1 px-3 py-2 text-fg">{text}</pre>
  </div>
}

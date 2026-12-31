// #204: the right sidebar. #205: two pages, Files and Outline (the Chat outline, moved here from its own column inside
// the Chat view; see Outline.tsx); the page last chosen is kept. Files follows the tab on screen: a session's own working directory, the workspace
// root in Overview (and for the controller, whose cwd is the root); a header button switches a session to the root
// (staff lines in the head workspace often write under notes/ and plans/, not in their own folder). One level at a time:
// a folder is listed when it is opened, never the whole tree. Hidden entries are not shown. Refreshed by the header
// button, when the tab is shown again and when the window gets the focus back; no polling, no watcher.
// Click selects, double click opens (a folder in the tree; a file in a read-only file tab on the board, #206); right click:
// Open · Open with default app (/api/open, what a double click did before #206) · Copy path · Show in file manager.
// On a file tab the panel keeps showing the directory that file was opened from. The header is a drag strip like the tab row and leaves room for the window buttons (#91).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDownAZ, ChevronRight, Clock, File, Folder, FolderOpen, House, ListTree, LoaderCircle, PanelRightClose, RefreshCw, Users, LayoutList } from 'lucide-react'
import { useStore } from '@/store'
import { liveLine } from '@/store/tabs'
import { cn } from '@/lib/cn'
import { copyText } from '@/lib/shell'
import { postJ } from '@/lib/api'
import { baseFor, baseKey, baseName, clampW, fmtAge, fmtSize, joinAbs, joinRel, listable, lsUrl, opendirBody, sortEntries, type Base, type Listing } from '@/lib/files'
import { termOpen } from './SendBar'
import { anyPane, fileTabFor } from '@/lib/fileview'
import { showMenu } from '../chrome/ContextMenu'
import Outline from './Outline'
import { panelPage, FILES_W, type RightTab } from '@/store/prefs'
import { itemsOf } from '@/lib/waiting'
import { WsHead } from './Sidebar'
import SessionList from './SessionList'
import Waiting from './Waiting'
import SessionCard from './SessionCard'
import Rail from './Rail'

const CHAT_MIN = 420   // #205: px the main column keeps before the right sidebar is laid over it

type Dir = { st: 'loading' } | { st: 'ok'; list: Listing } | { st: 'err'; err: string }
const errText = (e: string) => e === 'gone' ? 'This folder no longer exists' : e === 'outside this directory' ? 'Outside this directory: not shown' : e === 'PermissionError' ? 'Permission denied' : e

async function fetchDir(b: Base, rel: string): Promise<Dir> {
  try {
    const r = await fetch(lsUrl(b, rel)), j = await r.json().catch(() => ({}))   // #112: the body is always read
    return r.ok ? { st: 'ok', list: j } : { st: 'err', err: j.error || 'HTTP ' + r.status }
  } catch (e) { return { st: 'err', err: 'the board server did not answer (' + (e as Error).message + ')' } }
}

// the panel element carries what the right-click menu needs, so ContextMenu reads it without a store field
export function fileItems(el: Element) {
  const row = el.closest('#files .fr[data-rel]') as HTMLElement | null, p = el.closest('#files') as HTMLElement | null
  if (!row || !p || !p.dataset.ws) return []
  const b: Base = { ws: p.dataset.ws, pid: p.dataset.pid ? +p.dataset.pid : null, root: p.dataset.root === '1' }, rel = row.dataset.rel || ''
  const abs = joinAbs(p.dataset.dir || '', rel), file = !row.dataset.d, pane = anyPane(useStore.getState().data?.workspaces[b.ws])
  return [file && { label: 'Open', act: () => { row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) } },   // #206: what a double click does
    file && { label: 'Open with default app', dis: !pane, act: () => { if (pane) termOpen(pane, abs) } }, file && '-' as const,
    { label: 'Copy path', act: () => { copyText(abs) } },
    { label: 'Show in file manager', act: () => { const r = row.getBoundingClientRect()
      postJ('/api/opendir', opendirBody(b, rel)).catch(e => showMenu(r.left + 20, r.bottom, [{ label: 'Could not open: ' + errText(String(e.message || e)), dis: true }])) } }, '-' as const]
}

function Tree({ b, onOpen, tick, onDir }: { b: Base; onOpen: (rel: string) => void; tick: number; onDir: (d: string) => void }) {
  const sort = useStore(s => s.filesSort)
  const [dirs, setDirs] = useState<Record<string, Dir>>({ '': { st: 'loading' } })
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<string | null>(null)
  const live = useRef(true), openRef = useRef(open)
  openRef.current = open
  useEffect(() => () => { live.current = false }, [])
  const load = useCallback((rels: string[]) => {
    for (const rel of rels) fetchDir(b, rel).then(d => {
      if (!live.current) return
      setDirs(x => ({ ...x, [rel]: d }))
      if (rel === '' && d.st === 'ok') onDir(d.list.dir)
    })
  }, [b, onDir])
  // first load, the refresh button, the window getting the focus back: the root and every folder open now
  useEffect(() => { load(['', ...openRef.current]) }, [tick, load])
  useEffect(() => {
    const again = () => { if (!document.hidden) load(['', ...openRef.current]) }
    addEventListener('focus', again); document.addEventListener('visibilitychange', again)
    return () => { removeEventListener('focus', again); document.removeEventListener('visibilitychange', again) }
  }, [load])
  const toggle = (rel: string) => {
    const o = new Set(open)
    if (o.has(rel)) { [...o].forEach(x => { if (x === rel || x.startsWith(rel + '/')) o.delete(x) }) }   // closing folds what is under it too
    else { o.add(rel); setDirs(x => ({ ...x, [rel]: x[rel] && x[rel].st === 'ok' ? x[rel] : { st: 'loading' } })); load([rel]) }
    setOpen(o)
  }

  const level = (rel: string, depth: number): ReactNode => {
    const d = dirs[rel], pad = { paddingLeft: 8 + depth * 14 }
    if (!d || d.st === 'loading') return <div className="flex items-center gap-1.5 py-1 text-meta text-dim" style={pad}><LoaderCircle className="size-3 animate-spin" />Loading…</div>
    if (d.st === 'err') return <div className="py-1 pr-2 text-meta text-warn" style={pad}>{errText(d.err)}</div>
    const es = sortEntries(d.list.entries, sort)
    return <>
      {!es.length && depth === 0 && <div className="py-1 text-meta text-dim" style={pad}>Empty folder{d.list.truncated ? '' : ' (hidden files are not shown)'}</div>}
      {!es.length && depth > 0 && <div className="py-0.5 text-meta text-dim" style={pad}>empty</div>}
      {es.map(e => {
        const r = joinRel(rel, e.n), isOpen = e.d && open.has(r)
        return <div key={r}>
          <div data-rel={r} data-d={e.d ? '1' : ''} onClick={() => setSel(r)}
            onDoubleClick={() => { if (e.d) toggle(r); else onOpen(r) }}
            title={e.n + (e.l ? ' (link)' : '') + '\n' + (e.d ? '' : fmtSize(e.s) + ' · ') + 'modified ' + new Date(e.m * 1000).toLocaleString() + (e.d ? '' : '\nDouble-click to view it here')}
            className={cn('fr group flex cursor-default items-center gap-1.5 rounded-sm py-0.75 pr-2 text-body select-none', sel === r ? 'bg-sel text-fg' : 'text-fg hover:bg-hover')} style={pad}>
            <span className={cn('flex size-4 flex-none items-center justify-center text-dim', e.d && 'cursor-pointer hover:text-fg')}
              onClick={ev => { if (e.d) { ev.stopPropagation(); setSel(r); toggle(r) } }} onDoubleClick={ev => ev.stopPropagation()}>
              {e.d && <ChevronRight className={cn('size-3.5', isOpen && 'rotate-90')} strokeWidth={2.2} />}</span>
            {e.d ? (isOpen ? <FolderOpen className="size-3.5 flex-none text-mute" /> : <Folder className="size-3.5 flex-none text-mute" />) : <File className="size-3.5 flex-none text-dim" />}
            <span className={cn('min-w-0 flex-1 truncate', e.l && 'italic')}>{e.n}</span>
            <span className="flex-none text-meta text-dim">{fmtAge(e.m)}</span>
          </div>
          {isOpen && level(r, depth + 1)}
        </div>
      })}
      {d.list.truncated && <div className="py-1 text-meta text-warn" style={pad}>Only the first {d.list.max} entries are shown</div>}
    </>
  }
  return <div className="py-1">{level('', 0)}</div>
}

// #223: in the rail layout the right sidebar's first page is the workspace's sessions (WsHead + SessionList + Waiting +
// SessionCard, the same components the classic left sidebar shows). strip: a narrow window (lib/rail narrowMode) folds the
// sidebar into a column of page buttons; a button opens that page over the terminal, and it folds back when a session is
// opened, on Escape, or when the keyboard goes back to the page (a click in a terminal frame blurs this window).
function Strip({ k, onPage }: { k: string; onPage: (t: RightTab) => void }) {
  const n = useStore(s => itemsOf(s.data!.workspaces[k]).length), page = useStore(s => s.railTab)
  const b = (t: RightTab, icon: ReactNode, tip: string) =>
    <span data-page={t} title={tip} onClick={() => onPage(t)}
      className={cn('sbt relative size-8', page === t && 'text-acc')}>{icon}{t === 'sessions' && n > 0 && <span className="absolute -top-0.5 -right-0.5 rounded-full bg-acc px-1 text-meta leading-tight text-panel">{n}</span>}</span>
  return (
    <aside id="files" data-strip="1" className="flex w-10 flex-none flex-col items-center gap-1.5 border-l border-line bg-panel pt-2">
      {b('sessions', <Users className="size-4" strokeWidth={1.8} />, 'Sessions and what waits for you')}
      {b('files', <FolderOpen className="size-4" strokeWidth={1.8} />, 'Files')}
      {b('outline', <ListTree className="size-4" strokeWidth={1.8} />, 'Outline')}
    </aside>
  )
}

// #223: in the default layout the first page is the Workspaces list (Rail, inPanel), and a narrow window has no strip:
// the sidebar folds away and the tab row's workspaces button opens it over the terminal (Tabs.tsx).
export default function Files({ k, strip }: { k: string; strip?: boolean }) {
  const peek = useStore(s => s.peek), setPeek = useStore.getState().setPeek, rail = useStore(s => s.layout === 'rail')
  const curT = useStore(s => s.curT), seenT = useRef(curT)
  useEffect(() => { if (seenT.current !== curT) { seenT.current = curT; setPeek(false) } }, [curT])
  useEffect(() => {
    if (!peek) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPeek(false) }, blur = () => setPeek(false)
    addEventListener('keydown', esc); addEventListener('blur', blur)
    return () => { removeEventListener('keydown', esc); removeEventListener('blur', blur) }
  }, [peek])
  if (strip && !peek) return rail ? <Strip k={k} onPage={t => { useStore.getState().setRightTab(t); setPeek(true) }} /> : null
  return <Panel k={k} peek={strip ? () => setPeek(false) : undefined} />
}

function Panel({ k, peek }: { k: string; peek?: () => void }) {
  const w = useStore(s => s.data!.workspaces[k])
  const curT = useStore(s => s.curT)
  const ll = useStore(s => { const tb = s.tabs.find(x => x.t === s.curT); return tb ? liveLine(s, k, tb).l : null })
  const ft = useStore(s => s.fileTabs.find(x => x.t === s.curT))   // #206: a file tab shows the directory it came from
  const width = useStore(s => s.filesW), sort = useStore(s => s.filesSort)
  const tabNow = useStore(s => panelPage(s)), nosb = useStore(s => s.nosb), rail = useStore(s => s.layout === 'rail')
  const { toggleFiles, setFilesW, setFilesSort, setRightTab } = useStore.getState()
  const [rootFor, setRootFor] = useState<Record<string, boolean>>({})   // per tab: the user switched it to the workspace root
  const [tick, setTick] = useState(0), [dir, setDir] = useState(''), [drag, setDrag] = useState(false)
  const tkey = k + '|' + (curT ?? '')
  const b = ft ? ft.from : baseFor(k, w, ll?.pid ?? null, ll?.cwd ?? null, !!rootFor[tkey])
  const bk = baseKey(b)
  const bMemo = useRef(b); if (baseKey(bMemo.current) !== bk) bMemo.current = b
  const canRoot = !ft && !!w.root && !w.other && b.pid != null, atRoot = !ft && b.root && !!ll && ll.cwd !== '.' && !!rootFor[tkey]
  // #206: a double-clicked file opens in a file tab; a file under the workspace root is named from the root (lib/fileview)
  const onOpen = useCallback((rel: string) => {
    const s = useStore.getState(), bb = bMemo.current, ws = s.data?.workspaces[k]
    s.openFile(fileTabFor(ws, bb, bb.pid != null ? ws?.lines.find(l => l.pid === bb.pid)?.cwd ?? null : null, rel))
  }, [k])
  useEffect(() => { setDir('') }, [bk])
  // another tab shown with the same directory (Overview and the controller both show the root): refresh it anyway.
  // A new directory needs nothing here: its tree is new and loads itself.
  const seen = useRef([curT, bk])
  useEffect(() => { const [t0, b0] = seen.current; seen.current = [curT, bk]; if (t0 !== curT && b0 === bk) setTick(t => t + 1) }, [curT, bk])
  const onDir = useCallback((d: string) => setDir(d), [])

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault(); const x0 = e.clientX, w0 = width; setDrag(true)
    const move = (ev: MouseEvent) => setFilesW(clampW(w0 + (x0 - ev.clientX), innerWidth))
    const up = () => { setDrag(false); removeEventListener('mousemove', move); removeEventListener('mouseup', up) }
    addEventListener('mousemove', move); addEventListener('mouseup', up)
  }
  const btn = 'sbt size-6.5'
  // #205: the conversation keeps at least CHAT_MIN px; a window too narrow for both lays the panel over the main column
  // instead of squeezing it (the panel stays open: it is the user's choice, not taken back behind their back)
  const [over, setOver] = useState(!!peek), panelW = clampW(width, innerWidth)
  useEffect(() => {
    const fit = () => setOver(!!peek || innerWidth - (document.getElementById('side')?.offsetWidth || document.getElementById('rail')?.offsetWidth || 0) - clampW(width, innerWidth) < CHAT_MIN)
    fit(); addEventListener('resize', fit); return () => removeEventListener('resize', fit)
  }, [width, nosb, peek])
  // #226: the page tabs are icons only, the name on hover and as the accessible name; the open page has the selected background
  const pages: [RightTab, ReactNode, string][] = [rail ? ['sessions', <Users className="size-3.5" strokeWidth={1.8} />, 'Sessions'] : ['workspaces', <LayoutList className="size-3.5" strokeWidth={1.8} />, 'Workspaces'],
    ['files', <FolderOpen className="size-3.5" strokeWidth={1.8} />, 'Files'], ['outline', <ListTree className="size-3.5" strokeWidth={1.8} />, 'Outline']]
  const pageBtn = ([t, icon, label]: [RightTab, ReactNode, string]) =>
    <span key={t} data-page={t} title={label} aria-label={label} role="tab" aria-selected={tabNow === t}
      className={cn('inline-flex h-5.5 w-8 cursor-pointer items-center justify-center text-mute hover:text-fg', tabNow === t && 'bg-sel text-fg')} onClick={() => setRightTab(t)}>{icon}</span>
  return (
    <aside id="files" data-ws={k} data-pid={b.pid ?? ''} data-root={b.root ? '1' : ''} data-dir={dir} data-over={over ? '1' : undefined}
      className={cn('flex flex-none flex-col border-l border-line bg-panel', over ? 'absolute inset-y-0 right-0 z-20 shadow-card' : 'relative')} style={{ width: panelW }}>
      <div className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize" title="Drag to resize" onMouseDown={startDrag} onDoubleClick={() => setFilesW(FILES_W)} />
      {drag && <div className="fixed inset-0 z-40 cursor-col-resize" />}{/* the terminal iframes would swallow the mouse mid-drag */}
      {/* #226: two rows. The first lines up with the tab row (same height, one bottom border) and holds only the fold
          button, at its right end: just left of the window buttons in the desktop app, about where the tab row's open
          button was, so opening and closing are clicked at one place; the page tabs are the second row,
          so the sidebar's narrowest width no longer has to fit three tabs plus three window buttons. Same in a browser. */}
      <div className="fhd flex h-10.5 flex-none items-center justify-end overflow-hidden border-b border-line pl-2">
        <span className={btn} title={peek ? 'Fold back (Esc)' : 'Hide the right sidebar (Ctrl+Shift+E)'} onClick={peek || toggleFiles}><PanelRightClose className="size-4" strokeWidth={1.6} /></span>
      </div>
      <div className="fpg flex flex-none items-center border-b border-line px-2 py-1.5">
        <span role="tablist" className="inline-flex overflow-hidden rounded-sm border border-line">{pages.map(pageBtn)}</span>
      </div>
      {tabNow === 'workspaces' ? <div className="min-h-0 flex-1 overflow-auto"><Rail k={k} compact={false} inPanel /></div>
      : tabNow === 'sessions' ? <div id="rsess" className="flex min-h-0 flex-1 flex-col overflow-auto">
        <WsHead k={k} /><SessionList k={k} />{w.other ? <div className="flex-1" /> : <Waiting k={k} />}<SessionCard k={k} />
      </div> : tabNow === 'files' ? <>
        <div className="flex min-h-8 items-center gap-1 border-b border-line pr-1 pl-3">
          <span className="min-w-0 flex-1 truncate text-body font-semibold" title={dir || undefined}>{dir ? baseName(dir) : listable(b) ? '…' : 'Files'}</span>
          {canRoot || atRoot ? <span className={cn(btn, atRoot && 'bg-sel text-acc')} title={atRoot ? "Back to this session's directory" : 'Workspace root'}
            onClick={() => setRootFor(x => ({ ...x, [tkey]: !x[tkey] }))}><House className="size-3.75" strokeWidth={1.8} /></span> : null}
          <span className={btn} title={sort === 'name' ? 'Sorted by name: click for newest first' : 'Newest first: click to sort by name'}
            onClick={() => setFilesSort(sort === 'name' ? 'mtime' : 'name')}>{sort === 'name' ? <ArrowDownAZ className="size-3.75" strokeWidth={1.8} /> : <Clock className="size-3.75" strokeWidth={1.8} />}</span>
          <span className={btn} title="Refresh" onClick={() => setTick(t => t + 1)}><RefreshCw className="size-3.5" strokeWidth={1.8} /></span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {listable(b) ? <Tree key={bk} b={bMemo.current} onOpen={onOpen} tick={tick} onDir={onDir} />
            : <div className="p-3 text-meta text-dim">Open a session to see its directory: sessions outside every workspace have no common root.</div>}
        </div>
      </> : <div className="min-h-0 flex-1"><Outline k={k} /></div>}
    </aside>
  )
}

// Hash route -> Home | Workspace; the alert card (#141), window buttons, context menu, dialog and version stay on every page.
// Also the page-wide wiring app.html did at top level: polling, the look timer, keys, drag strips, dropped files.
import { useEffect } from 'react'
import { useStore } from './store'
import { listenWindows } from './store/route'
import { waitCount } from './store/seen'
import { SHELL, fileDrag, inApp, setTitle } from './lib/shell'
import Home from './components/home/Home'
import Workspace from './components/workspace/Workspace'
import { AlertChip, AlertToast } from './components/chrome/Outage'
import { loadLimits } from './components/chrome/Usage'
import WindowButtons from './components/chrome/WindowButtons'
import ContextMenu from './components/chrome/ContextMenu'
import AskDialog from './components/chrome/AskDialog'

// #182: filled in at build time from CHANGELOG.md's newest heading (vite.config.ts), the package version's own source
declare const __CSB_VERSION__: string
export const VERSION = __CSB_VERSION__

function wire() {
  const S = useStore.getState
  S().load(); S().pollHealth()
  // #151: a window nobody can see does not fetch board.json (320 KB, parsed and laid out again every 30 s); the moment
  // it shows again it fetches both. The 5 s health poll goes on while hidden: it carries every line's live status, which
  // keeps "(n) waiting" in the window title right, and the OS switcher and the tray's Windows menu show that title for
  // a hidden window too. The server shares one answer between windows, so that poll starts no process of its own.
  // #200: the usage strip (workspace pages only) asks once a minute while the window is visible; the server answers from
  // its 15 min cache, so more windows never mean more requests to the providers. Home has no strip and asks nothing.
  const limits = () => { if (!document.hidden && S().curWs) loadLimits() }
  const timers = [setInterval(() => { if (!document.hidden) S().load() }, 30000), setInterval(() => S().pollHealth(), 5000), setInterval(() => S().viewTick(), 2000),
    setInterval(limits, 60000)]
  const shown = () => { if (!document.hidden) { S().load(); S().pollHealth(); limits() } }
  const tick = () => S().viewTick(), blur = () => setTimeout(tick, 0), hide = () => S().viewTick(true, true), route = () => S().route()
  addEventListener('focus', tick); addEventListener('blur', blur); document.addEventListener('visibilitychange', tick); addEventListener('pagehide', hide)
  document.addEventListener('visibilitychange', shown)
  addEventListener('hashchange', route)
  listenWindows(S, inApp)
  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && S().curWs) { e.preventDefault(); S().toggleSide() }
    // #204: the Files panel. Ctrl+Shift+E (Explorer, as in VS Code): free in Chrome, Electron, bash and tmux; a terminal relays it (assets/ttyd-menu.js)
    if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'e' && S().curWs) { e.preventDefault(); S().toggleFiles() }
    // Ctrl+W closes the shown tab when the page has the focus (#89); inside a terminal Ctrl+W is bash's, and the terminal
    // relays Ctrl+Shift+W instead (assets/ttyd-menu.js), so one key closes a tab wherever the focus is
    if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'w' && S().curWs) { e.preventDefault(); S().closeCurTab() }
  }
  document.addEventListener('keydown', keys)
  // a file dropped anywhere else must not open in the board's window and leave the board
  const over = (e: DragEvent) => { if (fileDrag(e.dataTransfer) && !e.defaultPrevented) { e.preventDefault(); e.dataTransfer!.dropEffect = 'none' } }
  const drop = (e: DragEvent) => { if (fileDrag(e.dataTransfer)) e.preventDefault() }
  document.addEventListener('dragover', over); document.addEventListener('drop', drop)
  // shell host (#66): the tab row, the sidebar headers (left, and Files #204) and the strip over the home page move the window; a double click
  // maximizes. Decided on the press: the move hands the pointer to the compositor, so no click / dblclick arrives.
  const strip = (e: MouseEvent) => { const t = e.target as Element
    return e.button === 0 && t.closest && t.closest('#drag,#tabs,.sbhd,.fhd') && !t.closest('.tab,button,a,input,select,textarea,summary,.sbt,#theme,#wbtn,#cmenu') }
  const press = (e: MouseEvent) => { if (!strip(e)) return; e.preventDefault(); const bs = window.boardShell!; if (e.detail >= 2) bs.maximize!(); else bs.move!(e) }
  if (SHELL) document.addEventListener('mousedown', press)
  return () => {
    timers.forEach(clearInterval)
    removeEventListener('focus', tick); removeEventListener('blur', blur); document.removeEventListener('visibilitychange', tick); removeEventListener('pagehide', hide)
    document.removeEventListener('visibilitychange', shown)
    removeEventListener('hashchange', route); document.removeEventListener('keydown', keys)
    document.removeEventListener('dragover', over); document.removeEventListener('drop', drop)
    if (SHELL) document.removeEventListener('mousedown', press)
  }
}

export default function App() {
  const theme = useStore(s => s.theme)
  const curWs = useStore(s => s.curWs)
  const has = useStore(s => !!s.data && !!curWs && !!s.data.workspaces[curWs])
  const title = useStore(s => { const tb = s.tabs.find(x => x.t === s.curT) || s.fileTabs.find(x => x.t === s.curT), n = tb ? tb.name : 'Overview'   // #206: a file tab's file name
    return JSON.stringify([s.curWs ? (n === s.curWs ? [s.curWs] : [n, s.curWs]) : [], waitCount(s, s.curWs), waitCount(s, null)]) })

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')   // colours the installed app's button strip (#17)
    if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim()
  }, [theme])
  useEffect(() => { const [p, n, all] = JSON.parse(title); setTitle(p, n, all) }, [title])
  useEffect(wire, [])

  return (
    <>
      {curWs && has ? <Workspace key={curWs} k={curWs} /> : <Home />}
      {!curWs && <div id="ver" className="fixed right-3.5 bottom-3.5 z-10 flex items-center gap-2 text-meta text-dim"><AlertChip />{VERSION}</div>}
      <AlertToast />
      {/* after every drag strip (#drag, #tabs, .sbhd): Electron lays drag / no-drag rects in DOM order, the later one wins (#91) */}
      <WindowButtons />
      <ContextMenu />
      <AskDialog />
    </>
  )
}

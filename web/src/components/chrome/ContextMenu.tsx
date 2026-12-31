// The board's own right-click menu everywhere (#19); Chrome's page menu never shows. Shift+right-click still opens
// Chrome's (Inspect…). Items depend on what was clicked, found by the same ids and classes app.html used; the general
// ones close every menu. Keys go to the menu, not to the terminal or the chat box (Enter there would send).
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { panelOpen } from '@/store/prefs'
import type { Line } from '@/lib/types'
import { copyText, readClip } from '@/lib/shell'
import { attachSel, curChat, selIn } from '../workspace/Chat'
import { act, keepAwakeAct, postJ } from '@/lib/api'
import { CHECKS, report } from '@/lib/check'
import { ask } from './AskDialog'
import { fileItems } from '../workspace/Files'
import { termOpen } from '../workspace/SendBar'
import { anyPane, isFileKey } from '@/lib/fileview'
import { sleepLine, sleepOff, sleepOffLine, sleepWorkspace } from '@/lib/sleep'
import { absDir, cardTitle } from '@/lib/names'
import { keepAwakeState, keptAwake, markKeepAwake } from '@/lib/keepawake'
import type { Asleep } from '@/lib/types'

export interface Item { label: string; kbd?: string; dis?: boolean; act?: (ctrl?: boolean) => void }   // ctrl: chosen with Ctrl held (#153)
type Entry = Item | '-' | null | undefined | false | ''
interface Menu { x: number; y: number; items: (Item | '-')[]; back: () => void }

let setMenu: ((m: Menu | null) => void) | null = null, isOpen = false, lastXY: [number, number] = [0, 0]
export const hideMenu = () => { if (isOpen) setMenu?.(null) }
// items: {label,kbd,dis,act} or '-'; back(): where keyboard focus returns on Escape (default: what had it)
export function showMenu(x: number, y: number, entries: Entry[], back?: () => void) {
  const was = document.activeElement as HTMLElement | null
  back = back || (() => { if (was && was !== document.body && was.focus) was.focus() })
  const items = (entries.filter(Boolean) as (Item | '-')[]).filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'))
  lastXY = [x, y]
  setMenu?.({ x, y, items, back })
}

const S = useStore.getState
export function generalItems(): Entry[] {
  const s = S()
  const rail = s.layout === 'rail', open = panelOpen(s)
  return ['-', s.curWs && { label: (s.nosb ? 'Show ' : 'Hide ') + (rail ? 'workspaces' : 'sidebar'), kbd: 'Ctrl+B', act: s.toggleSide },
    s.curWs && { label: open ? 'Hide right sidebar' : 'Show right sidebar', kbd: 'Ctrl+Shift+E', act: s.toggleFiles },   // #204
    s.curWs && { label: rail ? 'Sessions on the left' : 'Workspaces on the left', act: () => s.setLayout(rail ? 'sessions' : 'rail') },   // #223
    s.curWs && { label: 'Back to all workspaces', dis: !!s.lockWs, act: () => { location.hash = '' } },
    { label: 'Reload board', kbd: 'Ctrl+R', act: () => location.reload() }]
}
// #194: the session's working directory in the file manager. The server looks the directory up by workspace and pid; a
// folder that is gone gets a one-line note where the menu was, no dialog.
function openDir(l: Line, ws: string) {
  const [x, y] = lastXY
  postJ('/api/opendir', { ws, pid: l.pid }).catch(e => showMenu(x, y, [{ label: String(e.message) === 'gone' ? 'Directory no longer exists' : 'Could not open: ' + String(e.message || e), dis: true }]))
}
export function openAs(l: Line, ws: string, m: 'term' | 'chat', fresh?: boolean) { S().openLine(l.target!, ws, l.name, fresh); S().setMode(m) }
// #157: ask the workspace's own line-clear and line-close, each as a dry run, and show what they answer. One after the
// other: the server runs one check at a time.
export async function checkLine(l: Line, ws: string) {
  const rs = []
  for (const c of CHECKS) rs.push({ word: c.word, r: await act(ws, l.pid, c.verb) })
  const { body, pre } = report(rs)
  ask({ title: 'Check · ' + l.name, sub: 'Can this session be cleared or closed right now? Asked of this workspace\'s own scripts.', body, pre: pre || undefined,
    note: 'Nothing was changed: every script ran with --dry-run.', go: 'Close', cancel: false })
}
// B264 step 3: "Don't auto-sleep" on a live or an asleep line of a workspace: makes or removes its keep-awake marker
async function setKeepAwake(ws: string, role: string, on: boolean): Promise<string | null> {
  const r = await keepAwakeAct(ws, role, on)
  if (!r.ran) return r.reason || 'not changed'
  markKeepAwake(ws, role, on); return null
}
function keepAwakeItem(ws: string, l: Pick<Line | Asleep, 'role' | 'keep_awake'>): Item {
  const on = keptAwake(keepAwakeState(), ws, l), [x, y] = lastXY
  return { label: (on ? '✓ ' : '') + "Don't auto-sleep", act: () => { setKeepAwake(ws, l.role, !on).then(e => { if (e) showMenu(x, y, [{ label: 'Not changed: ' + e, dis: true }]) }) } }
}
function sleepItem(ws: string, l: Line): Item {   // #220: greyed with the true reason (not a line the skill knows / pinned release)
  const off = sleepOffLine(S().data?.workspaces[ws], l)
  return { label: 'Sleep' + (off ? ' (' + off + ')' : ''), dis: !!off, act: () => { sleepLine(ws, l.role, l.name) } }
}
function sessionItems(l: Line | undefined, ws: string): Entry[] {
  if (!l) return []
  return [l.target && { label: 'Open in Terminal', act: c => openAs(l, ws, 'term', c) }, l.target && { label: 'Open in Chat', act: c => openAs(l, ws, 'chat', c) },
    !!l.pid && !S().data?.workspaces[ws]?.other && { label: 'Check: clear or close…', act: () => { checkLine(l, ws) } },
    !!l.target && !!l.role && !S().data?.workspaces[ws]?.other && sleepItem(ws, l),   // #211
    !!l.role && !S().data?.workspaces[ws]?.other && keepAwakeItem(ws, l),   // B264
    '-', l.target && { label: 'Copy tmux target', act: () => copyText(l.target!) }, l.cwd && { label: 'Copy directory', act: () => copyText(absDir(S().data?.workspaces[ws]?.root || '', l.cwd)) },
    l.cwd && !!l.pid && { label: 'Open directory', act: () => openDir(l, ws) }]
}
function tabItems(t: string | null): Entry[] {
  const s = S(), tb = s.tabs.find(x => x.t === t), others = [...s.tabs, ...s.fileTabs].filter(x => x.t !== t)
  const all = () => { S().closeAllTabs(); S().showTab(null) }
  const ft = isFileKey(t) ? s.fileTabs.find(x => x.t === t) : null
  if (ft) {   // #206: a file tab
    const pane = s.curWs ? anyPane(s.data?.workspaces[s.curWs]) : null, path = ft.path || ''
    return [{ label: 'Open with default app', dis: !pane || !path || !!ft.gone, act: () => { if (pane && path) termOpen(pane, path) } },
      { label: 'Copy path', dis: !path, act: () => copyText(path) },
      '-', { label: 'Close tab', kbd: 'Ctrl+W', act: () => S().closeTab(t!) }, { label: 'Close other tabs', dis: !others.length, act: () => others.forEach(x => S().closeTab(x.t)) },
      { label: 'Close all tabs', act: all }]
  }
  if (!tb) return [{ label: 'Close all tabs', dis: !s.tabs.length && !s.fileTabs.length, act: all }]
  return [tb.mode === 'term' ? { label: 'Show as Chat', act: () => { S().showTab(t); S().setMode('chat') } } : { label: 'Show as Terminal', act: () => { S().showTab(t); S().setMode('term') } },
    '-', { label: 'Close tab', kbd: 'Ctrl+W', act: () => S().closeTab(t!) }, { label: 'Close other tabs', dis: !others.length, act: () => others.forEach(x => S().closeTab(x.t)) },
    { label: 'Close all tabs', act: all }, '-', { label: 'Copy tmux target', act: () => copyText(t!) }]
}
function itemsAt(el: Element): Entry[] {
  const s = S(), ws = s.curWs, w = ws ? s.data?.workspaces[ws] : null, out: Entry[] = []
  const ed = el.closest('textarea,input:not([type=checkbox]):not([type=radio])') as HTMLInputElement | HTMLTextAreaElement | null
  if (ed) { const has = ed.selectionStart !== ed.selectionEnd
    out.push({ label: 'Cut', kbd: 'Ctrl+X', dis: !has || ed.readOnly, act: () => { ed.focus(); document.execCommand('cut') } },
      { label: 'Copy', kbd: 'Ctrl+C', dis: !has, act: () => { ed.focus(); document.execCommand('copy') } },
      { label: 'Paste', kbd: 'Ctrl+V', dis: ed.readOnly, act: () => readClip().then(t => { ed.focus(); document.execCommand('insertText', false, t) })
        .catch(() => { const b = ed.getBoundingClientRect(); showMenu(b.left, b.top, [{ label: 'Clipboard blocked: use Ctrl+V', dis: true }], () => ed.focus()) }) },
      { label: 'Select all', kbd: 'Ctrl+A', act: () => { ed.focus(); ed.select() } }, '-')
    return out.concat(generalItems())
  }
  const sl = getSelection(), sel = sl && !sl.isCollapsed ? sl.toString() : '', pane = curChat()
  if (sel) { out.push({ label: 'Copy', kbd: 'Ctrl+C', act: () => copyText(sel) })
    if (pane && pane.log && selIn(pane.log)) out.push({ label: 'Attach selection as context', kbd: 'Ctrl+Shift+L', act: attachSel })
    out.push('-') }
  const a = el.closest('a[href]') as HTMLAnchorElement | null
  if (a && !a.closest('.sbhd')) out.push({ label: 'Open link', act: () => { const h = a.getAttribute('href')!; if (h.startsWith('#')) location.hash = h; else window.open(a.href, '_blank', 'noopener') } },
    { label: 'Copy link address', act: () => copyText(a.href) }, '-')
  const tab = el.closest('#tabs .tab') as HTMLElement | null
  if (tab && ws) out.push(...tabItems(tab.dataset.t || null))
  const row = el.closest('[data-sessions] .l[data-i],#dash tr[data-t]') as HTMLElement | null   // #223: the classic sidebar's list or the right sidebar's
  if (row && w && ws) out.push(...sessionItems(row.dataset.i != null ? w.lines[+row.dataset.i] : w.lines.find(l => l.target === row.dataset.t), ws))
  const zr = el.closest('[data-sessions] [data-asleep]') as HTMLElement | null   // B264: an asleep (grey) line
  const za = zr && w ? (w.asleep || []).find(a => a.role === zr.dataset.asleep) : null
  if (za && ws) out.push(keepAwakeItem(ws, za))
  const wr = el.closest('#rail [data-ws],#wslist [data-ws]') as HTMLElement | null   // #223: a workspace in the rail or on the right sidebar's Workspaces page
  if (wr) { const k = wr.dataset.ws!; out.push({ label: 'Open here', dis: k === ws, act: () => S().railGo(k) }, { label: 'Open in a new window', act: () => S().railGo(k, true) }, '-') }
  if (el.closest('.wsh') && w && ws) out.push({ label: 'Workspace overview', act: () => S().showTab(null) },
    { label: s.lockWs ? 'Unlock window' : 'Lock window to this workspace', act: () => S().setLock(s.lockWs ? null : ws) }, { label: 'Copy directory', act: () => copyText(w.root) },
    !w.other && '-', !w.other && { label: 'Sleep workspace…' + (sleepOff(w) ? ' (' + sleepOff(w) + ')' : ''), dis: !!sleepOff(w) || !w.lines.length, act: () => { sleepWorkspace(ws, cardTitle(ws, s.data!.workspaces)) } })   // #211
  out.push(...fileItems(el))   // #204: a row of the Files panel
  const card = el.closest('#cards .card') as HTMLElement | null
  if (card) out.push({ label: 'Open workspace', act: () => card.click() })
  if (pane && !sel && pane.el?.contains(el)) out.push({ label: 'Show as Terminal', act: () => S().setMode('term') })
  return out.concat(generalItems())
}

export default function ContextMenu() {
  const [m, setM] = useState<Menu | null>(null)
  const [act, setAct] = useState(-1)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { setMenu = v => { isOpen = !!v; setAct(-1); setM(v) }; return () => { setMenu = null } }, [])
  useEffect(() => {
    const ctx = (e: MouseEvent) => { if (e.shiftKey) { hideMenu(); return } e.preventDefault(); showMenu(e.clientX, e.clientY, itemsAt(e.target as Element)) }
    const down = (e: MouseEvent) => { if (!(e.target as Element).closest?.('#cmenu')) hideMenu() }
    const key = (e: KeyboardEvent) => {
      if (isOpen && !ref.current?.contains(e.target as Node)) hideMenu()
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l' && attachSel()) e.preventDefault()
    }
    document.addEventListener('contextmenu', ctx); document.addEventListener('mousedown', down); document.addEventListener('keydown', key)
    addEventListener('blur', hideMenu); addEventListener('resize', hideMenu)
    return () => { document.removeEventListener('contextmenu', ctx); document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key)
      removeEventListener('blur', hideMenu); removeEventListener('resize', hideMenu) }
  }, [])
  useLayoutEffect(() => {
    const e = ref.current; if (!e || !m) return
    e.style.left = Math.max(4, Math.min(m.x, innerWidth - e.offsetWidth - 8)) + 'px'; e.style.top = Math.max(4, Math.min(m.y, innerHeight - e.offsetHeight - 8)) + 'px'
    e.focus()
  }, [m])
  if (!m) return null
  const live = m.items.map((it, i) => it !== '-' && !it.dis ? i : -1).filter(i => i >= 0)
  const run = (it: Item, ctrl?: boolean) => { hideMenu(); it.act?.(ctrl) }
  return (
    <div id="cmenu" ref={ref} tabIndex={-1}
      className="fixed z-50 max-w-85 min-w-55 rounded-md border border-line bg-panel p-1 text-body shadow-[0_8px_24px_rgba(0,0,0,.35)] outline-none select-none"
      onMouseDown={e => e.preventDefault()} onContextMenu={e => e.preventDefault()}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); const b = m.back; hideMenu(); b(); return }
        if (!/^(ArrowUp|ArrowDown|Enter)$/.test(e.key)) return
        e.preventDefault(); const k = live.indexOf(act)
        if (e.key === 'Enter') { if (act >= 0) run(m.items[act] as Item, e.ctrlKey || e.metaKey); return }
        setAct(live[e.key === 'ArrowDown' ? (k + 1) % live.length : (k <= 0 ? live.length - 1 : k - 1)] ?? -1)
      }}>
      {m.items.map((it, i) => it === '-'
        ? <div key={i} className="mx-1.5 my-1 h-px bg-line" />
        : <div key={i} onClick={it.dis ? undefined : e => run(it, e.ctrlKey || e.metaKey)}
            className={'flex justify-between gap-6 rounded-sm px-2.5 py-1.5 whitespace-nowrap ' + (it.dis ? 'cursor-default text-dim' : 'cursor-pointer text-fg hover:bg-hover') + (i === act ? ' bg-hover' : '')}>
            <span>{it.label}</span>{it.kbd && <kbd className="font-[inherit] text-meta text-dim">{it.kbd}</kbd>}
          </div>)}
    </div>
  )
}

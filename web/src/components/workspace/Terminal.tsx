// 1-5: the terminal stays ttyd in an iframe (:7681, view.sh, tmux grouped sessions); this is its shell. It connects
// only once shown: attaching is activity for tmux, so a hidden tab that connects (restored on load, re-pointed after a
// renumber) would take the window from the client in use (#30). A hidden terminal keeps its size: display:none would
// make xterm.js report 2x1 and tmux squash the window; it is moved out of view with its width and height frozen.
// Also the messages ttyd's page sends (assets/ttyd-menu.js): right-click menu (Copy, Quote into prompt #207, Paste …),
// focus, images, paste, paths, session names (#143), Ctrl+Shift+W.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { onSleepBusy, sleepBusy, sleepingKey } from '@/lib/sleep'
import { useStore } from '@/store'
import type { Tab } from '@/store/tabs'
import { focusPane, termPaths, termSel } from '@/lib/api'
import { SHELL, clipText, copyText, pokeFrame, readClip, shellClip, watchFrame } from '@/lib/shell'
import { cn } from '@/lib/cn'
import { quote } from '@/lib/quote'
import { generalItems, showMenu } from '../chrome/ContextMenu'
import { termImages } from './SendBar'
import { openPrinted } from '@/lib/pathlink'

// ttyd listens on the board's port + 1 (7680 -> 7681, as the Electron host assumes); the dev server (5173) uses the
// board it proxies: VITE_TTYD_PORT, else 7681
export const TTYD = 'http://127.0.0.1:' + (import.meta.env.DEV ? (import.meta.env.VITE_TTYD_PORT || 7681) : (+location.port || 80) + 1)
// B78 read-only dev: the dev server never attaches a real session unless started with VITE_TTYD=1 (S2, test sessions only)
const NO_TTYD = import.meta.env.DEV && import.meta.env.VITE_TTYD !== '1'
const url = (t: string) => NO_TTYD ? 'about:blank#no-ttyd-in-dev:' + encodeURIComponent(t) : TTYD + '/?arg=' + encodeURIComponent(t)

export default function Terminal({ tab, shown }: { tab: Tab; shown: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const zoom = useStore(s => s.termZoom)
  const curWs = useStore(s => s.curWs), zz = useSyncExternalStore(onSleepBusy, sleepBusy)
  const sleeping = !!tab.role && !!curWs && !!zz[sleepingKey(curWs, tab.role)]   // #212: being put to sleep: no typing that could meet its /exit
  const veiled = !!tab.rsBusy || !!tab.veilT0 || sleeping
  const focusT = useStore(s => s.focusT)
  useEffect(() => { const f = watchFrame(ref.current!); f.addEventListener('load', () => { f.dataset.ready = '1' }) }, [])
  // #223: the terminal a rail click landed on takes the keyboard once its page has loaded (ttyd-menu.js focuses xterm on 'focus')
  useEffect(() => {
    const f = ref.current!; if (!shown || focusT !== tab.t || tab.ended) return
    const go = () => { f.focus(); try { f.contentWindow!.postMessage({ cs: 'focus' }, TTYD) } catch { /* frame gone */ } useStore.setState({ focusT: null }) }
    if (f.dataset.ready && f.dataset.t === tab.t) { go(); return }
    f.addEventListener('load', go, { once: true }); return () => f.removeEventListener('load', go)
  }, [shown, focusT, tab.t, tab.ended])
  // freeze the size before hiding; unfreeze, zoom and connect (or reconnect to a new target) when shown
  useLayoutEffect(() => {
    const f = ref.current!
    if (!shown) { if (!f.classList.contains('off')) { const c = getComputedStyle(f); f.style.width = c.width; f.style.height = c.height } f.classList.add('off'); return }
    if (tab.ended) { f.classList.add('off'); return }   // #212: the Ended placeholder stands in its place
    f.classList.remove('off'); f.style.width = f.style.height = ''
    f.style.zoom = zoom === 1 ? '' : String(zoom)
    if (f.dataset.t !== tab.t || !f.getAttribute('src')) { f.dataset.t = tab.t; delete f.dataset.ready; f.src = url(tab.t) }
    pokeFrame(f)
  }, [shown, tab.t, zoom, tab.ended])
  // #212: its session is gone: drop ttyd's connection (its "[exited] · Press ⏎ to Reconnect" screen would attach again)
  useEffect(() => { if (tab.ended) ref.current!.removeAttribute('src') }, [tab.ended])
  // a hidden tab re-pointed to a new target drops its old connection, so a reconnect cannot attach the old index
  useEffect(() => { const f = ref.current!; if (!shown && f.dataset.t && f.dataset.t !== tab.t) { f.removeAttribute('src'); f.dataset.t = tab.t } }, [tab.t, shown])
  // no typing into the terminal between /exit and the relaunch (#36): it would land in a bare shell
  useEffect(() => { const f = ref.current!; f.style.pointerEvents = veiled ? 'none' : ''; if (veiled) f.blur() }, [veiled])
  return <iframe ref={ref} title={tab.name} data-tab={tab.id}
    className={cn('absolute inset-0 size-full border-0 bg-pane', '[&.off]:invisible [&.off]:pointer-events-none [&.off]:-translate-x-[200%]')} />
}

// right-clicks and the rest arrive from ttyd's page; only from a shown terminal frame
addEventListener('message', e => {
  const d = e.data || {}; if (e.origin !== TTYD || !['ctx', 'focusin', 'images', 'paste', 'paths', 'open', 'closetab', 'names', 'sess', 'files'].includes(d.cs)) return
  const f = [...document.querySelectorAll<HTMLIFrameElement>('#frames iframe')].find(x => x.contentWindow === e.source); if (!f || f.classList.contains('off')) return
  const S = useStore.getState, t = f.dataset.t!
  const say = (c: unknown) => { try { f.contentWindow!.postMessage(c, TTYD) } catch { /* frame gone */ } }, back = () => { f.focus(); say({ cs: 'focus' }) }
  if (d.cs === 'focusin') return focusPane(t)
  if (d.cs === 'closetab') return S().closeTab(t)   // Ctrl+Shift+W pressed in the terminal (#89)
  if (d.cs === 'files') return S().toggleFiles()   // Ctrl+Shift+E pressed in the terminal (#204)
  if (d.cs === 'images') return d.clip && SHELL ? shellClip().then(r => termImages(f, r)) : termImages(f, d)   // clip: a paste the frame got nothing for (#77)
  if (d.cs === 'paste') return clipText(d.html).then(x => x ? say({ cs: 'paste', text: x }) : shellClip().then(r => termImages(f, r)))   // #83
  if (d.cs === 'paths') return termPaths(t, d.paths).then(found => say({ cs: 'paths', id: d.id, found }))
  if (d.cs === 'names') { const ns = S().sessNames(), w: unknown[] = Array.isArray(d.names) ? d.names.slice(0, 64) : []   // #143
    return say({ cs: 'names', id: d.id, found: Object.fromEntries(w.map(String).filter(n => ns.has(n) && ns.get(n) !== t).map(n => [n, true])) }) }
  if (d.cs === 'sess') return void S().openNamed(String(d.name || ''), d.fresh === true)
  if (d.cs === 'open') return openPrinted(t, String(d.path || '')).then(tab => { if (!tab) back() }, back)   // #222: under the root -> a file tab
  const r = f.getBoundingClientRect(), z = d.w ? r.width / d.w : 1   // z: the A−/A+ zoom on the iframe
  // #207: xterm's selection (Shift+drag), else the one Claude Code just made with a plain drag (tmux's newest buffer)
  const menu = (sel: string) => showMenu(r.left + d.x * z, r.top + d.y * z, [
    { label: sel ? 'Copy' : 'Copy (Shift+drag selects text)', dis: !sel, act: () => copyText(sel).finally(back) },
    // #207: the selection, rejoined and behind "> ", into this line's prompt through the same paste path; not sent
    { label: sel ? 'Quote into prompt' : 'Quote into prompt (Shift+drag selects text)', dis: !quote(sel), act: () => { say({ cs: 'paste', text: quote(sel) }); back() } },
    { label: 'Paste', act: () => readClip().then(x => { say({ cs: 'paste', text: x }); back() }).catch(() => showMenu(r.left + d.x * z, r.top + d.y * z, [{ label: 'Clipboard blocked: use Ctrl+Shift+V', dis: true }], back)) },
    '-', { label: 'Show as Chat', act: () => S().setMode('chat') }, { label: 'Reconnect terminal', act: () => { f.src = f.src } },
    '-', { label: 'Text size: reset to 100%', dis: S().termZoom === 1, act: () => { S().stepZoom(0); back() } }, ...generalItems()], back)
  const sel = String(d.sel || '')
  return sel ? menu(sel) : termSel(t).then(menu)
})

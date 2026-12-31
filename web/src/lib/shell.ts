// The host the page runs in: the Electron host (#88), the WebKitGTK shell (#66) or a plain browser tab, and the host-specific paths
// for focus, title, badge, clipboard and dragged files. Moved from app.html as it was.
export interface BoardShell {
  host?: string; maximized?: boolean; dragURIs?: string[]
  move?: (e: MouseEvent) => void; maximize?: () => void; minimize?: () => void; close?: () => void
  lock?: (k: string | null) => void; poke?: (x: number, y: number) => void
  readURIs?: () => Promise<string[]>; readText?: () => Promise<string>
  token?: () => Promise<string>   // #157: the server's action token (Electron host only)
  pick?: (o?: { kind: 'session'; dir?: string }) => Promise<Picked>   // #159: the host's native folder dialog -> a ticket for /api/act (Electron host only); #175: o titles it for a new session and opens it in dir (older hosts ignore o)
}
export interface Picked { pick?: string; path?: string; refused?: string; canceled?: boolean; error?: string }
declare global { interface Window { boardShell?: BoardShell } }

export const SHELL = !!(window.boardShell && window.boardShell.host)
if (SHELL) document.documentElement.classList.add('shell')
const APP = 'Controller-Staff Board'
export const inApp = () => SHELL   // a board window (not a browser tab); the installed Chrome app is gone (#233)

// #86, shell host only: WebKit ignores focus() inside a cross-origin iframe until that frame has seen a user gesture.
// pokeFrame asks the shell for one synthetic press on the frame's top-left corner, once per document load, once shown.
const POKE = SHELL && !!window.boardShell!.poke
export function pokeFrame(f: HTMLIFrameElement) {
  if (!POKE || !f.dataset.loaded || f.dataset.poked || f.classList.contains('off')) return
  const r = f.getBoundingClientRect(); if (!(r.width > 2 && r.height > 2)) return
  f.dataset.poked = '1'; window.boardShell!.poke!(r.left + 1, r.top + 1)
}
export function watchFrame(f: HTMLIFrameElement) {
  if (POKE) f.addEventListener('load', () => { f.dataset.loaded = '1'; delete f.dataset.poked; pokeFrame(f) })
  return f
}

// Window title = open tab · workspace, so the OS switcher tells windows apart (#21); (n) = sessions waiting here (#61)
export function setTitle(parts: (string | null | undefined)[], n: number, all: number) {
  const t = parts.filter(Boolean).join(' · ')
  document.title = (n ? '(' + n + ') ' : '') + (inApp() ? (t || APP) : (t ? t + ' · ' + APP : APP))
  appBadge(all)
}
export function appBadge(n: number) {
  try { const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
    if (nav.setAppBadge) (n ? nav.setAppBadge(n) : nav.clearAppBadge!()).catch(() => {}) } catch { /* no badge API */ }
}

// ---- clipboard (#74 #77 #83): the shell reads through GTK; WebKit's own read crashes on an empty clipboard
export const readClip = (): Promise<string> => SHELL && window.boardShell!.readText ? window.boardShell!.readText() : navigator.clipboard.readText()
export function copyText(t: string) {
  return navigator.clipboard.writeText(t).catch(() => { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove() })
}

// ---- dragged / pasted files (#43 #72): Chromium (Electron, a browser tab) hands over Files; WebKitGTK only text/uri-list, or nothing
export const imageFiles = (l?: FileList | File[] | null) => [...(l || [])].filter(f => /^image\//.test(f.type))
export const fileDrag = (dt?: DataTransfer | null) => { const t = [...((dt && dt.types) || [])]; return t.includes('Files') || t.includes('text/uri-list') }
export const fileURIs = (dt: DataTransfer) => { let s = ''; try { s = dt.getData('text/uri-list') || '' } catch { /* blocked */ } return s.split(/\r?\n/).map(x => x.trim()).filter(x => /^file:\/\//i.test(x)) }
export const uriName = (u: string) => { try { return decodeURIComponent(u.replace(/^file:\/\/[^/]*/i, '').split('/').pop()!) } catch { return u } }
// WebKit hides file: URLs from getData too; the shell host sets window.boardShell.dragURIs during the drag
export const droppedURIs = (uris?: string[]) => { if (uris && uris.length) return uris; const bs = window.boardShell, u = (bs && bs.dragURIs) || []; if (bs) bs.dragURIs = []; return u }
export const isImageURI = (u: string) => /\.(png|jpe?g|gif|webp)$/i.test(uriName(u))

// #77: in the shell host a paste carries no Files; ask the shell for the clipboard's file:// URIs, else the async
// clipboard for image blobs. Only from a paste event. {files, uris}
export async function shellClip(): Promise<{ files: File[]; uris: string[] }> {
  const r: { files: File[]; uris: string[] } = { files: [], uris: [] }, bs = window.boardShell
  try { if (bs && bs.readURIs) r.uris = (await bs.readURIs()).filter(isImageURI) } catch (e) { console.warn('#77 readURIs failed: ' + e) }
  if (r.uris.length) { console.log('#77 clipboard: ' + r.uris.length + ' image file URI(s)'); return r }
  try {
    for (const it of await navigator.clipboard.read()) { const t = it.types.find(x => /^image\//.test(x)); if (!t) continue
      const b = await it.getType(t); r.files.push(new File([b], 'pasted image.' + (t.split('/')[1] || 'png').replace('jpeg', 'jpg'), { type: t })) }
  } catch (e) { const x = e as Error; console.warn('#77 clipboard.read failed: ' + (x && x.name) + ': ' + (x && x.message)) }
  console.log('#77 clipboard: clipboard.read gave ' + r.files.length + ' image(s)'); return r
}
// #83 (shell host): a paste whose text WebKitGTK blanked: the text through GTK, else the clipboard HTML's text
export async function clipText(html?: string): Promise<string> {
  let t = ''; try { t = await readClip() } catch (e) { console.warn('#83 readText failed: ' + e) }
  if (t) { console.log('#83 clipboard: ' + t.length + ' chars through the shell'); return t }
  if (!html) return ''
  const doc = new DOMParser().parseFromString(html, 'text/html'), rows = [...doc.querySelectorAll('tr')]
  t = rows.length ? rows.map(r => [...r.querySelectorAll('th,td')].map(c => (c.textContent || '').trim()).join('\t')).join('\n') : (doc.body.textContent || '').trim()
  console.log('#83 clipboard: ' + t.length + ' chars from text/html'); return t
}

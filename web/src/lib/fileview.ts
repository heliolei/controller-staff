// #206: file tabs, the pure parts (tested in test/fileview.test.mjs). A file tab has no session: it shows one file, read
// only, from GET /api/file, which names it the way /api/ls names a folder (workspace + session pid or workspace root,
// plus a relative path). A file under the workspace root is always named from the root, whichever session's Files page
// it was opened from, so the same file opens one tab and the tab outlives the session.
import type { Workspace } from './types'
import { baseName, type Base } from './files.ts'

export interface FileTab {
  t: string                // 'f:' key, in the same place a session tab keeps its tmux target (store.curT)
  base: Base; rel: string  // what /api/file is asked
  name: string
  from: Base               // the directory the Files page showed when it was opened: the sidebar keeps showing it
  gone?: boolean           // the last read found no file
  path?: string            // its absolute path, once the server has said it (for the tab's menu; not saved)
}
export interface SavedFile { base: Base; rel: string; from: Base }
export interface FileFacts { name: string; s: number; m: number; path: string }
export interface FileReply extends FileFacts { kind: 'text' | 'image' | 'binary' | 'large'; text?: string; mime?: string; max?: number; preview?: string }   // preview: an .html file's address as a page

export const isFileKey = (t: string | null | undefined): t is string => !!t && t.startsWith('f:')
export const fileKey = (b: Base, rel: string) => 'f:' + (b.root ? 'r' : 'p' + b.pid) + ':' + rel

// a/./b/../c -> a/c; null when it climbs out of its start
export function normRel(p: string): string | null {
  const out: string[] = []
  for (const x of p.split('/')) {
    if (!x || x === '.') continue
    if (x === '..') { if (!out.length) return null; out.pop() } else out.push(x)
  }
  return out.join('/')
}

// the tab for a file the Files page lists at rel under its base b; cwd: the session's cwd as board.json has it
export function fileTabFor(w: Workspace | undefined, b: Base, cwd: string | null, rel: string): FileTab {
  let base = b, r = rel
  if (!b.root && b.pid != null && w?.root && !w.other && cwd && !cwd.startsWith('/')) {
    const j = normRel(cwd + '/' + rel)
    if (j && !j.split('/').some(x => x.startsWith('.'))) { base = { ws: b.ws, pid: null, root: true }; r = j }
  }
  return { t: fileKey(base, r), base, rel: r, name: baseName(r), from: b }
}
// #222: a file named by its absolute path (a path printed in a reply), as the tab the Files page would open for it: only
// under the workspace root and with no hidden part (what /api/file serves), else null and it goes to its default app
export function fileTabForAbs(w: Workspace | undefined, ws: string, abs: string): FileTab | null {
  const root = (w?.root || '').replace(/\/+$/, '')
  if (!root.startsWith('/') || w?.other || !abs.startsWith(root + '/')) return null
  const rel = normRel(abs.slice(root.length + 1))
  if (!rel || rel.split('/').some(x => x.startsWith('.'))) return null
  const base: Base = { ws, pid: null, root: true }
  return { t: fileKey(base, rel), base, rel, name: baseName(rel), from: base }
}
export const restoreFile = (x: SavedFile): FileTab => ({ t: fileKey(x.base, x.rel), base: x.base, rel: x.rel, name: baseName(x.rel), from: x.from })

export function fileUrl(b: Base, rel: string, what?: 'meta' | 'raw'): string {
  const q = new URLSearchParams({ ws: b.ws })
  if (b.root) q.set('root', '1'); else q.set('pid', String(b.pid))
  q.set('path', rel)
  if (what) q.set(what, '1')
  return '/api/file?' + q.toString()
}

// how the tab shows what the server read
export type View = 'md' | 'html' | 'code' | 'image' | 'none'
export const isMd = (name: string) => /\.(md|markdown|mdown|mkd)$/i.test(name)
export function viewOf(r: FileReply): View {
  if (r.preview) return 'html'   // text, or past the source's size limit (kind 'large')
  if (r.kind === 'image') return 'image'
  if (r.kind === 'text') return isMd(r.name) ? 'md' : 'code'
  return 'none'
}

// "1\n2\n…" for the gutter: one number per line of text (a final newline does not start a line)
export function gutter(text: string): string {
  let n = 1
  for (let i = 0; i < text.length - 1; i++) if (text.charCodeAt(i) === 10) n++
  return Array.from({ length: n }, (_, i) => i + 1).join('\n')
}

// A link or image path written in a Markdown file at rel, under a base whose absolute directory is baseAbs.
//  in:  inside the same base, opened on the board (rel from the base)
//  out: a local file outside it, handed to its default app (absolute path)
//  url: http(s), as the Chat view links
//  null: anything else (an anchor in the page, mailto:, a scheme we do not follow): left as text
export type Link = { k: 'in'; rel: string } | { k: 'out'; abs: string } | { k: 'url'; url: string } | null
export function resolveLink(href: string, rel: string, baseAbs: string): Link {
  const h = href.trim()
  if (/^https?:\/\//i.test(h)) return { k: 'url', url: h }
  if (!h || h.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(h)) return null
  let p = h.replace(/[?#].*$/, '')
  try { p = decodeURIComponent(p) } catch { /* keep it as written */ }
  if (!p) return null
  const root = baseAbs.replace(/\/+$/, '')
  if (p.startsWith('/')) {
    const n = normRel(p)
    if (n == null) return null
    const abs = '/' + n
    return abs === root || abs.startsWith(root + '/') ? { k: 'in', rel: abs.slice(root.length + 1) } : { k: 'out', abs }
  }
  const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
  const n = normRel((dir ? dir + '/' : '') + p)
  if (n != null) return n ? { k: 'in', rel: n } : null
  const abs = normRel(root + '/' + (dir ? dir + '/' : '') + p)   // climbs out of the base: still a local file
  return abs == null ? null : { k: 'out', abs: '/' + abs }
}
// A link clicked in an .html preview (the server's script in it says which). The page there is not trusted: its own base's
// files open as tabs, web addresses go to the browser, and nothing else of this server (or a non-web scheme) is followed.
//  preview: the address the frame was given; origin: the board's
export function previewLink(url: unknown, preview: string, rel: string, origin: string): { rel: string } | { url: string } | null {
  let u: URL; try { u = new URL(String(url)) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.origin !== origin) return { url: u.href }
  const base = preview.split('/').slice(0, 4).join('/') + '/'   // /api/preview/<ticket>/
  if (!u.pathname.startsWith(base)) return null
  try { const n = normRel(decodeURIComponent(u.pathname.slice(base.length))); return n && n !== normRel(rel) ? { rel: n } : null } catch { return null }
}
// the base's absolute directory, from the file's absolute path and its path relative to the base
export const baseAbsOf = (path: string, rel: string) => path.endsWith('/' + rel) ? path.slice(0, path.length - rel.length - 1) : path.slice(0, path.lastIndexOf('/'))
// where /api/open runs for a file tab (it needs a known pane; the path it opens is absolute): the controller's pane, else any
export const anyPane = (w: Workspace | undefined): string | null =>
  w?.lines.find(l => l.role === 'controller' && l.target)?.target || w?.lines.find(l => l.target)?.target || null

// #222: the path-like words of a piece of text, as the terminal's link provider takes them (assets/ttyd-menu.js):
// ~/…, /…, ./…, a/b…, or name.ext; trailing . , : ; dropped; not //…, host:/x or scheme:… The board then keeps the
// existing files. i: where the word starts in the text
const PWORD = /[\w.~/@+%=-]+/g, PNAME = /^[\w@+-][\w.@+-]*\.[A-Za-z]\w{0,7}$/
export function pathWords(text: string): { w: string; i: number }[] {
  const out: { w: string; i: number }[] = []; let m: RegExpExecArray | null; PWORD.lastIndex = 0
  while ((m = PWORD.exec(text)) && out.length < 64) {
    const w = m[0].replace(/[.,:;]+$/, ''), i = m.index
    if (text[i - 1] === ':' && /\w/.test(text[i - 2] || '')) continue
    if (w.length > 1 && w.length <= 1024 && !w.startsWith('//') && /\w/.test(w) && (w.includes('/') || PNAME.test(w))) out.push({ w, i })
  }
  return out
}

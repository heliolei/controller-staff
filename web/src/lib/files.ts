// #204: the Files panel's pure parts, tested in test/files.test.mjs. Which directory the panel shows, the request for one
// level of it, and the order of its entries. The page names a directory only as workspace + session (pid) or workspace
// root, plus a path relative to that; the server resolves and checks it (GET /api/ls).
import type { Workspace } from './types'

export interface Entry { n: string; d: boolean; s: number; m: number; l: boolean }   // name, folder, size, mtime (s), symlink
export interface Listing { dir: string; entries: Entry[]; truncated: boolean; max: number }
export type FileSort = 'name' | 'mtime'
// what the panel lists: a session's own cwd, or the workspace root (also when no session is shown, or one has no pid)
export interface Base { ws: string; pid: number | null; root: boolean }

const abc = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
// folders first, each group by name (a–z, f2 before f10) or newest first
export function sortEntries(es: Entry[], by: FileSort): Entry[] {
  return [...es].sort((a, b) => a.d !== b.d ? (a.d ? -1 : 1) : by === 'mtime' && a.m !== b.m ? b.m - a.m : abc(a.n, b.n))
}

// curPid: the pid of the session on screen (null in Overview); toRoot: the user asked for the workspace root instead.
// A session whose cwd is the root already ('.', the controller) and Overview both show the root.
export function baseFor(ws: string, w: Workspace | undefined, curPid: number | null, curCwd: string | null, toRoot: boolean): Base {
  const hasRoot = !!w?.root && !w?.other
  if (curPid == null || (hasRoot && (toRoot || curCwd === '.'))) return { ws, pid: null, root: hasRoot }
  return { ws, pid: curPid, root: false }
}
export const baseKey = (b: Base) => b.ws + '|' + (b.root ? 'root' : b.pid ?? '')
// a base with neither a root nor a pid lists nothing (the outside-sessions view in Overview)
export const listable = (b: Base) => b.root || b.pid != null

export function lsUrl(b: Base, rel: string): string {
  const q = new URLSearchParams({ ws: b.ws })
  if (b.root) q.set('root', '1'); else q.set('pid', String(b.pid))
  if (rel) q.set('path', rel)
  return '/api/ls?' + q.toString()
}
// the body of POST /api/opendir for "Show in file manager"
export const opendirBody = (b: Base, rel: string) => b.root ? { ws: b.ws, root: true, path: rel } : { ws: b.ws, pid: b.pid, path: rel }

export const joinRel = (dir: string, name: string) => dir ? dir + '/' + name : name
export const joinAbs = (dir: string, rel: string) => rel ? dir.replace(/\/$/, '') + '/' + rel : dir
export const baseName = (p: string) => p.replace(/\/+$/, '').split('/').pop() || p

export function fmtSize(n: number): string {
  if (n < 1024) return n + ' B'
  const u = ['KB', 'MB', 'GB', 'TB']; let x = n / 1024, i = 0
  while (x >= 1024 && i < u.length - 1) { x /= 1024; i++ }
  return (x < 10 ? x.toFixed(1) : Math.round(x)) + ' ' + u[i]
}
// how long ago, short: 'now', '5m', '3h', '2d', then the date
export function fmtAge(m: number, now = Date.now() / 1000): string {
  const d = Math.max(0, now - m)
  if (d < 60) return 'now'
  if (d < 3600) return Math.floor(d / 60) + 'm'
  if (d < 86400) return Math.floor(d / 3600) + 'h'
  if (d < 30 * 86400) return Math.floor(d / 86400) + 'd'
  return new Date(m * 1000).toISOString().slice(0, 10)
}

// the panel's width: kept between 200 px and 60 % of the window (and never past 720)
// #226: the right sidebar can be dragged down to FILES_MIN px (200 before; the page tabs fold to icons now)
export const FILES_MIN = 160
export const clampW = (w: number, win: number) => Math.round(Math.max(FILES_MIN, Math.min(w, 720, Math.max(FILES_MIN, win * 0.6))))


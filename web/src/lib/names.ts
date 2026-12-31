// Names people read (#130, head B128): machine keys keep the project prefix, displayed names drop what the card already says.
import type { Board, Line, Workspace } from './types'

// The head workspace's registration key, or null: board.json's "head", which the collector reads from the machine's
// ~/.config/controller-staff/head.json (#231: no workspace name in the code). Home pins it on top; Flow centres and colours it.
export const headWs = (b: Board | null | undefined) => b?.head ?? null

// The controller row: its session name is the card's shell name or the registration name ⇒ show the role instead.
export const lineName = (l: Line, k: string, w: Workspace) =>
  l.role === 'controller' && (l.name === w.shell || l.name === k) ? 'controller' : l.name

// A card's title: the shell name, unless another workspace has the same shell name ⇒ the registration name.
export const cardTitle = (k: string, W: Record<string, Workspace>) => {
  const s = W[k].shell
  if (!s) return k
  return Object.entries(W).some(([j, w]) => j !== k && w.shell === s) ? k : s
}

// Session rows in a workspace, with their board.json index: controller first, then by name (#131: one order for card and sidebar).
export const sortedLines = (w: Workspace) =>
  w.lines.map((l, i) => [l, i] as const).sort(([a], [b]) => +(b.role === 'controller') - +(a.role === 'controller') || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))

// B248: a session's directory as an absolute path. board.json has it relative to the workspace root ('.' = the root), and
// absolute for sessions outside every workspace (root '')
export const absDir = (root: string, cwd: string) =>
  !root || cwd.startsWith('/') ? cwd : cwd === '.' ? root : root.replace(/\/$/, '') + '/' + cwd

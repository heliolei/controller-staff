// #170: workspaces that run unattended (a _beacons/background.json of their own): one quiet row each in the Background
// band at the bottom of Home, outside the workspace count and the top counts. Removing the file makes it a card again.
import type { Workspace } from './types.ts'
import { itemsOf } from './waiting.ts'

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const isBackground = (w?: Workspace | null) => !!w?.background

// "last digest Nov 25 · 3 proposals → head", "last digest Nov 25", or "no output yet"
export function bgText(w: Workspace): string {
  const b = w.background
  if (!b?.date) return 'no output yet'
  const [, m, d] = b.date.split('-').map(Number)
  return `last ${b.label} ${MON[m - 1] ?? ''} ${d}` + (b.summary ? ' · ' + b.summary : '')
}

// the faint note at the end of the row when something there is stuck: a dialog open in one of its sessions, or an item
// left in a pending_rulings ("this workspace is broken"); '' when all is quiet
export function bgHint(w: Workspace, asks: number): string {
  const n = itemsOf(w).length
  return [asks > 0 && `${asks} dialog${asks > 1 ? 's' : ''} open`, n > 0 && `${n} item${n > 1 ? 's' : ''} in pending rulings`].filter(Boolean).join(' · ')
}

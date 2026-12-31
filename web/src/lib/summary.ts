// #196: the Summary view of the home page, one line per workspace. What a workspace's line says is folded from its
// sessions' states (lib/state.ts): how many wait on the user and for what, how many run, how many there are.
import { MINE, type Act, type Ball } from './state.ts'

export type Need = 'ask' | 'decide' | 'review' | 'talk' | 'reply'
// left to right on the line, most urgent first: a dialog blocks a session, a reply is only unread
export const NEEDS: Need[] = ['ask', 'decide', 'review', 'talk', 'reply']

export interface WsSummary {
  need: Record<Need, number>   // decide counts the pending rulings of every session (at least 1 per session whose ball is a ruling), the rest count sessions
  needs: number                // sessions waiting on the user: dialog open, ruling, review, talk, unread reply, or a pending ruling held
  busy: number
  total: number
  top: number                  // index of the most urgent session (-1: none waits), its icon leads the line
}

// one row per session: its state, and how many pending rulings it holds (waitingCount)
export interface SumRow { s: { act: Act; ball: Ball }; rulings: number }

const needOf = (s: SumRow['s']): Need | null =>
  s.act === 'ask' ? 'ask' : MINE.includes(s.ball) ? s.ball as Need : s.act === 'reply' ? 'reply' : null

export function summarize(rows: SumRow[]): WsSummary {
  const need: Record<Need, number> = { ask: 0, decide: 0, review: 0, talk: 0, reply: 0 }
  let needs = 0, busy = 0, top = -1, rank = NEEDS.length
  rows.forEach(({ s, rulings }, i) => {
    if (s.act === 'busy') busy++
    const n = needOf(s)
    // every pending ruling counts, whatever the session's ball says (a "come and talk" controller can hold 4), as the
    // page header's "N rulings waiting" does; a session whose ball is a ruling counts at least one
    need.decide += n === 'decide' ? Math.max(1, rulings) : rulings
    if (n || rulings) needs++
    if (!n) return
    if (n !== 'decide') need[n]++
    const r = NEEDS.indexOf(n); if (r < rank) { rank = r; top = i }
  })
  return { need, needs, busy, total: rows.length, top }
}

// Summary order: the workspaces that wait on the user first, then the quiet ones; alphabetical inside each group, so a
// line moves only when its workspace changes group, never because a count went up
export function summaryOrder<T extends { k: string; sum: WsSummary }>(xs: T[]): { waiting: T[]; quiet: T[] } {
  const by = (a: T, b: T) => a.k.localeCompare(b.k)
  return { waiting: xs.filter(x => x.sum.needs > 0).sort(by), quiet: xs.filter(x => x.sum.needs === 0).sort(by) }
}

export const NEED_LABEL: Record<Need, string> = {
  ask: 'dialog open', decide: 'pending ruling', review: 'your review', talk: 'come and talk', reply: 'new reply',
}
export const needTip = (n: Need, c: number) =>
  c + ' ' + (n === 'decide' ? NEED_LABEL.decide + (c > 1 ? 's' : '') : n === 'ask' ? 'session' + (c > 1 ? 's' : '') + ' with a dialog open'
    : n === 'reply' ? NEED_LABEL.reply + (c > 1 ? 's' : '') : 'session' + (c > 1 ? 's' : '') + ' waiting for ' + NEED_LABEL[n])


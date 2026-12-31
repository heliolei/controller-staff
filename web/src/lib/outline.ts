// Chat outline (#189): the user's own prompts grouped by day. Which rows are typed by the user is the server's call
// (own_kind in csb/server.py marks them "own"); the whole transcript's prompts come from /api/outline, asked only when
// the outline opens, and the rows the page already holds take over from them for their stretch.
// #190: each prompt carries its answer's first line (the server's pair rule, `reply`), and the user can star prompts;
// with `starred` on, only those are listed.
import type { ChatMsg } from './types'
import { dayKey, dayLabel, hhmm } from './time.ts'

// the opening two lines, as written, cut at about 40 characters; a paste's wrapper tags are not words
export const plain = (text: string) => text.replace(/<\/?pasted_content[^>]*>/g, '').trim()
export function snippet(text: string, max = 40): string {
  const two = plain(text).split('\n').map(x => x.trimEnd()).filter(Boolean).slice(0, 2).join('\n'), cs = [...two]
  return cs.length > max ? cs.slice(0, max).join('').trimEnd() + '…' : two
}

// i: row in the page, null = not loaded; reply: the answer's first line ('' = none yet); star: the user starred it
export interface Item { i: number | null; ts: string; hm: string; snip: string; full: string; reply: string; star: boolean }
export interface Day { key: string; label: string; items: Item[] }
const item = (i: number | null, ts: string, text: string, reply: string | undefined, stars: Set<string>): Item =>
  ({ i, ts, hm: ts ? hhmm(ts) : '', snip: snippet(text), full: plain(text), reply: reply || '', star: stars.has(ts) })

// the row's hover text: the whole prompt, then the answer's first line
export const hover = (it: Item) => it.full + (it.reply ? '\n\n↳ ' + it.reply : '')

export function outline(msgs: ChatMsg[], index: { ts: string; text: string; reply?: string }[] = [],
  stars: Set<string> = new Set(), starred = false): Day[] {
  const first = msgs.find(m => m.ts)?.ts, all: Item[] = []
  // older than the page: from the index. #205: no page at all (the session shown as a terminal, its Chat never opened): all of it
  for (const x of index) if (!first || x.ts < first) all.push(item(null, x.ts, x.text, x.reply, stars))
  msgs.forEach((m, i) => { if (m.role === 'user' && m.own) all.push(item(i, m.ts || '', m.text, m.reply, stars)) })
  const out: Day[] = []
  for (const it of starred ? all.filter(x => x.star) : all) {
    const key = dayKey(it.ts); let d = out[out.length - 1]
    if (!d || d.key !== key) out.push(d = { key, label: dayLabel(it.ts), items: [] })
    d.items.push(it)
  }
  return out
}

// the outline row the reader is at: the last loaded prompt whose top is above a third of the way down the log.
// tops: the prompts' offsetTop in page order, so a binary search keeps a scroll event cheap on a long log
export function atRow(tops: number[], y: number): number {
  let lo = 0, hi = tops.length - 1, at = -1
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (tops[mid] <= y) { at = mid; lo = mid + 1 } else hi = mid - 1 }
  return at
}

// #205: a click on an outline row in the right sidebar. Shown as Chat: the Chat scrolls to it. Shown as a terminal: the
// tab turns to Chat first (a terminal is the alternate screen, with no scrollback to jump in), then scrolls to it.
export interface OlJump { id: string; ts: string; i: number | null }
export function outlinePick(tab: { id: string; mode: 'term' | 'chat' }, it: Pick<Item, 'ts' | 'i'>): { toChat: boolean; jump: OlJump } {
  return { toChat: tab.mode !== 'chat', jump: { id: tab.id, ts: it.ts, i: tab.mode === 'chat' ? it.i : null } }
}

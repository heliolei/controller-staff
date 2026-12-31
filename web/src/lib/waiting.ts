// #156: what waits for the user, from board.json's workspace.waiting (each line's pending_rulings, with its role).
// An item is one line of text: "MM-DD · question? 建议:advice" (or "Suggest: …"); date and advice are both optional.
import type { Board, Workspace } from './types'

export interface WaitItem { role: string; text: string }
export interface Waiting { role: string; date: string; days: number | null; q: string; advice: string; full: string }

// a board.json written before #156 has only the controller's list
export const itemsOf = (w?: Workspace | null): WaitItem[] => w?.waiting ?? (w?.pending || []).map(text => ({ role: 'controller', text }))

const DATE = /^\s*(?:(\d{4})-)?(\d\d)-(\d\d)\s*[·:：]?\s*/, ADVICE = /(?:建议|suggest(?:ed|ion)?|recommend(?:ed|ation)?)\s*[:：]\s*/i

export function parseItem(it: WaitItem, now = Date.now()): Waiting {
  let t = it.text.trim(), date = '', days: number | null = null
  const m = t.match(DATE)
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) {
    const n = new Date(now), today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()
    let d = new Date(m[1] ? +m[1] : n.getFullYear(), +m[2] - 1, +m[3]).getTime()
    if (!m[1] && d > today + 86400000) d = new Date(n.getFullYear() - 1, +m[2] - 1, +m[3]).getTime()   // "12-30" read in January
    date = m[2] + '-' + m[3]; days = Math.max(0, Math.round((today - d) / 86400000)); t = t.slice(m[0].length)
  }
  const a = t.search(ADVICE), q = (a > 0 ? t.slice(0, a) : t).trim(), advice = a > 0 ? t.slice(a).replace(ADVICE, '').trim() : ''
  return { role: it.role, date, days, q, advice, full: it.text }
}

export const waitedFor = (x: Waiting) => x.days == null ? '' : x.days === 0 ? 'today' : x.days + ' d'

// the selected line's items first, then the rest of the workspace (controller first); no line selected: all in `others`
export function waitingFor(w: Workspace | undefined | null, role: string | null, now = Date.now()): { mine: Waiting[]; others: Waiting[] } {
  const all = itemsOf(w).map(x => parseItem(x, now))
  const others = all.filter(x => x.role !== role).sort((x, y) => +(y.role === 'controller') - +(x.role === 'controller'))
  return { mine: role ? all.filter(x => x.role === role) : [], others }
}

export const waitingCount = (w: Workspace | undefined | null, role: string) => itemsOf(w).filter(x => x.role === role).length
// #170: an unattended workspace's items are not counted at the top; its row in the Background band notes them faintly
export const waitingTotal = (b: Board | null | undefined) => Object.values(b?.workspaces ?? {}).reduce((n, w) => n + (w.background ? 0 : itemsOf(w).length), 0)

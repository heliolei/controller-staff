// Durations and clock times, as app.html shows them.
const p = (n: number) => String(n).padStart(2, '0')

export function dur(t: number): string {
  const m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60))
  return m < 1 ? '<1m' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'
}

export function ago(t?: number | null): string {
  if (!t) return ''
  const m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60))
  return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'
}

export function hm(t: number): string {
  const d = new Date(t * 1000), now = new Date()
  return (d.toDateString() === now.toDateString() ? '' : p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ') + p(d.getHours()) + ':' + p(d.getMinutes())
}

// transcript timestamps are UTC ("…Z"); show local HH:MM like the terminal and the status bar (#23)
export const hhmm = (ts: string) => { const d = new Date(ts); return isNaN(+d) ? ts.slice(11, 16) : d.toTimeString().slice(0, 5) }
// board.json's "generated" -> HH:MM
export const stamp = (generated: string) => generated.slice(11, 16)
// Chat day separators and outline groups: a transcript timestamp's local day as a key, and as "Mon 11-23"
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const dayKey = (ts?: string) => { const d = new Date(ts || ''); return isNaN(+d) ? '' : d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) }
export const dayLabel = (ts?: string) => { const d = new Date(ts || ''); return isNaN(+d) ? '' : WD[d.getDay()] + ' ' + p(d.getMonth() + 1) + '-' + p(d.getDate()) }

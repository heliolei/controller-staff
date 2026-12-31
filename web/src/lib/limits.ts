// Plan usage per provider (#200), as /api/limits gives it (csb/limits.py): the status-bar strip and its hover card.
export interface LimitWindow { key: string; label: string; pct: number; resets_at: number | null; severity: 'ok' | 'warn' | 'over' }
export interface ProviderLimits {
  id: string; name: string; plan: string | null; windows: LimitWindow[]
  updated: number | null; error: string | null; stale: boolean; source: string | null
}
export interface Limits { providers: ProviderLimits[]; refreshing: boolean }

// time left to a reset, Orca's way: 47m · 13h 52m · 29d 23h (whole units, floored); '' when unknown, 'now' once passed
export function untilReset(resets: number | null | undefined, now = Date.now() / 1000): string {
  if (!resets) return ''
  const m = Math.floor((resets - now) / 60)
  if (m <= 0) return 'now'
  if (m < 60) return m + 'm'
  if (m < 1440) return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'
  return Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h'
}

export const pctText = (n: number) => Math.round(n) + '%'

// the window closest to its limit: the strip's mini bar, and the order of urgency
export const tightest = (p: ProviderLimits): LimitWindow | null =>
  p.windows.reduce<LimitWindow | null>((a, w) => !a || w.pct > a.pct ? w : a, null)

// the soonest reset still ahead: the card's "Resets in …" next to the provider's name
export function soonestReset(p: ProviderLimits, now = Date.now() / 1000): number | null {
  const r = p.windows.map(w => w.resets_at).filter((t): t is number => !!t && t > now)
  return r.length ? Math.min(...r) : null
}

// one provider's text in the strip: "wk 62% · Fable 100%"; a provider with no numbers shows its trouble instead
export function stripText(p: ProviderLimits): string {
  if (!p.windows.length) return p.error ? '—' : '…'
  return p.windows.map(w => w.label + ' ' + pctText(w.pct)).join(' · ')
}


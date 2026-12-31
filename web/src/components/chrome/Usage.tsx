// Plan usage strip (#200), modelled on Orca's status bar: one chip per provider at the right end of the workspace status
// bar, Overview and session tabs alike, not on Home ("Claude ▬ wk 62% · Fable 100%  Codex ▬ 30d 0%"), and a card with every window, its bar and its reset when the pointer rests on it (a
// click pins the card; a click elsewhere or Esc lets it go). The numbers come from /api/limits; the server fetches the
// providers at most every 15 min and only while some page asks, and pages ask only while visible (App.tsx wire()).
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/cn'
import { ago } from '@/lib/time'
import { type Limits, type LimitWindow, type ProviderLimits, pctText, soonestReset, stripText, tightest, untilReset } from '@/lib/limits'

export const useLimits = create<{ data: Limits | null, busy: boolean }>(() => ({ data: null, busy: false }))

let follow: ReturnType<typeof setTimeout> | undefined, follows = 0
// force: the card's refresh button (the server keeps a 1 min floor and honours a provider's cool-down)
export async function loadLimits(force = false) {
  if (force) useLimits.setState({ busy: true })
  // not getJ: that one leaves a non-OK body unread (#112), and an older server answers this URL with a 404 every minute
  let d: Limits | null = null
  try { const r = await fetch('/api/limits' + (force ? '?force=1' : ''), { cache: 'no-store' }), b = await r.json().catch(() => null)
    d = r.ok && b && Array.isArray(b.providers) ? b : null } catch { d = null }
  useLimits.setState(s => ({ data: d ?? s.data, busy: false }))
  // a fetch the server started is still running: ask again shortly (a few times), instead of waiting for the next minute
  clearTimeout(follow)
  if (d?.refreshing && follows < 12) { follows++; follow = setTimeout(() => loadLimits(), 2500) } else follows = 0
}

const BAR: Record<LimitWindow['severity'], string> = { ok: 'bg-mute', warn: 'bg-u-warn', over: 'bg-u-over' }
const NUM: Record<LimitWindow['severity'], string> = { ok: '', warn: 'text-u-warn', over: 'text-u-over' }

function Bar({ w, wide }: { w: LimitWindow, wide?: boolean }) {
  return <span className={cn('relative inline-block shrink-0 overflow-hidden rounded-full bg-line', wide ? 'h-1.5 flex-1' : 'h-1 w-8')}>
    <span className={cn('absolute inset-y-0 left-0 rounded-full', BAR[w.severity])} style={{ width: Math.max(2, Math.min(100, w.pct)) + '%' }} /></span>
}

function Chip({ p }: { p: ProviderLimits }) {
  const t = tightest(p)
  return <span data-usage={p.id} className="flex items-center gap-1.5 whitespace-nowrap">
    {p.error && !p.windows.length && <AlertTriangle size={12} className="text-warn" />}
    <span className="text-mute">{p.name}</span>
    {t && <Bar w={t} />}
    <span className="text-fg">{p.windows.length ? p.windows.map((w, i) => <span key={w.key}>{i > 0 && <span className="text-dim"> · </span>}
      <span className="text-mute">{w.label} </span><span className={NUM[w.severity]}>{pctText(w.pct)}</span></span>) : stripText(p)}</span>
    {p.stale && <AlertTriangle size={10} className="text-warn" />}
  </span>
}

function Row({ w }: { w: LimitWindow }) {
  const r = untilReset(w.resets_at)
  return <div className="flex items-center gap-2.5 py-0.5" data-window={w.key}>
    <span className="w-12 shrink-0 truncate text-mute" title={w.label}>{w.label}</span>
    <Bar w={w} wide />
    <span className={cn('w-10 shrink-0 text-right tabular-nums text-fg', NUM[w.severity])}>{pctText(w.pct)}</span>
    <span className="w-16 shrink-0 text-right tabular-nums text-dim" title={w.resets_at ? new Date(w.resets_at * 1000).toLocaleString() : ''}>{r && '↻ ' + r}</span>
  </div>
}

function Provider({ p }: { p: ProviderLimits }) {
  const soon = soonestReset(p)
  return <div className="border-t border-line px-3 py-2 first:border-t-0" data-provider={p.id}>
    <div className="flex items-baseline gap-2">
      <span className="text-body font-semibold text-fg">{p.name}</span>{p.plan && <span className="text-mute">· {p.plan}</span>}
      {soon && <span className="ml-auto text-mute">Resets in {untilReset(soon)}</span>}
    </div>
    <div className="mt-1">{p.windows.map(w => <Row key={w.key} w={w} />)}</div>
    {!p.windows.length && !p.error && <div className="text-dim">Loading…</div>}
    {p.error && <div className="mt-1 flex items-center gap-1.5 text-warn"><AlertTriangle size={12} />{p.error}
      {p.stale && p.updated && <span className="text-dim">· showing numbers from {ago(p.updated)}</span>}</div>}
  </div>
}

function Card({ data, busy }: { data: Limits, busy: boolean }) {
  const upd = Math.max(0, ...data.providers.map(p => p.updated || 0))
  return <div id="usage-card" className="absolute right-0 bottom-full z-[1000] mb-1.5 w-[360px] rounded-md border border-line bg-panel text-meta text-fg shadow-card"
    onClick={e => e.stopPropagation()}>
    <div className="flex items-center gap-2 border-b border-line px-3 py-2">
      <span className="text-body font-semibold">Usage</span>
      {upd > 0 && <span className="text-dim">updated {ago(upd)}</span>}
      <button className="ml-auto cursor-pointer rounded-sm p-1 text-mute hover:bg-hover hover:text-fg" title="Refresh usage now"
        onClick={() => loadLimits(true)}><RefreshCw size={12} className={cn((busy || data.refreshing) && 'animate-spin')} /></button>
    </div>
    {data.providers.length ? data.providers.map(p => <Provider key={p.id} p={p} />) : <div className="px-3 py-2 text-dim">No signed-in provider found</div>}
    <div className="border-t border-line px-3 py-1.5 text-dim">Fetched every 15 min while a board window is visible; the button, at most every 5 min</div>
  </div>
}

export default function UsageStrip({ className }: { className?: string }) {
  const { data, busy } = useLimits()
  const [open, setOpen] = useState(false), [pinned, setPinned] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), root = useRef<HTMLSpanElement>(null)
  const later = (v: boolean, ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(v), ms) }
  useEffect(() => {
    if (!pinned) return
    // a press anywhere outside (capture: a component that stops propagation cannot keep it), Esc, or the focus moving
    // into a terminal (an iframe: its clicks never reach this document, but the window blurs) lets the card go
    const off = () => { setPinned(false); setOpen(false) }
    const press = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) off() }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') off() }
    document.addEventListener('pointerdown', press, true); document.addEventListener('keydown', esc); addEventListener('blur', off)
    return () => { document.removeEventListener('pointerdown', press, true); document.removeEventListener('keydown', esc); removeEventListener('blur', off) }
  }, [pinned])
  useEffect(() => { if (!useLimits.getState().data) loadLimits(); return () => clearTimeout(timer.current) }, [])   // first workspace page opened
  if (!data || !data.providers.length) return null
  // the chips may be cut off on a narrow window (inner span); the card is outside that span so it is never clipped
  return <span id="usage" ref={root} className={cn('relative flex min-w-0 cursor-default items-center text-meta', className)}
    onMouseEnter={() => later(true, 150)} onMouseLeave={() => { if (!pinned) later(false, 250) }}
    onClick={() => { setPinned(!pinned); setOpen(!pinned) }}>
    <span className="flex min-w-0 items-center gap-3 overflow-hidden">{data.providers.map(p => <Chip key={p.id} p={p} />)}</span>
    {(open || pinned) && <Card data={data} busy={busy} />}
  </span>
}

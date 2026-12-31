// The home page's control row: card density Auto (compact only when the page would not fit) · Comfortable · Compact,
// and the theme picker beside it (#110); the session state filter first (#144).
import { useStore } from '@/store'
import type { Density } from '@/store/prefs'
import { cn } from '@/lib/cn'
import ThemeMenu from '../chrome/ThemeMenu'
import { StateFilter } from '../LineState'
import type { LineState } from '@/lib/state'

const OPTS: [Density, string][] = [['auto', 'Auto'], ['comfy', 'Comfortable'], ['compact', 'Compact']]

export default function DensityToggle({ rows }: { rows: LineState[] }) {
  const d = useStore(s => s.homeDensity), set = useStore(s => s.setDensity)
  return (
    <div id="dens" className="mb-6 flex items-center justify-center gap-2.5">
      <StateFilter rows={rows} />
      <span className="inline-flex overflow-hidden rounded-sm border border-line" title="Card density on this page">
        {OPTS.map(([k, n]) => (
          <span key={k} onClick={() => set(k)} className={cn('cursor-pointer px-2 py-px text-meta text-mute', d === k && 'bg-sel font-semibold text-fg')}>{n}</span>
        ))}
      </span>
      <ThemeMenu />
    </div>
  )
}

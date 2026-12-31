// #157: the Overview's "Rule violations" block: what breaks the controller-staff rules in this workspace, each with
// what to do. Read-only, in the Overview only: nothing in the top bar, no colour bar, no notification.
import { useStore } from '@/store'
import { hasReadings, violationsOf } from '@/lib/violations'

const h2 = 'mt-5 mb-2.5 text-meta font-semibold tracking-wider text-dim uppercase'
const box = 'rounded-md border border-line bg-panel px-4 py-3'

export default function Violations({ k }: { k: string }) {
  const w = useStore(s => s.data!.workspaces[k]), h = useStore(s => s.health)
  if (!w || w.other) return null
  const v = violationsOf(w, h), read = hasReadings(w, h)
  return <>
    <h2 id="viol-h" className={h2}>Rule violations · {v.length}</h2>
    <div id="viol" className={box}>
      {v.length ? <ul className="m-0 list-none p-0">
        {v.map((x, i) => <li key={i} className="my-1.5" data-kind={x.kind}>
          <div className="text-fg">{x.scope === 'platform' && <span className="mr-2 rounded-full border border-line px-2 py-px text-meta text-mute">all workspaces</span>}{x.text}</div>
          <div className="text-meta text-dim">{x.fix}</div>
        </li>)}
      </ul> : <span className="text-dim">{read ? 'None found by the last hourly reading' : 'No hourly reading for this workspace; none seen in the session list'}</span>}
    </div>
  </>
}

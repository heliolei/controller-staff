// #212: a session tab whose session is gone (put to sleep, or a plain /exit) shows this instead of ttyd's black
// "[exited] · Press ⏎ to Reconnect": which line, since when, and Wake once the board lists the line as asleep (the
// collector's next round, at once after a Sleep from the board). When a session of that role runs again, pruneTabs
// points the tab at it and the terminal comes back.
import { useEffect, useSyncExternalStore } from 'react'
import { LoaderCircle, Moon } from 'lucide-react'
import { useStore } from '@/store'
import type { Tab } from '@/store/tabs'
import { cn } from '@/lib/cn'
import { wakeMsg } from '@/lib/asleep'
import { onWake, wakeKey, wakeLine, wakeState } from '@/lib/wake'
import { onSleepBusy, sleepBusy, sleepingKey } from '@/lib/sleep'
import type { WakeResult } from '@/lib/api'

const hm = (s: number) => { const d = new Date(s * 1000), z = (n: number) => String(n).padStart(2, '0'); return z(d.getHours()) + ':' + z(d.getMinutes()) }

export default function Ended({ tab, k, shown }: { tab: Tab; k: string; shown: boolean }) {
  const a = useStore(s => tab.role ? s.data?.workspaces[k]?.asleep?.find(x => x.role === tab.role) : undefined)
  const c = useStore(s => tab.role && !a ? s.data?.workspaces[k]?.closed?.find(x => x.role === tab.role) : undefined)   // #214
  const woke = useSyncExternalStore(onWake, wakeState), wk = tab.role ? woke[wakeKey(k, tab.role)] : undefined
  const busy = wk === 'waking', msg = wk && wk !== 'waking' ? wakeMsg(wk as WakeResult) : null
  if (!shown) return null
  const slept = a?.slept, when = hm(slept || Math.floor((tab.ended || Date.now()) / 1000))
  return (
    <div data-ended={tab.role || ''} className="absolute inset-0 flex items-center justify-center bg-bg">{/* #212: bg-bg follows the theme (bg-pane is the terminal's dark in every theme) */}
      <div className="flex max-w-lg flex-col items-center gap-3 px-6 text-center">
        <Moon className="size-6 text-mute" strokeWidth={1.8} />
        <div className="text-body text-fg">
          {slept ? <><b className="font-semibold">{tab.name}</b> is asleep · put to sleep at {when}{a?.by === 'workspace' ? ' with its whole workspace' : a?.by === 'auto' ? ' automatically (idle for days)' : ''}</>
            : <><b className="font-semibold">{tab.name}</b>'s session ended at {when}</>}</div>
        <div className="text-meta text-mute">{a ? 'Its conversation stays on disk; Wake brings the line back here.'
          : c ? 'Its work order is done (' + (c.state.split(/[\s(（]/)[0] || 'done') + '), so it is closed: it leaves the session list once this tab is closed. Start it again here to keep working in it.'
          : 'The board has not seen it end yet; what to do next shows here within half a minute.'}</div>
        <div className="flex gap-2">
          {(a || c) && tab.role && <button data-ended-wake={tab.role} data-ended-kind={a ? 'asleep' : 'closed'} disabled={busy || !!msg?.ok} onClick={() => wakeLine(k, tab.role!)}
            title={c ? 'A clean session in its folder, as a wake of a line whose work order is done' : undefined}
            className={cn('inline-flex items-center gap-1.5 rounded-sm border border-line px-3 py-1 text-body', busy || msg?.ok ? 'text-dim opacity-60' : 'cursor-pointer text-fg hover:border-acc')}>
            {busy && <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.5} />}{busy ? (a ? 'Waking…' : 'Starting…') : a ? 'Wake' : 'Start it again'}</button>}
          <button data-ended-close onClick={() => useStore.getState().closeTab(tab.t)}
            className="cursor-pointer rounded-sm border border-line px-3 py-1 text-body text-mute hover:border-acc hover:text-fg">Close tab</button>
        </div>
        {msg && <div data-ended-msg className={cn('text-meta break-words', msg.ok ? 'text-mute' : 'text-bad')}>{msg.text}{msg.ok ? ' · the terminal comes back once the board sees it' : ''}</div>}
        {msg && !msg.ok && (wk as WakeResult).cmd && <code data-ended-cmd title="Select and copy, then run it in a terminal"
          className="block max-w-full rounded-sm border border-line px-2 py-1 text-left font-mono text-meta break-all text-fg select-all">{(wk as WakeResult).cmd}</code>}
      </div>
    </div>
  )
}

/** #212: from the click on Sleep until line-sleep answers, the line's tab is covered: no key or click reaches its terminal
 *  (Terminal also blurs it and stops its pointer events), so nothing typed there can meet the /exit */
export function SleepVeil({ tab, k, shown }: { tab: Tab; k: string; shown: boolean }) {
  const zz = useSyncExternalStore(onSleepBusy, sleepBusy), on = !!tab.role && !!zz[sleepingKey(k, tab.role)]
  useEffect(() => { if (on) (document.activeElement as HTMLElement | null)?.blur?.() }, [on])   // a focused Chat box would still take keys
  if (!shown || !on) return null
  return (
    <div data-sleep-veil={tab.role} className="absolute inset-0 z-10 flex items-center justify-center bg-bg/85 backdrop-blur-[1px]"
      onMouseDown={e => e.preventDefault()} onKeyDown={e => e.preventDefault()} tabIndex={-1}>
      <div className="flex items-center gap-2.5 rounded-md border border-line bg-panel px-4 py-2.5 text-body text-fg shadow-lg">
        <LoaderCircle className="size-4 animate-spin text-acc" strokeWidth={2.5} /><span>Putting <b className="font-semibold">{tab.name}</b> to sleep…</span></div>
    </div>
  )
}

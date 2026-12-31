// Overview tab: Table (sessions, pending rulings, latest handoff) or Flow (#33), per workspace, not kept over a reload.
import { useState } from 'react'
import { useStore } from '@/store'
import { cn } from '@/lib/cn'
import { mdi } from '@/lib/md'
import type { Guide } from '@/lib/branches'
import { roleName, tableRows } from '@/lib/tabletree'
import { lineState, StateTag, TabIcon } from '../LineState'
import Flow from './Flow'
import Violations from './Violations'
import { ask } from '../chrome/AskDialog'
import { autoFor, autoWhy } from '@/lib/keepawake'

const ovMode: Record<string, 'table' | 'flow'> = {}

// #225: the Sessions table as a tree (lib/tabletree.ts): the sidebar's connectors down the Session cell, one column per
// level, 24 px apart, the elbow meeting the dot.
const GCOL = ['left-4', 'left-10', 'left-16'], GML = ['', 'ml-6', 'ml-12']
function TableGuides({ g }: { g: Guide }) {
  const c = 'pointer-events-none absolute border-dim'
  return <>
    {g.cols.map((m, x) => m === ' ' ? null : [
      <i key={'v' + x} data-guide={m} className={cn(c, 'top-0 border-l', GCOL[x], m === '└' ? 'h-4.5' : 'bottom-0')} />,
      m !== '│' && <i key={'h' + x} className={cn(c, 'top-4.5 w-4 border-t', GCOL[x])} />])}
    {g.stem && <i data-guide="stem" className={cn(c, 'top-6.5 bottom-0 border-l', GCOL[g.cols.length])} />}
  </>
}
const h2 = 'mt-5 mb-2.5 text-meta font-semibold tracking-wider text-dim uppercase'
const box = 'rounded-md border border-line bg-panel px-4 py-3'

// #135: beacon lint of this workspace (hourly, by the head's ws-sweep), matched by root; nothing when there is no reading
function LintBadge({ root }: { root: string }) {
  const r = useStore(s => s.health?.beacon_lint?.by_root?.[root])
  if (!r) return null
  const parts = (['dead', 'over', 'stored_values', 'pending_14d', 'off_layout'] as const).filter(x => (r[x] || 0) > 0).map(x => `${x.replace('_', ' ')} ${r[x]}`)
  const tip = `beacon-lint (${r.name}): ` + Object.entries(r).filter(([x]) => x !== 'name').map(([x, v]) => `${x}=${v}`).join(' · ')
  return <span className="ml-auto rounded-full border border-line px-2 py-px text-meta whitespace-nowrap text-mute" title={tip}>beacon lint {r.level || ''} {parts.length ? parts.join(' · ') : 'clean'}</span>
}

// B264 step 3: the hourly automatic sleep for this workspace, one quiet pill: the mode and the last round ("would sleep
// N" while it only lists names); a click lists who and why. Nothing when there is no reading.
function AutoSleepBadge({ k }: { k: string }) {
  const r = autoFor(useStore(s => s.health?.auto_sleep), k)
  if (!r) return null
  const list = r.mode !== 'on', n = (list ? r.would : r.slept).length
  const word = list ? (n ? `would sleep ${n}` : 'none due') : (n ? `put ${n} to sleep` : 'none due')
  const name = (x: { role: string; name?: string; idle_days?: number }) => (x.name && x.name !== x.role ? `${x.name} (${x.role})` : x.role) + (x.idle_days != null ? ` · idle ${x.idle_days} d` : '')
  const open = () => ask({ title: 'Automatic sleep · ' + (list ? 'list only' : 'on'),
    sub: `Lines idle for ${r.days ?? 3} days or more are put to sleep in the hourly round${list ? '; in list mode nothing is put to sleep, this is who would be' : ''}. Last round ${(r.ts || '').replace('T', ' ').slice(0, 16)}.`,
    body: [...(list ? r.would : r.slept).map(x => (list ? 'would sleep: ' : 'put to sleep: ') + name(x)),
      ...r.skipped.map(x => 'skipped: ' + name(x) + ' — ' + autoWhy(x)), ...r.later.map(x => 'next round: ' + name(x))].concat(n || r.skipped.length || r.later.length ? [] : ['No line here is idle long enough.']),
    note: "Right-click a line → Don't auto-sleep to keep it awake.", go: 'Close', cancel: false })
  return <span data-auto-sleep={r.mode} onClick={open} className="cursor-pointer rounded-full border border-line px-2 py-px text-meta whitespace-nowrap text-mute hover:text-fg"
    title="Automatic sleep: click for the list">auto-sleep {list ? 'list' : 'on'} · {word}</span>
}

// State = short pill ("active 2026-10-15") + muted, clamped note for the rest; full text on hover (#24)
function StCell({ st }: { st: string }) {
  if (!st) return null
  const m = st.match(/^(\S+(?:\s+\d{4}-\d{2}-\d{2})?)\s*[(（]?([\s\S]*?)[)）]?\s*$/), head = m ? m[1] : st, note = m ? m[2].trim() : ''
  const k = head.split(/\s/)[0]
  return <>
    <span className={cn('rounded-full border px-2 py-px text-meta whitespace-nowrap', k === 'active' || k === 'dispatched' ? 'border-ok/40 text-ok' : k === 'delivered' ? 'border-acc/40 text-acc' : 'border-line text-mute')} title={st}>{head}</span>
    {note && <div className="mt-1 line-clamp-2 text-meta leading-normal text-dim" title={st}>{note}</div>}
  </>
}

export default function Overview({ k }: { k: string }) {
  const w = useStore(s => s.data!.workspaces[k])
  const seen = useStore(s => s.seen), seen0 = useStore(s => s.seen0)
  const openLine = useStore(s => s.openLine)
  const [mode, setMode] = useState(ovMode[k] || 'table')
  const pick = (m: 'table' | 'flow') => { ovMode[k] = m; setMode(m) }
  const th = 'border-b border-line bg-fg/3 px-3 py-2 text-left text-meta font-medium text-mute'
  const td = 'border-b border-line px-3 py-2 align-top'
  return (
    <div className={cn('px-8 py-6 text-body', mode === 'flow' && 'flex h-full flex-col')}>
      <div className="mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="fseg inline-flex flex-none overflow-hidden rounded-sm border border-line">
          {(['table', 'flow'] as const).map(m => <span key={m} onClick={() => pick(m)} className={cn('cursor-pointer px-2.5 py-0.5 text-body text-mute select-none hover:text-fg', mode === m && 'bg-sel font-semibold text-fg')}>{m === 'table' ? 'Table' : 'Flow'}</span>)}
        </span>
        {mode === 'flow' && <small className="text-body text-dim">messages between this workspace's sessions, and with sessions elsewhere · click a session to open it, another cluster to open its workspace</small>}
        {w.root && <LintBadge root={w.root} />}
        {w.root && !w.other && <AutoSleepBadge k={k} />}
      </div>
      {mode === 'flow' ? <Flow ws={k} /> : <>
        <h2 className={cn(h2, 'mt-0')}>Sessions</h2>
        {/* #119: the card scrolls sideways when the window is too narrow for every column (was overflow-hidden: at ~1000 px State was cut, Last activity and Directory out of view) */}
        <div className="overflow-x-auto rounded-md border border-line bg-panel">
          <table className="w-full border-collapse">
            <thead><tr><th className={th}>Session</th><th className={th}>Role</th><th className={th}>Work order</th><th className={th}>State</th><th className={th}>Last activity</th><th className={th}>Directory</th></tr></thead>
            <tbody>
              {tableRows(w).map(({ r: { l, i, depth }, g, name, role, path, from }) => {   // #192: controller first, same order as the sidebar and home card; #225: as a tree
                const s = lineState(l, w, seen, seen0)
                return (
                  <tr key={i} data-t={l.target || ''} data-depth={g.cols.length} className={cn('[&:last-child>td]:border-b-0', l.target && 'cursor-pointer hover:bg-hover')}
                    onClick={e => l.target && openLine(l.target, k, l.name, e.ctrlKey || e.metaKey)}
                    onMouseDown={e => { if (e.button === 1) e.preventDefault() }}
                    onAuxClick={e => { if (e.button === 1 && l.target) { e.preventDefault(); openLine(l.target, k, l.name, true) } }}>
                    <td className={td + ' relative font-semibold whitespace-nowrap'} title={l.parent ? l.name + ' · branched from ' + roleName(w, l.parent) + (roleName(w, l.parent) !== l.parent ? ' (' + l.parent + ')' : '') : undefined}>
                      <TableGuides g={g} />
                      <span className={cn('inline-flex items-center gap-2', GML[g.cols.length])} data-row-depth={depth}><TabIcon s={s} dot />
                        <span>{path.length > 0 && <span className="font-normal text-dim">{path.join(' › ')} › </span>}{name}</span><StateTag s={s} quiet /></span>
                      {from && <div className="mt-0.5 ml-4 text-meta font-normal text-dim" data-from>↳ branched from {roleName(w, from)}{w.lines.some(x => x.role === from) ? '' : w.asleep?.some(a => a.role === from) ? ' (asleep)' : ''}</div>}</td>
                    <td className={td + ' text-mute'}>{role}</td>
                    <td className={td + ' max-w-105 min-w-55'}>{l.title ? <div className="line-clamp-3" title={l.title}>{l.title}</div> : <span className="text-dim">—</span>}</td>
                    <td className={td + ' max-w-90 min-w-40'}><StCell st={l.state} /></td>
                    <td className={td + ' whitespace-nowrap text-mute'}>{l.last}</td>
                    <td className={td + ' whitespace-nowrap text-mute'}>{l.cwd}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Violations k={k} />
        <h2 className={h2}>Pending rulings · {w.pending ? w.pending.length : 0}</h2>
        <div className={box}>{w.pending?.length ? <ul className="m-0 list-disc pl-4">{w.pending.map((p, i) => <li key={i} className="my-1 [&_code]:font-mono [&_code]:text-meta" dangerouslySetInnerHTML={{ __html: mdi(p) }} />)}{/* #156: bold and code drawn, not shown as symbols */}</ul> : <span className="text-dim">None</span>}</div>
        <h2 className={h2}>Latest handoff</h2>
        <div className={box}>
          {w.handoff ? <>
            <div className="mb-1.5 font-semibold">{w.handoff.title}<span className="ml-2 text-meta font-normal text-dim">{w.handoff.file}</span></div>
            <pre className="m-0 font-mono text-body whitespace-pre-wrap text-mute">{w.handoff.next.join('\n')}</pre>
          </> : <span className="text-dim">No handoff found</span>}
        </div>
      </>}
    </div>
  )
}

// The session list of a workspace (moved out of Sidebar.tsx for the workspace rail, #223): the Sessions header with its
// state filter, the tree (controller first #40, then a–z #58; a branch line under the session it came from, #161),
// the asleep lines with Wake (#209 #221). The classic left sidebar and the rail layout's right sidebar both show this one.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useStore } from '@/store'
import { ChevronRight, Coffee, GitFork, LoaderCircle, Moon } from 'lucide-react'
import { asleepDays, asleepWork, wakeMsg } from '@/lib/asleep'
import type { WakeResult } from '@/lib/api'
import { onWake, wakeKey, wakeLine, wakeState } from '@/lib/wake'
import { onSleepBusy, sleepBusy, sleepingKey } from '@/lib/sleep'
import { keepAwakeState, keptAwake, onKeepAwake, settleKeepAwake } from '@/lib/keepawake'
import { hm } from '@/lib/time'
import { MINE, matches } from '@/lib/state'
import { cn } from '@/lib/cn'
import { lineName } from '@/lib/names'
import { foldRows, inTree, shortName, shortRole, sidebarRows, treeGuides, type Guide, type Row } from '@/lib/branches'
import type { Asleep } from '@/lib/types'
import { lineState, StateFilter, StateTag, TabIcon, WaitCount } from '../LineState'
import { waitingCount } from '@/lib/waiting'

// #161: the tree's connectors, drawn beside the row (outside its hover / selected background): 1px in --dim (the border colour --line was too faint to see in the dark themes).
// A line row's elbow meets the middle of the row; a small row's meets its first text line (it may wrap when opened).
const COL = ['left-6', 'left-12', 'left-18'], LINE_ML = ['', 'ml-8', 'ml-14'], STOP_PL = ['pl-7', 'pl-13', 'pl-19']
function Guides({ g, small }: { g: Guide; small?: boolean }) {
  const c = 'pointer-events-none absolute border-dim'
  return <>
    {g.cols.map((m, x) => m === ' ' ? null : [
      <i key={'v' + x} data-guide={m} className={cn(c, 'top-0 border-l', COL[x], m === '└' ? (small ? 'h-3' : 'h-1/2') : 'bottom-0')} />,
      m !== '│' && <i key={'h' + x} className={cn(c, 'w-2 border-t', COL[x], small ? 'top-3' : 'top-1/2')} />])}
    {g.stem && <i data-guide="stem" className={cn(c, 'top-1/2 bottom-0 mt-2.5 border-l', COL[g.cols.length])} />}
  </>
}

// B264: a quiet mark on a line that is never put to sleep automatically (its "Don't auto-sleep" is on)
const KeepAwakeMark = () => <span data-keep-awake className="flex flex-none items-center text-dim" title="Don't auto-sleep: this line is never put to sleep automatically"><Coffee className="size-3" strokeWidth={2} /></span>

export default function SessionList({ k }: { k: string }) {
  const W = useStore(s => s.data!.workspaces), w = W[k]
  const curT = useStore(s => s.curT)
  const seen = useStore(s => s.seen), seen0 = useStore(s => s.seen0), filter = useStore(s => s.stateFilter), folds = useStore(s => s.folds)
  const { openLine, toggleFold } = useStore.getState()
  const list = useRef<HTMLDivElement>(null)
  const rows = w.lines.map(l => lineState(l, w, seen, seen0))   // by board.json index
  const [expanded, setExpanded] = useState<Record<string, boolean>>({}), [open, setOpen] = useState<string | null>(null)
  const wokeAll = useSyncExternalStore(onWake, wakeState)   // #210: per line, while waking and its answer (#212: shared with the ended tab)
  const zz = useSyncExternalStore(onSleepBusy, sleepBusy)   // #211: lines being put to sleep
  const ka = useSyncExternalStore(onKeepAwake, keepAwakeState)   // B264: "Don't auto-sleep" toggled here, until board.json says the same
  useEffect(() => { settleKeepAwake(k, [...w.lines, ...(w.asleep || [])]) }, [k, w])
  const wake = (role: string) => wakeLine(k, role)
  // #161: a branch line under the session it came from; a folded session keeps only its own row (the choice is kept per workspace and role)
  const tree = foldRows(sidebarRows(w, expanded), role => !!folds[k + '/' + role], curT ? w.lines.findIndex(l => l.target === curT) : -1)
  // what a folded row still says about the sessions under it: one waits for the user (a dialog, an unread reply, your ruling / review / talk), one runs
  const waits = (i: number) => rows[i].act === 'ask' || rows[i].act === 'reply' || MINE.includes(rows[i].ball)
  const shownLine = (r: Row & { kind: 'line' }) =>   // #144: the session on screen stays listed; so does a folded session with a branch the filter asks for
    matches(rows[r.i], filter) || !!(r.l.target && curT === r.l.target) || !!(r.fold?.folded && r.fold.kids.some(i => matches(rows[i], filter)))
  // a session's "stopped at" and closed branches show with it, or with one of its branches
  const shownTop = new Set(tree.filter((r): r is Row & { kind: 'line' } => r.kind === 'line' && shownLine(r)).map(r => r.top))
  for (const r of tree) if (r.top < 0) shownTop.add(r.top)   // #221: a family whose top is asleep is listed like the asleep lines: always
  const placed = inTree(tree)
  const vis = tree.filter(r => r.kind === 'line' ? shownLine(r) : shownTop.has(r.top)), guides = treeGuides(vis)
  // another session shown: its row in view
  useEffect(() => { list.current?.querySelector('.l.on')?.scrollIntoView({ block: 'nearest' }) }, [curT])

  // #209: a line of this workspace with no session running, greyed, with how long it has slept and where it stopped. #221: in a family it is drawn
  // in the tree (g: its connectors, short: its name under its parent); its title is the session name it had awake, its role beside it
  const zzRow = (a: Asleep, g?: Guide, short?: string) => {
          const d = asleepDays(a), work = asleepWork(a), wk = wokeAll[wakeKey(k, a.role)], busy = wk === 'waking', msg = wk && wk !== 'waking' ? wakeMsg(wk) : null
          const how = a.role !== 'controller' && a.slept && a.sid && !(/^delivered/i.test(a.state) || !a.title) ? 'the conversation it slept in, resumed (its bookmark)' : a.role === 'controller' ? 'a clean session that runs /boot if it wrapped up (its handoff is newer than your last prompt), else its conversation, resumed' : /^delivered/i.test(a.state) || !a.title ? 'a clean session that runs /boot (its last work order is done)' : a.sid ? 'its conversation, resumed (its work order is not done)' : 'a clean session (no conversation of it on disk)'
          return (
            <div key={'z' + a.role} data-asleep={a.role}
              title={zzName(a) + (zzName(a) !== a.role ? ' (' + a.role + ')' : '') + ' · asleep, no session running' + (a.parent ? ' · branched from ' + a.parent : '') + '\n' + a.cwd + (a.last ? ' · last active ' + hm(a.last) : '') + (a.slept ? '\nput to sleep ' + hm(a.slept) + (a.by === 'workspace' ? ' with its whole workspace' : a.by === 'auto' ? ' automatically (idle for days)' : ' by you') : '') + (keptAwake(ka, k, a) ? "\nDon't auto-sleep: on" : '') + (work ? '\nlast work order: ' + work : '')}
              className={cn('zz mx-2 rounded-sm px-2.5 py-1.5 text-body text-dim', g && LINE_ML[g.cols.length])}>
              <div className="flex items-center gap-2">
                {busy ? <LoaderCircle className="size-3.5 flex-none animate-spin" strokeWidth={2.5} /> : <Moon className="size-3.5 flex-none" strokeWidth={2} />}
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5"><span className="truncate">{short ?? zzName(a)}</span>
                    {(short ?? zzName(a)) !== a.role && <span data-zz-role className="flex-none truncate text-meta text-mute">{a.role}</span>}
                    {d !== null && <span className="flex-none text-meta">· {d} d</span>}
                    {a.slept && <span data-slept-by={a.by || ''} className="flex-none truncate text-meta">· {a.by === 'auto' ? 'auto-slept' : 'you put it to sleep'}</span>}
                    {keptAwake(ka, k, a) && <KeepAwakeMark />}</span>
                  {work && <span className="flex min-w-0 gap-1 text-meta text-mute">{/* the state first: the title gives way when the row is short */}
                    {a.title ? <><span className="min-w-0 truncate">{a.title}</span>{a.state && <span className="max-w-40 flex-none truncate">· {a.state}</span>}</> : <span className="truncate">{work}</span>}</span>}
                </span>
                <button data-wake={a.role} disabled={busy || !!msg?.ok} onClick={() => wake(a.role)}
                  title={busy ? 'Waking…' : 'Wake this line: ' + how}
                  className={cn('flex-none rounded-sm border border-line px-1.5 text-meta', busy || msg?.ok ? 'text-dim opacity-60' : 'cursor-pointer text-mute hover:border-acc hover:text-fg')}>{busy ? 'Waking…' : 'Wake'}</button>
              </div>
              {msg && <div data-wake-msg={a.role} title={(wk as WakeResult).lines?.join('\n') || undefined}
                className={cn('mt-1 pl-5.5 text-meta break-words', msg.ok ? 'text-mute' : 'text-bad')}>{msg.text}</div>}
              {msg && !msg.ok && (wk as WakeResult).cmd && <code data-wake-cmd={a.role} title="Select and copy, then run it in a terminal"
                className="mt-1 ml-5.5 block rounded-sm border border-line px-1.5 py-1 font-mono text-meta break-all text-fg select-all">{(wk as WakeResult).cmd}</code>}
            </div>
          )
        }
  const zzName = (a: Asleep) => a.role === 'controller' && (!a.name || a.name === w.shell || a.name === k) ? 'controller' : a.name || a.role

  return (<>
      <div className="flex items-center px-4 pt-3.5 pb-1.5 text-meta tracking-wider text-dim uppercase">Sessions<StateFilter rows={rows} className="ml-auto tracking-normal normal-case" /></div>
      <div ref={list} data-sessions className="sl max-h-1/2 flex-none overflow-auto">
        {vis.map((r, n) => {
          const g = guides[n]
          if (r.kind !== 'line') {
            if (r.kind === 'stopped') return (
              <div key={'s' + n} className="relative"><Guides g={g} small /><div data-branch="stopped" title={'Where this session stopped when a branch left it (' + r.date + ')\n' + r.text}
                className={cn('mx-2 truncate px-2.5 pb-1 text-meta text-mute', STOP_PL[r.depth])}><span className="text-dim">stopped at: </span>{r.text}</div></div>)
            if (r.kind === 'more') return (
              <div key={'m' + n} className="relative"><Guides g={g} small /><div data-branch="more" onClick={() => setExpanded(e => ({ ...e, [r.of]: r.n > 0 }))}
                className="mr-2 ml-8 cursor-pointer rounded-sm py-1 pr-2.5 pl-2.5 text-meta text-dim hover:bg-hover hover:text-mute">{r.n > 0 ? r.n + ' earlier closed · show' : 'show fewer'}</div></div>)
            if (r.kind === 'zz') return <div key={'z' + r.a.role} className="relative"><Guides g={g} />{zzRow(r.a, g, r.depth ? shortName(r.a.name || r.a.role, r.a.parent || r.under) : undefined)}</div>
            const id = r.b.parent + '/' + r.b.role, on = open === id, off = r.kind === 'off'
            return (
              <div key={r.kind + n} className="relative"><Guides g={g} small /><div data-branch={r.kind} onClick={() => setOpen(on ? null : id)}
                title={on ? undefined : r.b.role + ' · branched from ' + r.b.parent + ' on ' + r.b.date + (off ? ' · not closed, no session runs in it' : ' · closed ' + r.b.closed + '\n' + (r.b.result || ''))}
                className="mr-2 ml-8 flex cursor-pointer items-baseline gap-2 rounded-sm py-1 pr-2.5 pl-2.5 text-meta text-dim hover:bg-hover">
                <span className="flex-none">{off ? '○' : '✓'}</span>
                <span className={cn('min-w-0 flex-1', on ? 'break-words' : 'truncate')}>
                  <span className="text-mute">{shortRole(r.b.role, r.b.parent)}</span>{off ? ' · no session' : r.b.result ? ' · ' + r.b.result : ''}</span>
                {!off && <span className="flex-none whitespace-nowrap">{r.b.closed!.slice(5)}</span>}
              </div></div>)
          }
          const { l, i } = r, s = rows[i], nw = waitingCount(w, l.role)
          const from = r.depth ? [...r.path, l.parent || ''].filter(Boolean) : []
          // #202: the branch count shows open or folded; what waits or runs below is told only while folded (open, those rows are on screen)
          const f = r.fold, nk = f ? f.kids.length : 0, fd = !!f?.folded, kw = fd && nk ? f!.kids.filter(waits).length : 0, kr = fd && nk > 0 && f!.kids.some(x => rows[x].act === 'busy')
          return (
            <div key={i} className="relative"><Guides g={g} /><div data-i={i} data-depth={r.depth} title={l.name + '\n' + l.cwd + ' · since ' + l.since + (l.parent ? ' · branched from ' + l.parent : '') + (l.target ? '' : ' · no tmux pane (background process, pid ' + l.pid + ')')}
              onClick={e => l.target && openLine(l.target, k, l.name, e.ctrlKey || e.metaKey)}
              onMouseDown={e => { if (e.button === 1) e.preventDefault() }}
              onAuxClick={e => { if (e.button === 1 && l.target) { e.preventDefault(); openLine(l.target, k, l.name, true) } }}
              className={cn('l relative mx-2 flex items-center gap-2 rounded-sm px-2.5 py-2 text-body', LINE_ML[g.cols.length],
                l.target ? 'cursor-pointer hover:bg-hover' : 'dead text-dim',
                l.target && curT === l.target && 'on bg-sel shadow-[inset_3px_0_0_var(--acc)]')}>
              {f && <span data-fold={f.folded ? 'folded' : 'open'} title={f.folded ? 'Show the branches of this session' : 'Fold the branches of this session'}
                className="absolute inset-y-0 left-0.5 flex w-2.5 cursor-pointer items-center justify-center text-mute hover:text-fg"
                onClick={e => { e.stopPropagation(); toggleFold(k + '/' + l.role) }} onAuxClick={e => e.stopPropagation()}>{/* folds only: the session is not opened */}
                <ChevronRight className={cn('size-3 flex-none', !f.folded && 'rotate-90')} strokeWidth={2.5} /></span>}
              <TabIcon s={s} dot />
              <span className="min-w-0 flex-1 truncate">{/* #130: the full name stays in the tooltip; #161: a branch drops what its place already says */}
                {r.path.length > 0 && <span className="text-dim">{r.path.map((p, x) => shortRole(p, x ? r.path[x - 1] : r.under)).join(' › ')} › </span>}
                {r.depth ? shortName(lineName(l, k, w), from[from.length - 1] || '') : lineName(l, k, w)}</span>
              {l.role && !w.other && keptAwake(ka, k, l) && <KeepAwakeMark />}
              {nw > 0 && s.ball !== 'decide' && <WaitCount n={nw} />}{/* #156: 'your ruling · n' already says it */}
              {nk > 0 && <span data-fold-count={kw ? 'waiting' : fd ? 'folded' : 'open'}
                className={cn('inline-flex flex-none cursor-pointer items-center gap-1 rounded-sm px-1 text-meta hover:bg-hover hover:text-fg', kw ? 'font-semibold text-acc' : fd ? 'text-mute' : 'text-dim')}
                title={nk + ' branch session' + (nk > 1 ? 's' : '') + (fd ? ' folded under this one' : ' under this one') + (kw ? ' · ' + kw + ' wait' + (kw > 1 ? '' : 's') + ' for you' : '') + (kr ? ' · one is running' : '') + (fd ? '\nClick to show them' : '\nClick to fold them')}
                onClick={e => { e.stopPropagation(); toggleFold(k + '/' + l.role) }} onAuxClick={e => e.stopPropagation()}>{/* #202: the count is the fold control too; the session is not opened */}
                {kr && <LoaderCircle className="size-3 animate-spin text-mute" strokeWidth={2.5} />}<GitFork className="size-3 flex-none" strokeWidth={2.5} />{nk}</span>}
              {l.target && l.role && !w.other && (zz[sleepingKey(k, l.role)] || zz[sleepingKey(k, null)]) &&   // #212: Sleep is only in the row's right-click menu (rows are clicked to switch sessions)
                <span data-sleeping={l.role} className="flex-none text-meta text-dim">Sleeping…</span>}
              <StateTag s={s} />
            </div></div>
          )
        })}
        {(w.asleep || []).filter(a => !placed.has(a.role)).map(a => zzRow(a))}{/* #209: the asleep lines not drawn in a family above */}
      </div>
  </>)
}

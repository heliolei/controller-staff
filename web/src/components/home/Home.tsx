// Home: the head tier on top (#31), every other workspace below; density auto / comfy / compact (#56); the workspace list
// detailed (cards) or summary (one line per workspace, #196).
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { lineState } from '../LineState'
import { MINE, matches } from '@/lib/state'
import { waitingCount, waitingTotal } from '@/lib/waiting'
import { summarize, summaryOrder } from '@/lib/summary'
import { sortedLines } from '@/lib/names'
import { bgHint, bgText, isBackground } from '@/lib/background'
import { cn } from '@/lib/cn'
import Logo from '../Logo'
import WorkspaceCard from './WorkspaceCard'
import WorkspaceRow from './WorkspaceRow'
import DensityToggle from './DensityToggle'
import StartPage from './StartPage'
import SetupStatus from './SetupStatus'
import InstallSkills from './InstallSkills'
import NewWorkspace from './NewWorkspace'
import NewSession from './NewSession'
import PendingCard from './PendingCard'
import SkillUpdate from './SkillUpdate'
import { MADE, useCreating } from '@/lib/creating'
import { wsHash } from '@/lib/hash'
import { headWs } from '@/lib/names'
import { getSetup } from '@/lib/api'
import { blockedWhy, emptyHint, showStart, startBlocked } from '@/lib/setup'
import type { Line, Setup } from '@/lib/types'
import type { RowState } from '../LineState'
import type { HomeView } from '@/store/prefs'

// #196: the workspace list's view, a small switch on its header: every session per card, or one line per workspace
const VIEWS: [HomeView, string, string][] = [['detail', 'Detailed', 'Every session of every workspace, as cards'], ['summary', 'Summary', 'One line per workspace: what waits on you, the rest folded']]
function ViewToggle() {
  const v = useStore(s => s.homeView), set = useStore(s => s.setView)
  return (
    <span id="wsview" className="ml-auto inline-flex overflow-hidden rounded-sm border border-line font-normal tracking-normal normal-case">
      {VIEWS.map(([k, n, t]) => <span key={k} title={t} onClick={() => set(k)} className={cn('cursor-pointer px-2 py-px text-meta text-mute hover:text-fg', v === k && 'bg-sel font-semibold text-fg')}>{n}</span>)}
    </span>
  )
}

const OTHER_WS = 'other'

export default function Home() {
  const data = useStore(s => s.data)
  const loadError = useStore(s => s.loadError)
  const seen = useStore(s => s.seen), seen0 = useStore(s => s.seen0)
  const density = useStore(s => s.homeDensity), filter = useStore(s => s.stateFilter), view = useStore(s => s.homeView)
  const fresh = useStore(s => s.health?.up === false && s.health?.ever_seen === false)   // #125/#138
  const ref = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  // #159: with no workspace on the board, ask the server what is installed and registered (again with each board.json)
  const [setup, setSetup] = useState<Setup | null>(null), [installing, setInstalling] = useState(false)
  const [newSess, setNewSess] = useState(false), canAct = !!window.boardShell?.token   // #175: actions need the desktop app's token
  const empty = !!data && Object.keys(data.workspaces).every(k => k === OTHER_WS)
  useEffect(() => { let on = true; if (empty) getSetup().then(v => { if (on && v) setSetup(v) }); return () => { on = false } }, [empty, data])
  // #178: "+ New workspace" follows the start page's rule, so the checks are read with a workspace on the board too: once,
  // and again whenever the window comes back to the front (after signing in in a terminal). No timer.
  useEffect(() => {
    let on = true; const get = () => { getSetup().then(v => { if (on && v) setSetup(v) }) }
    get(); addEventListener('focus', get); return () => { on = false; removeEventListener('focus', get) }
  }, [])
  // #162: the workspace being created. Once its controller is up, read board.json every 3 s (the server collects right
  // after the start) until the workspace is there; then its own card replaces the placeholder, and an open dialog opens it
  const job = useCreating(s => s.job), begin = useCreating(s => s.begin)
  const arrived = !!job?.name && !!data?.workspaces[job.name]
  // home-always: a workspace created without starting its controller (Claude Code not signed in): its card says how to
  // start it, so the job ends once the card is there and the dialog is closed; the page is not opened
  useEffect(() => {
    if (job?.step !== 'started' && job?.step !== 'created') return
    if (arrived && job.step === 'created') { if (!job.open) useCreating.getState().dismiss(); return }
    if (arrived) { const open = job.open, name = job.name; useCreating.getState().dismiss(); if (open) location.hash = wsHash(name); return }
    const t = setInterval(() => useStore.getState().load(), 3000); return () => clearInterval(t)
  }, [job?.step, job?.open, arrived])
  const pending = !!job && !job.open && MADE.includes(job.step)
  const first = showStart(data, setup) && !pending, canPick = !!window.boardShell?.pick, why = blockedWhy(setup), noStart = startBlocked(setup), noNew = startBlocked(setup, '+ New session')   // #178, home-always, gate-new-session

  // Auto: lay out comfortable first, go compact only if that overflows the window; decided afresh on render and resize
  useLayoutEffect(() => {
    const fit = () => { if (density === 'auto') { setOverflow(false); requestAnimationFrame(() => setOverflow(document.documentElement.scrollHeight > innerHeight)) } }
    fit(); addEventListener('resize', fit); return () => removeEventListener('resize', fit)
  }, [density, data])
  const dense = density === 'compact' || (density === 'auto' && overflow)

  const W = data?.workspaces ?? {}, HEAD_WS = headWs(data)   // #231
  const shown = (k: string) => filter === 'all' || W[k].lines.some(l => matches(lineState(l, W[k], seen, seen0), filter))   // #144: a card with no session in the chosen state is left out
  const bg = filter === 'all' ? Object.keys(W).sort().filter(k => k !== HEAD_WS && isBackground(W[k])) : []   // #170: unattended workspaces, a band of their own
  const keys = Object.keys(W).sort().filter(k => k === HEAD_WS || !isBackground(W[k])).filter(shown), heads = keys.filter(k => k === HEAD_WS), rest = keys.filter(k => k !== HEAD_WS && k !== OTHER_WS), other = keys.filter(k => k === OTHER_WS)   // #129: outside sessions last
  const all = Object.values(W).flatMap(w => w.lines), rows = Object.values(W).filter(w => !w.background).flatMap(w => w.lines.map(l => lineState(l, w, seen, seen0)))   // #170: nothing in the top counts comes from them
  const nwait = waitingTotal(data)
  // #196: Summary: each workspace's sessions (in the state filter, as on a card) folded into one line; waiting ones first
  const summed = (ks: string[]) => ks.map(k => {
    const w = W[k], rs = sortedLines(w).map(([l]) => [l, lineState(l, w, seen, seen0)] as [Line, RowState]).filter(([, s]) => matches(s, filter))
    return { k, rows: rs, sum: summarize(rs.map(([l, s]) => ({ s, rulings: waitingCount(w, l.role) }))) }
  })
  const sumRest = view === 'summary' ? summaryOrder(summed(rest)) : null
  const rowGrid = 'grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-1.5'
  const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`   // #238: 1 workspace, 2 workspaces
  const nme = rows.filter(r => r.act === 'ask' || MINE.includes(r.ball)).length, nrep = rows.filter(r => r.act === 'reply').length

  return (
    <div id="home" ref={ref} className={cn('mx-auto max-w-[1560px]', dense ? 'px-7 py-4' : 'px-11 py-11')}>
      <div id="drag" />
      <NewWorkspace />
      {newSess && <NewSession onClose={() => setNewSess(false)} />}
      {installing && <InstallSkills onClose={() => { setInstalling(false); getSetup().then(v => { if (v) setSetup(v) }) }} />}
      {/* home-always: the home page shows whatever the machine's checks say; what is not ready is the Setup status bar */}
      <h1 className="m-0 flex items-center justify-center gap-2.5 text-h1 font-semibold tracking-tight">
        <Logo className={dense ? 'size-6' : 'size-8'} />Controller-Staff Board
      </h1>
      {!dense && <div className="mt-1 text-center text-body text-mute">Workspaces, sessions and terminals of your controller-staff workflow · local only</div>}
      <div id="hmeta" className="mt-1 mb-3 text-center text-body text-dim">
        {loadError ? 'Cannot load board.json: ' + loadError : data ? <>
          {count(Object.keys(W).filter(k => k !== OTHER_WS && !(k !== HEAD_WS && isBackground(W[k]))).length, 'workspace')} · {count(all.length, 'session')} · {all.filter(l => l.status === 'busy').length} active{nwait > 0 && <> · <span className="text-acc" title="Items in every workspace's pending rulings">{nwait} ruling{nwait > 1 ? 's' : ''} waiting</span></>}{/* #156 */}
          {nme > 0 && <> · <span className="text-acc">{nme} waiting on you</span></>}{nrep > 0 && <> · <span className="text-acc">{nrep} new repl{nrep > 1 ? 'ies' : 'y'}</span></>} · 127.0.0.1<SkillUpdate fresh={setup?.update} />{/* #163 */}
        </> : 'Loading…'}
      </div>
      <SetupStatus setup={setup} canPick={canPick} onInstall={() => setInstalling(true)} />
      <DensityToggle rows={rows} />
      <div id="cards">
      {filter !== 'all' && keys.length === 0 && <div className="mx-auto mt-10 max-w-[640px] text-center text-body text-dim">No session in this state.</div>}
      {fresh && !first && !pending && <div id="empty-hint" className={cn('mx-auto max-w-[640px] text-center text-body text-dim', dense ? 'mt-6' : 'mt-10')}>{emptyHint(data)}</div>}
      {heads.length > 0 && (
        <section className="flex flex-col items-center">
          <div className="mb-3 flex w-full max-w-[640px] items-center gap-2.5 text-meta font-semibold tracking-widest text-head-accent uppercase before:h-px before:flex-1 before:bg-linear-to-r before:from-transparent before:to-head-accent/45 after:h-px after:flex-1 after:bg-linear-to-r after:from-head-accent/45 after:to-transparent">
            Head<small className="font-normal tracking-normal normal-case text-dim">platform layer shared by all workspaces</small>
          </div>
          <div className={cn('w-full', dense ? 'max-w-[720px]' : 'max-w-[600px]')}>
            {heads.map(k => <WorkspaceCard key={k} k={k} head dense={dense} noStart={noStart} />)}
          </div>
          <div className={cn('w-px bg-linear-to-b from-head-accent/55 to-line', dense ? 'h-3.5' : 'h-7')} />
        </section>
      )}
      {(rest.length > 0 || pending || (empty && !!setup && filter === 'all')) && (
        <section>
          <div className={cn('flex items-baseline gap-2.5 border-b border-line text-meta font-semibold tracking-widest text-mute uppercase', dense ? 'mb-2.5 pb-1' : 'mb-4 pb-2')}>
            Workspaces<small className="font-normal tracking-normal normal-case text-dim">{rest.length} workspace{rest.length === 1 ? '' : 's'}{sumRest && sumRest.waiting.length > 0 && <> · {sumRest.waiting.length} waiting on you</>}</small>
            <ViewToggle />
            {canPick && <button id="new-ws" title={why || 'Turn a folder into a workspace and start its controller'} onClick={begin} disabled={!!why}
              className="cursor-pointer rounded-sm border border-line bg-transparent px-2 py-0.5 text-meta font-normal tracking-normal normal-case text-mute hover:border-acc hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-mute">+ New workspace</button>}
          </div>
          {canPick && why && !first && <p id="new-ws-why" className={cn('m-0 text-body text-bad', dense ? 'mb-2.5' : 'mb-4')}>{why}</p>}{/* #178 */}
          {first && <StartPage setup={setup} canPick={canPick} onCreate={begin} />}
          {sumRest ? <>
            {pending && <div className={cn('mb-1.5', rowGrid)}><PendingCard dense /></div>}
            {sumRest.waiting.length > 0 && <div id="ws-waiting" className={rowGrid}>{sumRest.waiting.map(x => <WorkspaceRow key={x.k} {...x} />)}</div>}
            {sumRest.quiet.length > 0 && <>
              <div className={cn('mb-1.5 text-meta text-dim', sumRest.waiting.length > 0 && 'mt-3')}>Nothing waiting on you · {sumRest.quiet.length}</div>
              <div id="ws-quiet" className={rowGrid}>{sumRest.quiet.map(x => <WorkspaceRow key={x.k} {...x} />)}</div>
            </>}
          </> : <div className={cn('grid', dense ? 'grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3' : 'grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-5')}>
            <PendingCard dense={dense} />
            {rest.map(k => <WorkspaceCard key={k} k={k} dense={dense} noStart={noStart} />)}
          </div>}
        </section>
      )}
      {(other.length > 0 || (canAct && filter === 'all')) && (
        <section className={dense ? 'mt-3' : 'mt-6'}>
          <div className={cn('flex items-baseline gap-2.5 border-b border-line text-meta font-semibold tracking-widest text-mute uppercase', dense ? 'mb-2.5 pb-1' : 'mb-4 pb-2')}>
            Other sessions<small className="font-normal tracking-normal normal-case text-dim">tmux sessions outside every workspace · shown, not managed</small>
            {canAct && <button id="new-sess" disabled={!!noNew} title={noNew || 'Start an empty Claude Code session in a folder you choose'} onClick={() => setNewSess(true)}
              className="ml-auto cursor-pointer rounded-sm border border-line bg-transparent px-2 py-0.5 text-meta font-normal tracking-normal normal-case text-mute hover:border-acc hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-mute">+ New session</button>}
          </div>
          {canAct && noNew && <div id="new-sess-why" className={cn('text-right text-meta text-bad', dense ? '-mt-1.5 mb-2' : '-mt-3 mb-3')}>{noNew}</div>}{/* gate-new-session: as Start controller's line */}
          {view === 'summary'
            ? <div className={rowGrid}>{summed(other).map(x => <WorkspaceRow key={x.k} {...x} />)}</div>
            : <div className={cn('grid', dense ? 'grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3' : 'grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-5')}>
            {other.map(k => <WorkspaceCard key={k} k={k} dense={dense} />)}
          </div>}
        </section>
      )}
      {bg.length > 0 && (
        <section id="background" className={dense ? 'mt-3' : 'mt-6'}>
          <div className={cn('flex items-baseline gap-2.5 border-b border-line text-meta font-semibold tracking-widest text-mute uppercase', dense ? 'mb-1.5 pb-1' : 'mb-2.5 pb-2')}>
            Background<small className="font-normal tracking-normal normal-case text-dim">runs unattended · nothing for you to do</small>
          </div>
          {bg.map(k => {
            const w = W[k], hint = bgHint(w, w.lines.filter(l => lineState(l, w, seen, seen0).act === 'ask').length)
            return <a key={k} href={wsHash(k)} title={w.background?.file ? w.root + '/' + w.background.file : w.root}
              className="flex items-baseline gap-1.5 py-0.5 text-body text-mute no-underline hover:text-fg">
              <span className="truncate">{w.shell || k} · {bgText(w)}</span>{hint && <span className="shrink-0 text-meta text-dim">· {hint}</span>}
            </a>
          })}
        </section>
      )}
      </div>
    </div>
  )
}

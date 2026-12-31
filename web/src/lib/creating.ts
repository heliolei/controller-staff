// #162: the create-workspace flow lives here, not in its dialog, so closing the dialog does not lose it. The dialog
// and the home page's placeholder card both draw this one job; the requests go on whether the dialog is open or not.
import { create } from 'zustand'
import { getSetup, setupAct } from './api'
import { failText, firstRunCard, startBlocked } from './setup'
import type { SetupResult } from './types'

export type Step = 'pick' | 'refused' | 'preview' | 'creating' | 'failed' | 'created' | 'starting' | 'trust' | 'waiting' | 'nostart' | 'started'
export interface Job {
  step: Step; path: string; name: string; pick: string; why: string[]; lines: string[]; plan: SetupResult | null
  busy: boolean; open: boolean; trusted: boolean
  firstRun: 'setup' | 'login' | null; attach: string   // #180
  noStart: string | null   // home-always: why the controller is not started with the workspace (Claude Code missing or not signed in)
}
// from 'creating' on, something is being made in the folder: closing the dialog leaves a card on the home page
export const MADE: Step[] = ['creating', 'failed', 'created', 'starting', 'trust', 'waiting', 'nostart', 'started']
// the placeholder card's line for each step: [what it says, tone]
export const CARD: Partial<Record<Step, [string, 'busy' | 'ask' | 'bad']>> = {
  creating: ['1 of 3 · writing the workflow files (_beacons/, CLAUDE.md)', 'busy'],
  created: ['2 of 3 · created; its controller is not started yet · its card appears here in a moment', 'busy'],
  starting: ['2 of 3 · opening the tmux session, starting Claude Code', 'busy'],
  started: ['3 of 3 · the controller is up; its card appears here in a moment', 'busy'],
  trust: ['Claude Code asks whether to trust this folder · open to answer', 'ask'],
  waiting: ['Claude Code has not shown its prompt yet · open to look', 'ask'],
  nostart: ['Created, but the controller did not start', 'bad'],
  failed: ['Not created', 'bad'],
}

// the line a job shows, on its placeholder or (#188) on the workspace's own card: [text, tone]
export const jobLine = (j: Job): [string, 'busy' | 'ask' | 'bad'] | undefined => {
  const c = CARD[j.step]; return c && [j.step === 'waiting' && j.firstRun ? firstRunCard(j.firstRun) : c[0], c[1]]
}

const blank: Job = { step: 'pick', path: '', name: '', pick: '', why: [], lines: [], plan: null, busy: false, open: true, trusted: false, firstRun: null, attach: '', noStart: null }
interface S {
  job: Job | null
  begin: () => void; close: () => void; reopen: () => void; dismiss: () => void
  choose: () => Promise<void>; confirm: () => Promise<void>; startAgain: (trust?: boolean) => Promise<void>
}
let going = false   // one request at a time: the second click of a double click does nothing
const once = (f: () => Promise<void>) => async () => { if (going) return; going = true; try { await f() } finally { going = false } }

export const useCreating = create<S>()((set, get) => {
  const put = (p: Partial<Job>) => set(s => (s.job ? { job: { ...s.job, ...p } } : {}))
  const start = async () => {
    const j = get().job; if (!j) return
    put({ step: 'starting', busy: true })
    const r = await setupAct('start-controller', j.pick, j.trusted)
    put({ busy: false, lines: r.lines || [], firstRun: r.first_run || null, attach: r.attach || '' })
    if (!r.ran) return put({ why: [r.reason || 'no answer'], step: 'nostart' })
    put({ step: r.stage === 'trust' ? 'trust' : r.stage === 'started' ? 'started' : 'waiting' })
  }
  return {
    job: null,
    // one workspace at a time: while one is on its way, New workspace opens its dialog again
    begin: () => { const j = get().job; if (j && MADE.includes(j.step) && !['failed', 'nostart', 'created'].includes(j.step)) return get().reopen(); set({ job: { ...blank } }); get().choose() },
    // the dialog's Close / Cancel / Not now: before anything was made it ends the job (not while the folder dialog or the
    // preview request is out); afterwards the dialog only hides and the job goes on, shown by the card on the home page
    close: () => { const j = get().job; if (!j) return; if (!MADE.includes(j.step)) { if (!j.busy) set({ job: null }); return } put({ open: false }) },
    reopen: () => put({ open: true }),
    dismiss: () => set({ job: null }),
    choose: once(async () => {
      put({ busy: true, step: 'pick' })
      const p = await window.boardShell!.pick!().catch(e => ({ error: String(e) }) as { error: string; canceled?: boolean; refused?: string; pick?: string; path?: string })
      put({ busy: false })
      if (p.canceled) return set({ job: null })
      put({ path: p.path || '' })
      if (p.error || p.refused || !p.pick) return put({ why: [p.error || p.refused || 'no answer'], step: 'refused' })
      put({ pick: p.pick, busy: true })
      const [r, s] = await Promise.all([setupAct('create-workspace', p.pick), getSetup()])   // home-always: the preview says whether the controller starts too
      put({ busy: false, noStart: startBlocked(s) })
      if (!r.ran || !r.ok) return put({ why: failText(r), step: 'refused' })
      put({ name: r.name || '', plan: r, step: 'preview' })
    }),
    confirm: once(async () => {
      const j = get().job; if (!j) return
      put({ step: 'creating', busy: true })
      const r = await setupAct('create-workspace', j.pick, true)
      put({ busy: false })
      if (!r.ran || !r.ok) return put({ why: failText(r), step: 'failed' })
      const no = startBlocked(await getSetup())   // home-always: read again (signed in meanwhile?); without Claude Code the workspace is made, its controller waits
      if (no) return put({ noStart: no, step: 'created' })
      await start()
    }),
    startAgain: (trust = false) => once(async () => { if (trust) put({ trusted: true }); await start() })(),
  }
})

// #211: put a live line, or a whole workspace, to sleep. Everything is the workspace's own line-sleep (controller-staff
// v4.90): its guards, its bookmark, its /exit. This file only asks it (preview = --dry-run first), shows what it
// answered and asks the user where it says so: a line with background work or an open order is slept only after the
// user saw why it might not, a whole workspace only after the user saw which lines will sleep and which stay awake.
import { sleepAct, type SleepResult, type SleepRow } from './api'
import { ask } from '../components/chrome/AskDialog'
import type { Workspace } from './types'
import { sleepReason, sleepWarning } from './sleepReason'
import { useStore } from '@/store'

/** roles being put to sleep right now, per workspace ('*' = the whole workspace); the sidebar shows "Sleeping…" */
let busy: Record<string, true> = {}
const subs = new Set<() => void>()
const set = (k: string, on: boolean) => { busy = { ...busy }; if (on) busy[k] = true; else delete busy[k]; subs.forEach(f => f()) }
export const sleepBusy = () => busy
export const onSleepBusy = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const sleepingKey = (ws: string, role: string | null) => ws + '/' + (role || '*')

/** why Sleep is greyed for this workspace, or null when it can be offered. #220: a light workspace (no line-sleep link of
 *  its own) runs the skill's current release, so only a workspace pinned to an old release, or a skill without line-sleep,
 *  is greyed, and the words say who does what */
export const sleepOff = (w: Workspace | undefined) =>
  !w || w.other ? 'not a controller-staff workspace'
    : w.can_sleep !== false ? null
    : w.sleep_pin ? 'pinned to ' + w.sleep_pin + ', which has no line-sleep: upgrade the workspace from head'
    : "the controller-staff skill has no line-sleep: update the skill"
/** #220: why Sleep is greyed for this line, or null: the workspace's reason, or a session the skill's roster does not
 *  know as a line (not the root, not in roles.tsv, no beacon folder), which line-sleep cannot find */
export const sleepOffLine = (w: Workspace | undefined, l: { unreg?: boolean }) =>
  sleepOff(w) || (l.unreg ? 'not a registered line' : null)

const RESULT: Record<string, string> = { slept: 'asleep', 'would-sleep': 'will sleep', skipped: 'stays awake', refused: 'not put to sleep', failed: 'not put to sleep',
  partial: 'session ended, its tmux pane is still there', confirm: 'asks first' }
const rowText = (r: SleepRow) => r.role + (r.name ? ' (' + r.name + ')' : '') + ' · ' + (RESULT[r.result] || r.result) + (r.reason ? ': ' + sleepReason(r.code, r.reason, r.why) : '')   // #212: the reason in English
const failed = (r: SleepResult) => !r.ran ? r.reason || 'no answer' : null

/** one line: preview, then sleep (after a confirmation only when line-sleep asks for one) */
export async function sleepLine(ws: string, role: string, name: string) {
  const k = sleepingKey(ws, role); if (busy[k]) return
  set(k, true)
  try {
    let r = await sleepAct(ws, role, 'preview'), why = failed(r)
    if (why) { set(k, false); await ask({ title: 'Sleep · ' + name, body: [why], go: 'Close', cancel: false }); return }   // #212: the cover goes before the answer shows
    const p = r.results?.[0]
    if (!p) return
    const kin = (r.results || []).slice(1)   // #221: its branch lines, when it has awake ones (line-sleep v4.99 lists them after it)
    if (p.result === 'refused' || p.result === 'skipped') { set(k, false)
      await ask({ title: 'Not put to sleep · ' + name, body: [sleepReason(p.code, p.reason, p.why)], pre: p.why === 'family-blocked' ? kin.map(rowText).join('\n') : undefined,
        note: 'Nothing was changed.', go: 'Close', cancel: false }); return }
    let step: 'sleep' | 'confirmed' = 'sleep'
    if (p.result === 'confirm' && p.why === 'branches-awake') {   // #221: a parent sleeps with its branch lines, never alone
      const more = p.warnings.slice(1).map((x, i) => { const m = x.match(/^([^:：]+)[:：](.*)$/); return '· ' + (m ? m[1] + ': ' + sleepWarning(m[2], p.warn_codes?.[i + 1]) : sleepWarning(x, p.warn_codes?.[i + 1])) })
      const ok = await ask({ title: 'Sleep · ' + name + ' with its ' + kin.length + ' branch line' + (kin.length > 1 ? 's' : '') + '?',
        sub: 'A line and its branch lines sleep together. These branch lines are awake; they sleep first, then ' + name + ':',
        pre: [...kin.map(x => '· ' + x.role + (x.name ? ' (' + x.name + ')' : '')), ...(more.length ? ['', ...more] : [])].join('\n'),
        note: 'Each session ends; its conversation stays on disk and Wake brings it back (Wake on ' + name + ' does not wake its branches). If one of them cannot sleep right now, none does.',
        go: 'Sleep all ' + (kin.length + 1) })
      if (!ok) return
      step = 'confirmed'
    } else if (p.result === 'confirm') {
      const ok = await ask({ title: 'Sleep · ' + name + '?', sub: 'This line has work that ends or waits when it sleeps:', pre: p.warnings.map((x, i) => '· ' + sleepWarning(x, p.warn_codes?.[i])).join('\n'),
        note: 'Sleeping ends its session (its conversation stays on disk and Wake resumes it). Background work stops with it.', go: 'Sleep anyway' })
      if (!ok) return
      step = 'confirmed'
    }
    r = await sleepAct(ws, role, step); why = failed(r)
    const d = r.results?.[0], all = r.results || []
    const done = all.filter(x => x.result === 'slept')
    if (done.length) useStore.getState().markSlept(ws, done, 'manual')   // #212: the row turns asleep now, not at the next collection (#221: its branch lines too)
    set(k, false)
    if (why || !d || d.result !== 'slept')
      await ask({ title: 'Not put to sleep · ' + name, body: [why || (d ? rowText(d) : 'no answer')], pre: all.length > 1 ? all.slice(1).map(rowText).join('\n') : undefined, go: 'Close', cancel: false })
  } finally { set(k, false) }
}

/** the whole workspace: preview, one confirmation listing what will sleep and what stays awake, then each line's answer */
export async function sleepWorkspace(ws: string, title: string) {
  const k = sleepingKey(ws, null); if (busy[k]) return
  set(k, true)
  try {
    let r = await sleepAct(ws, null, 'preview'), why = failed(r)
    if (why) { await ask({ title: 'Sleep workspace · ' + title, body: [why], go: 'Close', cancel: false }); return }
    const rows = r.results || [], go = rows.filter(x => x.result === 'would-sleep'), stay = rows.filter(x => x.result !== 'would-sleep')
    if (!go.length) {
      await ask({ title: 'Sleep workspace · ' + title, body: [rows.length ? 'No line can sleep right now.' : 'No session is running in this workspace.'],
        pre: stay.map(rowText).join('\n') || undefined, note: 'Nothing was changed.', go: 'Close', cancel: false }); return
    }
    const ok = await ask({ title: 'Sleep workspace · ' + title + '?', sub: go.length + ' line' + (go.length > 1 ? 's' : '') + ' will sleep, the controller last.',
      pre: rows.map(rowText).join('\n'), note: 'Each session ends; its conversation stays on disk and Wake brings it back. A line with a turn running, a draft, background work or an open order stays awake.',
      go: 'Sleep ' + go.length + ' line' + (go.length > 1 ? 's' : '') })
    if (!ok) return
    go.forEach(x => set(sleepingKey(ws, x.role), true))   // #212: those lines' tabs are covered while it runs
    r = await sleepAct(ws, null, 'sleep'); why = failed(r)
    useStore.getState().markSlept(ws, (r.results || []).filter(x => x.result === 'slept'), 'workspace')   // #212
    const n = (r.results || []).filter(x => x.result === 'slept').length
    await ask({ title: 'Sleep workspace · ' + title, sub: why ? undefined : n + ' asleep · ' + ((r.results || []).length - n) + ' awake',
      body: why ? [why] : undefined, pre: (r.results || []).map(rowText).join('\n') || undefined, go: 'Close', cancel: false })
  } finally { set(k, false); Object.keys(busy).filter(x => x.startsWith(ws + '/')).forEach(x => set(x, false)) }
}

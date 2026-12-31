// Restart a session onto the installed Claude Code build, back into the same conversation (#36). The server decides
// (restart.py check): idle, empty input box, no continuation chain, trial workspace only. The button only asks; every
// refusal is its tooltip. A running session keeps the build it started on; the bar says so when it is behind (#62).
// While a restart runs the terminal is veiled (#98): no typing between /exit and the relaunch, the steps stay covered.
// The server restarts a session by itself once it has stayed restartable for 2 min, shown or not (#197, restart.py
// auto_sweep); the check's `auto` is the seconds left, shown next to the button. That restart is followed like any
// other started elsewhere (moved).
import { useEffect, useState } from 'react'
import { useStore } from '@/store'
import type { Tab } from '@/store/tabs'
import type { RestartCheck, RestartJob } from '@/lib/types'
import { getJ } from '@/lib/api'
import { versionTag } from '@/lib/restartTag'
import { cn } from '@/lib/cn'
import { ask } from '../chrome/AskDialog'

const S = useStore.getState
const tabOf = (id: string) => S().tabs.find(x => x.id === id)
const patch = (id: string, p: Partial<Tab>) => S().patchTab(id, p)
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function checkRestart(tb: Tab | undefined) {
  if (!tb || !tb.t || tb.rsBusy || tb.pid == null) return
  const mv = S().moved[tb.pid]; if (mv && !mv.done) { followJob(tb.id, mv.jid); return }   // started elsewhere or before a reload
  let rs: RestartCheck | null = null
  try { rs = await getJ('/api/restart?target=' + encodeURIComponent(tb.t) + '&pid=' + tb.pid) } catch { rs = null }
  if (rs?.moving) { followJob(tb.id, rs.moving); return }          // #197: the server's automatic restart of this session
  if (tabOf(tb.id)) patch(tb.id, { rs })
}

// the server says ok once the new process holds the conversation, before it has drawn its prompt (#98)
async function untilReady(id: string) {
  const t0 = Date.now()
  while (Date.now() - t0 < 20e3 && tabOf(id)) {
    let j: { ready?: boolean } | null = null; try { j = await getJ('/api/ready?target=' + encodeURIComponent(tabOf(id)!.t)) } catch { /* retry */ }
    if (!j) { await wait(1500); return }   // a server without /api/ready: a fixed wait
    if (j.ready) return
    await wait(500)
  }
}

async function doRestart(id: string) {
  const tb = tabOf(id), r = tb?.rs; if (!tb || !r || !r.ok || tb.rsBusy) return
  if (!await ask({ title: 'Restart "' + tb.name + '"?', sub: 'Claude Code ' + r.version + ' → ' + r.latest, go: 'Restart',
    body: [r.chain
      ? 'This session runs in the background (job ' + r.chain + ') and the pane only shows it. The board stops the background session (claude stop, which keeps its conversation), lets the pane\'s frontend close, copies the transcript, '
        + 'then resumes the SAME conversation in this pane as an ordinary session and checks it.'
      : 'The board types /exit into the session, waits for it to exit by itself, copies its transcript, then resumes the SAME conversation in the same pane and checks it.'],
    note: 'It only goes ahead if the session is idle, runs no tool or background task, and its input box is empty. Don\'t type into it until it is back.' })) return
  const t = tabOf(id); if (!t || t.rsBusy) return   // the page kept running while the dialog was open
  patch(id, { rsBusy: true, hold: true, rsMsg: { cls: 'run', text: '↻ Restarting…' }, veilT0: Date.now() })
  try {
    const q = await fetch('/api/restart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: t.t, pid: t.pid }) })
    const a = await q.json(); if (!q.ok) throw new Error(a.error || ('HTTP ' + q.status)); patch(id, { rsBusy: false }); followJob(id, a.job)
  } catch (e) { patch(id, { rsBusy: false, hold: false, veilT0: null, rsMsg: { cls: 'bad', text: '✗ Not restarted', title: String((e as Error).message || e) + '\n\nNothing was changed. Click to dismiss.' } }) }
}

async function followJob(id: string, jid: string) {
  const tb = tabOf(id); if (!tb || tb.rsBusy) return
  patch(id, { rsBusy: true, hold: true, veilT0: tb.veilT0 || Date.now() })
  let j: RestartJob | null = null, misses = 0; const t0 = Date.now()
  for (;;) { await wait(1000)
    if (!tabOf(id)) return                                         // tab closed by the user
    try { j = await getJ('/api/restart?job=' + encodeURIComponent(jid)) } catch { j = null }
    if (!j) { if (++misses < 20) continue; break }
    misses = 0
    if (j.log && j.log.length) patch(id, { rsMsg: { cls: 'run', text: '↻ ' + j.log[j.log.length - 1], title: j.log.join('\n') } })
    if (j.done || Date.now() - t0 > 15 * 60e3) break }
  const res = (j && j.result) || { ok: false, error: j ? 'still running after 15 min: look at the pane' : 'lost track of the restart job (server restarted?): look at the pane' }
  const logt = ((j && j.log) || []).join('\n'), newpid = res.newpid || (j && j.newpid)
  if (newpid) { patch(id, { pid: newpid }); S().saveTabs() }
  if (res.ok) { patch(id, { rsMsg: { cls: 'run', text: '↻ Waiting for the session to draw its prompt', title: logt } }); await untilReady(id) }
  if (res.ok) patch(id, { rsMsg: { cls: 'ok', text: '✓ Restarted on ' + res.version, title: logt + '\nTranscript copy: ' + res.backup } })
  else { const d = (res.error || '') + (res.resume ? '\n\n' + res.resume : '') + (res.rollback ? '\nRollback: ' + res.rollback : '') + (res.backup ? '\nTranscript copy: ' + res.backup : '') + (logt ? '\n\n' + logt : '')
    patch(id, { rsMsg: { cls: 'bad', text: '✗ Restart failed — click for details', title: d, detail: d } }) }
  await S().load()                                                 // board.json and MOVED already list the new pid
  patch(id, { rsBusy: false, veilT0: null, ...(res.ok ? { hold: false } : {}) })   // a failure keeps the tab (and its details) until dismissed
  if (res.ok) setTimeout(() => { const t = tabOf(id); if (t && t.rsMsg && t.rsMsg.cls === 'ok') { patch(id, { rsMsg: null }); checkRestart(tabOf(id)) } }, 10000)
}

const rsb = 'rsb max-w-[46ch] truncate rounded-sm border px-2 text-meta whitespace-nowrap'
const tagC = 'rounded-full border px-1.5 text-meta'

// the bar's #rs: the build tag and the restart button, or the restart's progress
export function RestartButton() {
  const tb = useStore(s => s.tabs.find(x => x.t === s.curT))
  if (!tb) return <span id="rs" />
  const m = tb.rsMsg, r = tb.rs
  if (m) return <span id="rs" className="inline-flex items-center gap-1.5">
    <span className={cn(rsb, m.cls === 'run' && 'cursor-progress border-line text-fg', m.cls === 'ok' && 'border-ok text-ok', m.cls === 'bad' && 'cursor-pointer border-acc text-acc')} title={m.title || ''}
      onClick={m.cls === 'bad' ? async () => { if (m.detail) await ask({ title: 'Restart of "' + tb.name + '" failed', pre: m.detail, go: 'OK', cancel: false })   // #63
        patch(tb.id, { rsMsg: null, hold: false }); checkRestart(tabOf(tb.id)) } : undefined}>{m.text}</span></span>
  const tag = versionTag(r)   // #147: none when the session runs the installed build
  if (!r || !tag) return <span id="rs" />
  const ver = <span className={cn(tagC, tag.behind ? 'border-u-ok text-u-ok' : 'border-line text-mute')} title={tag.title}>{tag.text}</span>
  if (r.version === r.latest || r.scope === false) return <span id="rs" className="inline-flex items-center gap-1.5">{ver}</span>
  const left = r.ok && typeof r.auto === 'number' ? r.auto : null   // #197: seconds, as of the last 5 s check
  return <span id="rs" className="inline-flex items-center gap-1.5">
    <span className={cn(rsb, r.ok ? 'cursor-pointer border-acc text-fg hover:bg-acc hover:text-white' : 'cursor-not-allowed border-line text-dim')} onClick={r.ok ? () => doRestart(tb.id) : undefined}
      title={r.ok ? (r.chain ? 'Stop the background session (job ' + r.chain + ') and resume its conversation in this pane, on Claude Code ' + r.latest + '. ' : 'Exit this session and resume the same conversation on Claude Code ' + r.latest + ', in the same pane. ') + 'Its transcript is copied first; nothing is killed.' : 'Cannot restart now: ' + r.reason}>
      ↻ Restart on {r.latest}</span>{left != null && <span className="text-meta text-dim" title="The board restarts every session by itself, shown or not, once it has stayed idle with an empty input box for 2 min; typing or a running tool starts the count again">auto in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>}{!r.ok && r.reason && <span className="max-w-[60ch] truncate text-meta text-dim" title={r.reason}>{r.reason.length > 60 ? r.reason.slice(0, 59) + '…' : r.reason}</span>}{ver}</span>
}

// the opaque cover over a restarting terminal; per tab, so switching away and back keeps it
export function Veil({ tab }: { tab: Tab }) {
  const shown = useStore(s => s.curT === tab.t && tab.mode === 'term')
  const [, tick] = useState(0)
  useEffect(() => { if (!tab.veilT0) return; const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t) }, [tab.veilT0])
  if (!tab.veilT0) return null
  const s = Math.floor((Date.now() - tab.veilT0) / 1000)
  return (
    <div className="absolute inset-0 z-3 flex flex-col items-center justify-center gap-2 bg-pane p-4 text-center text-veil-fg" hidden={!shown}>
      <div className="size-5.5 animate-spin rounded-full border-2 border-veil-fg/20 border-t-acc" />
      <b className="text-title font-semibold">Restarting {tab.name}…</b>
      <div className="max-w-160 text-body text-veil-fg/65">{((tab.rsMsg && tab.rsMsg.text) || '').replace(/^↻ /, '')}</div>
      <div className="font-mono text-meta text-veil-fg/50">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</div>
    </div>
  )
}

// checks the shown tab on every switch and every 5 s
export function RestartFlow() {
  const cur = useStore(s => s.tabs.find(x => x.t === s.curT)?.id)
  useEffect(() => {
    checkRestart(cur ? tabOf(cur) : undefined)
    const t = setInterval(() => { const s = S(), tb = s.tabs.find(x => x.t === s.curT); if (tb && s.curWs && !document.hidden) checkRestart(tb) }, 5000)
    return () => clearInterval(t)
  }, [cur])
  return null
}

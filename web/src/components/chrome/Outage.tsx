// Board alerts. Red (#54): the main tmux server is down, or an outage was recorded and the lines not restored; two failed
// polls in a row = the board server itself is gone; #100: errors the board swallowed; #135: a guard changed. Yellow
// (#112 #113 #135): hourly readings (renderer fd, stuck proc, backup).
// #141: no longer a fixed bar at the top of the window (it covered the tabs and the window buttons). Like VS Code: a chip
// in the status bar (<AlertChip/>) that stays while the alert does, and a card at the bottom right (<AlertToast/>).
// Yellow cards hide after 8 s; red ones stay until ×. A card comes back by itself only when the alert *kind* changes
// (not when an hourly age ticks), or when the chip is clicked.
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { useStore } from '@/store'
import { cn } from '@/lib/cn'
import { copyText } from '@/lib/shell'
import { stuckLines } from '@/lib/stuck'
import { ACCEPT_CMD } from '@/lib/violations'
import { serverDown } from '@/lib/outage'

const C = ({ children }: { children: string }) => <code className="rounded-sm bg-black/25 px-1.5 font-medium">{children}</code>

// #148: one command of an advice, in order, with its own Copy button
function CopyCmd({ n, cmd }: { n: number, cmd: string }) {
  const [copied, setCopied] = useState(false)
  return <span className="mt-1 flex items-baseline gap-1.5">{n > 0 && <span className="text-meta text-mute">{n}.</span>}<C>{cmd}</C>
    <button className="cursor-pointer rounded-sm border border-line px-1.5 text-meta text-mute hover:bg-hover hover:text-fg"
      onClick={() => { copyText(cmd); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? 'Copied' : 'Copy'}</button></span>
}

// sticky (#148): a yellow card that stays until ×
type Alert = { red: boolean, key: string, short: string, node: React.ReactNode, cmd?: string, sticky?: boolean }

function useAlert(): Alert | null {
  const h = useStore(s => s.health), miss = useStore(s => s.healthMiss), last = useStore(s => s.healthLast)
  const red = (key: string, short: string, node: React.ReactNode, cmd?: string): Alert => ({ red: true, key, short, node, cmd })
  const warn = (key: string, short: string, node: React.ReactNode, cmd?: string): Alert => ({ red: false, key, short, node, cmd })
  // #237 #238: not on a machine without tmux (Setup status says so); the restore sentence only where sessions have run (#125)
  const down = !h && miss >= 2 ? serverDown(last) : null
  const upCmd = (last?.board_cmd || 'board') + ' up'   // B302
  if (!h) return down ? red('server', 'board server down', <>The board server is not responding. Restart it with <C>{upCmd}</C>.{down.restore && <> If sessions were lost, restore them with <C>cs-restore run</C>.</>}</>, upCmd) : null
  // #125: a fresh machine (never any line) gets a plain hint, not an alert. ever_seen undefined = a server older than
  // #125: keep the alert. #138: the hint is drawn by Home, in the page flow under the toolbar.
  if (h.up === false && h.ever_seen === false) return null
  // B302: sessions have run here, but tmux itself is not installed any more: cs-restore cannot help before it is back
  if (h.up === false && h.tmux === 'missing') return red('tmux-missing', 'tmux not found', <>tmux is not installed on this machine, so no Claude line can run. Install it (Debian / Ubuntu: <C>sudo apt install tmux</C>)</>, 'sudo apt install tmux')
  if (h.up === false) return red('tmux', 'tmux down', <>Main tmux server is down: every Claude line in tmux is gone.{h.restore_available !== false && <> In a terminal: <C>cs-restore plan</C>, then <C>cs-restore run</C></>}</>, h.restore_available !== false ? 'cs-restore plan' : undefined)
  if (h.outage) return red('outage ' + h.outage, 'lines not restored', <>Main tmux server stopped ({h.outage.split(' ')[0]}) and the lines were not restored: <C>cs-restore run</C> (or <C>cs-restore ack</C> if handled)</>, 'cs-restore run')
  // #135 (B47): a cs-guard script, link or settings hook differs from the baseline; the board offers no button, a person
  // checks the change and accepts it by hand
  if (h.guard_integrity?.changed) { const it = h.guard_integrity.items, cmd = ACCEPT_CMD
    return red('guard ' + it.map(i => i.path + i.status).join(','), 'guard changed', <>Guard changed: {it.slice(0, 3).map(i => `${i.path.split('/').pop()} ${i.status}`).join(', ')}{it.length > 3 ? ` (+${it.length - 3} more)` : ''}. If you made that change, accept it: <C>{cmd}</C> (hourly reading)</>, cmd) }
  if (h.recent_errors && h.recent_errors > 0) { const l = h.last_error || {}
    return red('errors ' + (l.site || ''), 'swallowed errors', <>The board swallowed {h.recent_errors} error{h.recent_errors > 1 ? 's' : ''} recently (last: {l.site || '?'} {l.type || ''}): it may be showing defaults. Details in <C>~/.cache/controller-staff-board/*.log</C></>) }
  if (h.renderer_fd?.warn) return warn('fd', 'renderer fd', <>A board window is near its file limit: renderer fd {h.renderer_fd.max}/1024. Close and reopen that window before it freezes (hourly reading)</>)
  // a process under tmux-claude that stays in D state (or a bfs leftover) blocks hibernate. #148: three lines, who / why /
  // what to do, each command with its own Copy; sticky, since 8 s is too short to read and act on it
  if (h.stuck_procs?.warn) { const p = h.stuck_procs, l = stuckLines(p), row = 'mt-1 flex gap-2', tag = 'w-9 shrink-0 text-meta text-mute'
    return { sticky: true, ...warn(`stuck ${p.session || p.comm} ${p.cause || ''}`, 'stuck proc', <div id="stuck-card">
      <div className="font-semibold">Stuck process (hourly reading)</div>
      <div className={row}><span className={tag}>Who</span><span className="min-w-0">{l.who}</span></div>
      <div className={row}><span className={tag}>Why</span><span className="min-w-0">{l.why}</span></div>
      <div className={row}><span className={tag}>Do</span><span className="min-w-0">{l.todo}
        {l.cmds.map((c, i) => <CopyCmd key={c} n={l.cmds.length > 1 ? i + 1 : 0} cmd={c} />)}</span></div>
    </div>) } }
  // the restic snapshot or the claude-mirror push is over 2 h old, or the hourly reading stopped
  // (#152: a reading taken while the backups catch up after a wake comes with warn false and pending true: nothing shown)
  if (h.claude_backup?.warn) { const b = h.claude_backup, f = (v?: number | null) => v == null ? '?' : `${v}h`, cmd = "systemctl --user list-timers | grep -E 'restic|mirror'"
    return b.stale ? warn('backup-reading', 'backup reading old', <>Backup reading is {b.reading_age_h}h old: the hourly ws-sweep stopped, backup state unknown (<C>notes/health/claude-backup.json</C>)</>)
      : warn('backup ' + (b.mirror_run_ok === false), 'backup stale', <>~/.claude backup stale: restic {f(b.restic_age_h)}, mirror {f(b.mirror_age_h)}{b.mirror_run_ok === false ? ' (last mirror run failed)' : ''}; check <C>{cmd}</C> (hourly reading)</>, cmd) }
  return null
}

// shown: the card is up; shownFor: the alert key it was last brought up for (automatically or by the chip)
const useUi = create<{ shown: boolean, shownFor: string, pinned: boolean }>(() => ({ shown: false, shownFor: '', pinned: false }))

const icon = (red: boolean) => red ? '⊗' : '⚠'

export function AlertChip() {
  const a = useAlert()
  if (!a) return null
  const toggle = () => useUi.setState(s => s.shown ? { shown: false } : { shown: true, shownFor: a.key, pinned: true })
  return <span id="alert-chip" title={a.red ? 'Board alert — click for details' : 'Board warning — click for details'} onClick={toggle}
    className={cn('cursor-pointer rounded-full border px-1.5 text-meta font-semibold whitespace-nowrap', a.red ? 'border-outage bg-outage text-white' : 'border-warn text-warn hover:bg-hover')}>
    {icon(a.red)} {a.short}</span>
}

export function AlertToast() {
  const a = useAlert(), { shown, shownFor, pinned } = useUi()
  const [hover, setHover] = useState(false), [copied, setCopied] = useState(false)
  const key = a?.key ?? ''
  // a new kind of alert brings the card up once by itself; the same alert after × stays in the chip only
  useEffect(() => { if (key && key !== shownFor) useUi.setState({ shown: true, shownFor: key, pinned: false }); if (!key) useUi.setState({ shown: false }) }, [key])
  // yellow and not opened from the chip: hide after 8 s, the timer waits while the pointer is on the card
  useEffect(() => {
    if (!a || a.red || a.sticky || !shown || pinned || hover) return
    const t = setTimeout(() => useUi.setState({ shown: false }), 8000)
    return () => clearTimeout(t)
  }, [key, shown, pinned, hover])
  if (!a || !shown) return null
  return (
    <div id="outage" role="alert" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      className={cn('fixed right-4 bottom-10 z-[1000] flex max-w-[460px] gap-2.5 rounded-md border border-l-4 border-line bg-panel px-3 py-2.5 text-body text-fg shadow-card',
        a.red ? 'border-l-outage' : 'border-l-warn')}>
      <span className={cn('text-title leading-none', a.red ? 'text-bad' : 'text-warn')}>{icon(a.red)}</span>
      <div className="min-w-0 flex-1 break-words [&_code]:bg-hover">
        {a.node}
        {a.cmd && <div className="mt-2"><button className="cursor-pointer rounded-sm border border-line px-2 py-px text-meta text-mute hover:bg-hover hover:text-fg"
          onClick={() => { copyText(a.cmd!); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? 'Copied' : 'Copy command'}</button></div>}
      </div>
      <button title="Hide (the chip in the status bar stays while the alert does)" className="cursor-pointer self-start px-1 text-meta text-mute hover:text-fg"
        onClick={() => useUi.setState({ shown: false })}>✕</button>
    </div>
  )
}

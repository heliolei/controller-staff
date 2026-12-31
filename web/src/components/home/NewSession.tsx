// #175: a one-off Claude Code session outside every workspace. Name (quick-HHMM) and folder (the last one used, first
// time the home folder) -> Start: the server opens tmux session <name> there with an empty `claude` in it, and the board
// switches into it as soon as the collector lists it under Other sessions. The folder box takes a typed or pasted path;
// Choose… only fills it from the system folder dialog (which can create folders). Nothing else: no close button, no
// recovery, no temp folder; the user ends the session with /exit as usual.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { getNewSession, newSessionAct } from '@/lib/api'
import { startedLine } from '@/lib/newsession'
import { cn } from '@/lib/cn'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'

const quick = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `quick-${p(d.getHours())}${p(d.getMinutes())}` }
const WAIT_MS = 20000

export default function NewSession({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(quick), [dir, setDir] = useState(''), [home, setHome] = useState('')
  const [err, setErr] = useState<{ field: 'name' | 'path' | null; text: string } | null>(null)
  const [step, setStep] = useState<'form' | 'starting' | 'waiting'>('form')
  const alive = useRef(true); useEffect(() => () => { alive.current = false }, [])
  // #183: a session that shows only after the wait (a slow first run) still opens: the board's own 30 s refresh is
  // watched while the "not on the board yet" note is up, so the note goes away the moment it is there. No poll of its own.
  const [late, setLate] = useState<{ target: string | null; name: string } | null>(null)
  useEffect(() => {
    if (!late) return
    const hit = () => { const l = startedLine(useStore.getState().data, late.target, late.name); if (l && alive.current) { setLate(null); onClose(); useStore.getState().goLine('other', l) } }
    hit(); return useStore.subscribe(hit)
  }, [late, onClose])
  useEffect(() => { getNewSession().then(v => { if (v && alive.current) { setHome(v.home); setDir(d => d || shortHome(v.dir, v.home)) } }) }, [])
  const shortHome = (p: string, h: string) => (h && (p === h || p.startsWith(h + '/')) ? '~' + p.slice(h.length) : p)
  const choose = async () => {
    const pick = window.boardShell?.pick; if (!pick) return
    const full = dir.startsWith('~') && home ? home + dir.slice(1) : dir
    const p = await pick({ kind: 'session', dir: full }).catch(e => ({ error: String(e) }) as { error: string; path?: string; canceled?: boolean })
    if (!alive.current || p.canceled) return
    if (p.path) { setDir(shortHome(p.path, home)); setErr(null) } else if ('error' in p && p.error) setErr({ field: 'path', text: p.error })
  }
  const start = async () => {
    if (step !== 'form') return
    setErr(null); setLate(null); setStep('starting')
    const r = await newSessionAct(name.trim(), dir.trim())
    if (!alive.current) return
    if (!r.ran) { setStep('form'); setErr({ field: r.field ?? null, text: r.reason || 'not started' }); return }
    setStep('waiting')
    const t0 = Date.now()
    while (alive.current && Date.now() - t0 < WAIT_MS) {
      await useStore.getState().load()
      const l = startedLine(useStore.getState().data, r.target, r.name ?? name.trim())
      if (l) { onClose(); useStore.getState().goLine('other', l); return }
      await new Promise(f => setTimeout(f, 1500))
    }
    if (alive.current) { setStep('form'); setLate({ target: r.target ?? null, name: r.name ?? name.trim() }); setErr({ field: null, text: `The session “${r.name}” was started in tmux but has not appeared on the board yet; this opens it as soon as it shows under Other sessions.` }) }
  }
  const box = (bad: boolean) => cn('h-8 w-full rounded-sm border bg-panel2 px-2 text-body text-fg outline-none focus:border-acc', bad ? 'border-bad' : 'border-line')
  const note = (f: 'name' | 'path' | null) => err && err.field === f && <p className="m-0 mt-1 text-meta text-bad">{err.text}</p>
  return (
    <Dialog open onOpenChange={v => { if (!v && step === 'form') onClose() }}>
      <DialogContent id="newsess" data-step={step} className="w-[min(520px,calc(100%-32px))]">
        <DialogTitle>New session</DialogTitle>
        <DialogDescription>An empty Claude Code session in a tmux session of its own, outside every workspace.</DialogDescription>
        <form onSubmit={e => { e.preventDefault(); start() }}>
          <label className="mb-1 block text-meta text-mute" htmlFor="newsess-name">Name</label>
          <input id="newsess-name" autoFocus value={name} onChange={e => setName(e.target.value)} spellCheck={false} disabled={step !== 'form'} className={box(err?.field === 'name')} />
          {note('name')}
          <label className="mt-3 mb-1 block text-meta text-mute" htmlFor="newsess-dir">Folder</label>
          <div className="flex gap-2">
            <input id="newsess-dir" value={dir} onChange={e => setDir(e.target.value)} spellCheck={false} placeholder="~/some/folder" disabled={step !== 'form'} className={box(err?.field === 'path')} />
            {window.boardShell?.pick && <Button id="newsess-choose" type="button" variant="outline" disabled={step !== 'form'} onClick={choose}>Choose…</Button>}
          </div>
          {note('path')}
          {err && err.field === null && <p className="m-0 mt-3 text-body text-bad">{err.text}</p>}
          {step !== 'form' && <p className="m-0 mt-3 text-body text-mute">{step === 'starting' ? 'Starting Claude Code…' : 'Started; opening it as soon as it is on the board…'}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={step !== 'form'} onClick={onClose}>Cancel</Button>
            <Button id="newsess-go" type="submit" disabled={step !== 'form' || !name.trim() || !dir.trim()}>Start</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

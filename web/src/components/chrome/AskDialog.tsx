// Confirm / message dialog in the board's own look (#63); ask() resolves true on the action button or Enter, false on
// Cancel, Esc or a click outside. One at a time, like confirm(): a second ask while one is open resolves false.
import { useEffect, useState } from 'react'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'

export interface AskOpts { title: string; sub?: string; body?: string[]; pre?: string; note?: string; go?: string; cancel?: false }
type Cur = { o: AskOpts; done: (v: boolean) => void }
let show: ((c: Cur) => void) | null = null, busy = false

export const ask = (o: AskOpts) => new Promise<boolean>(done => {
  if (busy || !show) return done(false)
  busy = true; show({ o, done: v => { busy = false; done(v) } })
})

export default function AskDialog() {
  const [cur, setCur] = useState<Cur | null>(null)
  useEffect(() => { show = setCur; return () => { show = null } }, [])
  const end = (v: boolean) => { cur?.done(v); setCur(null) }
  const o = cur?.o
  return (
    <Dialog open={!!cur} onOpenChange={v => { if (!v) end(false) }}>
      {o && (
        <DialogContent id="ask" aria-describedby={undefined}
          onKeyDown={e => { if (e.key === 'Enter' && (e.target as Element).tagName !== 'BUTTON') { e.preventDefault(); end(true) } }}>
          <DialogTitle>{o.title}</DialogTitle>
          {o.sub && <DialogDescription>{o.sub}</DialogDescription>}
          {(o.body || []).map((p, i) => <p key={i} className="m-0 mb-2.5 text-body leading-relaxed text-fg">{p}</p>)}
          {o.pre && <pre className="m-0 mb-2.5 max-h-[50vh] overflow-auto rounded-sm border border-line bg-panel2 px-3 py-2 font-mono text-body break-words whitespace-pre-wrap text-fg">{o.pre}</pre>}
          {o.note && <div className="mt-1 rounded-r-sm border-l-3 border-u-ok bg-panel2 px-3 py-2 text-body text-mute">{o.note}</div>}
          <div className="mt-4 flex justify-end gap-2">
            {o.cancel !== false && <Button variant="outline" onClick={() => end(false)}>Cancel</Button>}
            <Button autoFocus onClick={() => end(true)}>{o.go || 'OK'}</Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}

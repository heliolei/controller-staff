// #162: the workspace being created, after its dialog was closed: "Creating <name>…" with the step it is at. It turns
// into the workspace's own card as soon as board.json has it; a failure stays here with its reason until dismissed.
// A click opens the dialog again (to answer Claude Code's trust question, to keep waiting, or to read the details).
// #188: once board.json has the workspace (a controller waiting for the user is registered and in tmux already), the
// placeholder goes and its line moves onto the workspace's own card (PendingLine): one card per workspace.
import { LoaderCircle, X } from 'lucide-react'
import { jobLine, useCreating } from '@/lib/creating'
import { pendingOn } from '@/lib/setup'
import { useStore } from '@/store'
import { cn } from '@/lib/cn'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'

export default function PendingCard({ dense }: { dense?: boolean }) {
  const job = useCreating(s => s.job), data = useStore(s => s.data), { reopen, dismiss } = useCreating.getState()
  const c = job && pendingOn(job, data) === 'own' ? jobLine(job) : undefined
  if (!job || !c) return null
  const bad = c[1] === 'bad', name = job.name || job.path.split('/').pop() || 'workspace'
  return (
    <Card id="pending-ws" data-step={job.step} title={job.path} onClick={reopen}
      className={cn('card cursor-pointer border-dashed transition hover:border-acc', bad ? 'border-bad/70' : 'border-acc/70')}>
      <CardHeader className={cn(dense && 'border-t-2 px-3 py-1.5')}>
        <CardTitle className={cn('flex items-center gap-2', dense && 'text-body')}>
          {bad ? <span className="min-w-0 flex-1 truncate">{name}</span> : <span className="min-w-0 flex-1 truncate">Creating {name}…</span>}
          {bad && <button aria-label="Dismiss" title="Dismiss" onClick={e => { e.stopPropagation(); dismiss() }}
            className="cursor-pointer rounded-sm border-0 bg-transparent p-0.5 text-mute hover:text-fg"><X className="size-4" /></button>}
        </CardTitle>
        {!dense && <div className="mt-0.5 truncate text-meta text-mute">{job.path}</div>}
      </CardHeader>
      <CardContent className={cn(dense && 'py-1')}><Line c={c} why={job.why} dense={dense} /></CardContent>
    </Card>
  )
}

// #188: the same line on workspace k's own card, while the job that created k still has something to say
export function PendingLine({ k, dense }: { k: string; dense?: boolean }) {
  const job = useCreating(s => s.job), data = useStore(s => s.data), { reopen, dismiss } = useCreating.getState()
  const c = job && job.name === k && pendingOn(job, data) === 'card' ? jobLine(job) : undefined
  if (!job || !c) return null
  return (
    <div id="pending-ws" data-step={job.step} title="Open the New workspace window" onClick={e => { e.stopPropagation(); reopen() }}
      className={cn('flex cursor-pointer items-start border-b border-fg/4 hover:bg-hover', dense && 'border-b-0')}>
      <div className="min-w-0 flex-1"><Line c={c} why={job.why} dense={dense} /></div>
      {c[1] === 'bad' && <button aria-label="Dismiss" title="Dismiss" onClick={e => { e.stopPropagation(); dismiss() }}
        className="mt-1.5 mr-2 cursor-pointer rounded-sm border-0 bg-transparent p-0.5 text-mute hover:text-fg"><X className="size-4" /></button>}
    </div>
  )
}

function Line({ c: [text, tone], why, dense }: { c: [string, 'busy' | 'ask' | 'bad']; why: string[]; dense?: boolean }) {
  const bad = tone === 'bad'
  return (
    <>
      <div className={cn('flex items-center gap-2 text-body', dense ? 'px-3 py-0.5' : 'px-4 py-1.5')}>
        {tone === 'busy' && <LoaderCircle className="size-3.5 shrink-0 animate-spin text-acc" strokeWidth={2.5} />}
        {tone === 'ask' && <span className="size-2 shrink-0 rounded-full bg-acc" />}
        <span className={cn('min-w-0 flex-1', bad ? 'font-semibold text-bad' : tone === 'ask' ? 'text-acc' : 'text-fg/85')}>{text}</span>
      </div>
      {bad && why.length > 0 && <div className={cn('text-meta break-words whitespace-pre-wrap text-mute', dense ? 'px-3 pb-1' : 'px-4 pb-2')}>{why.join('\n')}</div>}
    </>
  )
}

// #159: from a folder to a controller that asks the first question. choose a folder (the host's native dialog) ->
// preview (promote's dry run: what will be added) -> confirm -> create -> start the controller. Every step shows what
// the script or Claude Code answered; the trust question of Claude Code is shown and answered by the user, never
// by the board on its own. #162: the flow lives in lib/creating.ts; Close only hides this dialog once something is
// being made, and the home page shows a card for it until the workspace's own card arrives.
import { firstRunText, keptLine, planLines } from '@/lib/setup'
import { useCreating, type Step } from '@/lib/creating'
import { cn } from '@/lib/cn'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'

// #238: without Claude Code signed in, step 3 is not part of this run: its own wording, never the current step
const steps = (noStart: boolean) => ['1 · choose a folder', '2 · workspace created', noStart ? '3 · start controller after sign-in' : '3 · controller starts']
const stage = (s: Step) => (s === 'started' ? 3 : ['created', 'starting', 'trust', 'waiting', 'nostart'].includes(s) ? 2 : s === 'creating' ? 1 : 0)
const MAKING: Step[] = ['creating', 'starting', 'started']

export default function NewWorkspace() {
  const job = useCreating(s => s.job), C = useCreating.getState()
  if (!job || !job.open) return null
  const { step, path, why, plan, lines, busy } = job, name = { current: job.name }
  const choose = C.choose, create = C.confirm, start = () => C.startAgain()
  const onClose = C.close
  const closeLabel = MAKING.includes(step) ? 'Close' : ['trust', 'waiting', 'nostart'].includes(step) ? 'Not now' : ['failed', 'created'].includes(step) ? 'Close' : 'Cancel'
  const n = stage(step), ws = name.current
  const pre = (t: string) => <pre className="m-0 mb-2.5 max-h-[40vh] overflow-auto rounded-sm border border-line bg-panel2 px-3 py-2 font-mono text-body break-words whitespace-pre-wrap text-fg">{t}</pre>
  const P = ({ children }: { children: React.ReactNode }) => <p className="m-0 mb-2.5 text-body leading-relaxed text-fg">{children}</p>
  return (
    <Dialog open onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent id="newws" data-step={step} aria-describedby={undefined} className="w-[min(600px,calc(100%-32px))]">
        <DialogTitle>{step === 'preview' ? `Create workspace “${ws}”?` : ws ? `Workspace “${ws}”` : 'New workspace'}</DialogTitle>
        <DialogDescription>{path || 'Choose a folder in the dialog that opened.'}</DialogDescription>
        <div className="mb-3 flex gap-3 text-meta">
          {steps(!!job.noStart).map((s, i) => { const off = !!job.noStart && i === 2
            return <span key={s} data-off={off || undefined} className={cn(off ? 'text-dim' : i < n ? 'text-ok' : i === n ? 'font-semibold text-acc' : 'text-dim')}>{!off && i < n ? '✓ ' : ''}{s}</span> })}
        </div>
        {step === 'pick' && <P>{path ? 'Asking the workflow what it would add to this folder…' : 'Waiting for the folder dialog…'}</P>}
        {step === 'refused' && <><P>This folder cannot become a workspace. Nothing was created.</P>{pre(why.join('\n'))}</>}
        {step === 'preview' && plan && <>
          <P>These will be added to the folder. Nothing that is already there is changed or removed.</P>
          {pre(planLines(plan).join('\n'))}
          {keptLine(plan) && <P>{keptLine(plan)}</P>}
          {job.noStart
            ? <P>The controller is not started now. {job.noStart} Its card on the home page has the button.</P>
            : <P>Then a tmux session “{ws}” is opened in this folder, Claude Code is started in it as the controller, and it asks you what this folder is for.</P>}
        </>}
        {step === 'creating' && <P>Creating the workspace…</P>}
        {MAKING.includes(step) && <p className="m-0 mb-2.5 text-meta text-dim">You can close this window: the home page shows “Creating {ws}…” until the workspace's own card is there.</p>}
        {step === 'failed' && <><P>The workspace was not created.</P>{pre(why.join('\n'))}</>}
        {step === 'created' && <P>The workspace is created; its controller is not started. {job.noStart} Its card on the home page has the button; you can close this window.</P>}
        {step === 'starting' && <P>Starting the controller: opening tmux session “{ws}” and waiting for Claude Code's prompt…</P>}
        {step === 'trust' && <>
          <P>The workspace is created. Claude Code asks whether to trust this folder before it reads it. This is its question, as it stands in the terminal:</P>
          {pre(lines.join('\n'))}
        </>}
        {step === 'waiting' && (job.firstRun
          ? <>{firstRunText(job.firstRun, job.attach).map(t => <P key={t}>{t}</P>)}<P>Its screen right now:</P>{pre(lines.join('\n') || '(empty)')}</>   // #180
          : <><P>Claude Code has not shown its prompt yet. Its screen right now:</P>{pre(lines.join('\n') || '(empty)')}</>)}
        {step === 'nostart' && <><P>The workspace is created, but the controller was not started.</P>{pre(why.join('\n'))}</>}
        {step === 'started' && <P>The controller is running in tmux session “{ws}” and is about to ask what this folder is for. It appears on the board in a few seconds; this window then opens it.</P>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" disabled={busy && !MAKING.includes(step)} onClick={onClose}>{closeLabel}</Button>
          {step === 'refused' && <Button id="newws-go" onClick={choose}>Choose another folder</Button>}
          {step === 'preview' && <Button id="newws-go" autoFocus onClick={create}>{job.noStart ? 'Create workspace' : 'Create workspace and start controller'}</Button>}
          {step === 'trust' && <Button id="newws-go" onClick={() => C.startAgain(true)}>Yes, trust this folder</Button>}
          {(step === 'waiting' || step === 'nostart') && <Button id="newws-go" disabled={busy} onClick={start}>{step === 'waiting' ? 'Keep waiting' : 'Try again'}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

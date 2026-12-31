// #160: install the workflow skills the app carries. The dialog first asks install.sh for its dry run and shows all of
// it (every file that would be added under ~/.claude, every hook that would be registered, what happens to
// settings.json); only "Install" runs it for real. What install.sh answers on a failure is shown as written.
import { useEffect, useRef, useState } from 'react'
import { installAct } from '@/lib/api'
import { installFail, installGroups, installLines, settingsLine } from '@/lib/setup'
import type { SetupResult } from '@/lib/types'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'

type Step = 'asking' | 'refused' | 'preview' | 'installing' | 'failed' | 'done'

export default function InstallSkills({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>('asking')
  const [plan, setPlan] = useState<SetupResult | null>(null), [why, setWhy] = useState<string[]>([])
  const began = useRef(false), going = useRef(false)   // one request at a time: the second click of a double click does nothing
  const once = (f: () => Promise<void>) => async () => { if (going.current) return; going.current = true; try { await f() } finally { going.current = false } }
  const preview = once(async () => {
    setStep('asking')
    const r = await installAct()
    if (!r.ran || !r.ok) { setWhy(installFail(r)); return setStep('refused') }
    setPlan(r); setStep('preview')
  })
  const install = once(async () => {
    setStep('installing')
    const r = await installAct(true)
    if (!r.ran || !r.ok) { setWhy(installFail(r)); return setStep('failed') }
    setStep('done')
  })
  useEffect(() => { if (!began.current) { began.current = true; preview() } }, [])

  const busy = step === 'asking' || step === 'installing', v = plan?.version || ''
  const pre = (t: string, id?: string) => <pre id={id} className="m-0 mb-2.5 max-h-[26vh] overflow-auto rounded-sm border border-line bg-panel2 px-3 py-2 font-mono text-body break-words whitespace-pre-wrap text-fg">{t}</pre>
  const P = ({ children }: { children: React.ReactNode }) => <p className="m-0 mb-2.5 text-body leading-relaxed text-fg">{children}</p>
  return (
    <Dialog open onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent id="instsk" data-step={step} aria-describedby={undefined} className="w-[min(680px,calc(100%-32px))]">
        <DialogTitle>{step === 'done' ? `Workflow skills ${v} installed` : step === 'preview' ? `Install the workflow skills ${v}?` : 'Install the workflow skills'}</DialogTitle>
        <DialogDescription>{plan?.target || '~/.claude'}</DialogDescription>
        {step === 'asking' && <P>Asking the installer what it would change. Nothing is written yet…</P>}
        {step === 'refused' && <><P>The skills cannot be installed from here. Nothing was changed.</P>{pre(why.join('\n'))}</>}
        {step === 'preview' && plan && <>
          <P>This is everything the installer will do. Nothing that is already in ~/.claude is replaced or removed, and nothing is downloaded: the files come with this app.</P>
          <P><b>{(plan.adds || []).length} files are added</b>: {installGroups(plan)}</P>
          {pre(installLines(plan).join('\n'), 'instsk-files')}
          <P><b>{(plan.hooks || []).length} hooks are registered</b> in ~/.claude/settings.json (event, the tool they watch, the command Claude Code runs):</P>
          {pre((plan.hooks || []).join('\n') || '(none)', 'instsk-hooks')}
          <P>{settingsLine(plan)}</P>
        </>}
        {step === 'installing' && <P>Installing…</P>}
        {step === 'failed' && <><P>The skills were not installed.</P>{pre(why.join('\n'))}</>}
        {step === 'done' && <P>The skills are in {plan?.target || '~/.claude'}. Setup status updates when you close this.</P>}
        <div className="mt-4 flex justify-end gap-2">
          {step !== 'done' && <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>}
          {(step === 'refused' || step === 'failed') && <Button id="instsk-go" onClick={preview}>Look again</Button>}
          {step === 'preview' && <Button id="instsk-go" autoFocus onClick={install}>Install</Button>}
          {step === 'done' && <Button id="instsk-go" autoFocus onClick={onClose}>Close</Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

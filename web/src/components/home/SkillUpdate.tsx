// #167: with no newer version carried, the line ends in a quiet "· skills vX" (the installed version) instead.
// #163: the skills the app carries are newer than the installed ones. A solid badge at the end of the home page's
// summary line ("skills vX available"); a click shows what is new (the carried CHANGELOG's headings) with Later /
// Update…; Update… first shows install.sh's own dry run (every file updated, added, removed or kept, hooks,
// settings.json) and runs it only on "Update". The server decides whether there is an offer at all (never over a
// development copy, never when the installed version is not older, …) and refuses a plan that would remove a release.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { getUpdate, updateAct } from '@/lib/api'
import { installFail, quietSkills, settingsLine } from '@/lib/setup'
import type { SetupResult, SkillUpdate as Upd } from '@/lib/types'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'

const EVERY = 10 * 60e3     // ms: asked again at most this often (it reads a few files; with a board.json load at the earliest)
type Step = 'news' | 'asking' | 'refused' | 'preview' | 'updating' | 'failed' | 'done'

// "skills/controller-staff/reference/bin/x" -> "skills/controller-staff" ; counted per folder
export function byFolder(paths: string[]): string {
  const n = new Map<string, number>()
  for (const p of paths) { const k = p.split(' ')[0].split('/').slice(0, 2).join('/'); n.set(k, (n.get(k) || 0) + 1) }
  return [...n].map(([k, v]) => `${k} (${v})`).join(' · ')
}
// the kept files of earlier releases, as "releases/v4.60 (36 files)"
export function keptReleases(paths: string[]): string[] {
  const n = new Map<string, number>()
  for (const p of paths) { const m = p.match(/releases\/(v[0-9][0-9.]*)\//); if (m) n.set(m[1], (n.get(m[1]) || 0) + 1) }
  return [...n].map(([v, c]) => `~/.claude/skills/controller-staff/releases/${v}/  (${c} files)`)
}

export default function SkillUpdate({ fresh }: { fresh?: Upd }) {
  const data = useStore(s => s.data)
  const [upd, setUpd] = useState<Upd | null>(null), [step, setStep] = useState<Step | null>(null)
  const [plan, setPlan] = useState<SetupResult | null>(null), [why, setWhy] = useState<string[]>([])
  const last = useRef(0), going = useRef(false)
  const once = (f: () => Promise<void>) => async () => { if (going.current) return; going.current = true; try { await f() } finally { going.current = false } }
  const ask = () => { last.current = Date.now(); getUpdate().then(u => { if (u) setUpd(u) }) }
  useEffect(() => { if (Date.now() - last.current > EVERY) ask() }, [data])
  // #238: /api/setup carries the same answer; the home page reads it again on focus and after the skills are installed,
  // so "skills vX" is there as soon as they are, not at the next 10-minute ask (or the next start of the app)
  useEffect(() => { if (fresh) { last.current = Date.now(); setUpd(fresh) } }, [fresh])

  const preview = once(async () => {
    setStep('asking')
    const r = await updateAct()
    if (!r.ran || !r.ok) { setWhy(installFail(r)); return setStep('refused') }
    setPlan(r); setStep('preview')
  })
  const apply = once(async () => {
    setStep('updating')
    const r = await updateAct(true)
    if (!r.ran || !r.ok) { setWhy(installFail(r)); return setStep('failed') }
    setStep('done')
  })
  const o = upd?.offer, iv = quietSkills(upd)
  if (!o && !step) return iv ? <span id="skill-ver" title={`Workflow skills ${iv} are installed on this computer`}> · skills {iv}</span> : null   // #167: same size and colour as the line
  const busy = step === 'asking' || step === 'updating', close = () => { if (!busy) { setStep(null); if (step === 'done') ask() } }
  const pre = (t: string, id?: string) => <pre id={id} className="m-0 mb-2.5 max-h-[22vh] overflow-auto rounded-sm border border-line bg-panel2 px-3 py-2 font-mono text-meta break-words whitespace-pre-wrap text-fg">{t}</pre>
  const P = ({ children }: { children: React.ReactNode }) => <p className="m-0 mb-2.5 text-body leading-relaxed text-fg">{children}</p>
  const v = plan?.version || o?.available || '', was = plan?.installed || o?.installed || ''
  const summary = (r: SetupResult) => [
    (r.updates || []).length && `${(r.updates || []).length} updated: ${byFolder(r.updates || [])}`,
    (r.adds || []).length && `${(r.adds || []).length} added: ${byFolder(r.adds || [])}`,
    (r.removes || []).length && `${(r.removes || []).length} removed: ${byFolder(r.removes || [])}`,
  ].filter(Boolean).join('\n') || 'no file changes'
  return <>
    {o && <button id="skill-badge" title={`The app carries the workflow skills ${o.available}; this computer has ${o.installed}. Click for what is new.`}
      onClick={() => setStep('news')}
      className="ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-acc px-2.5 py-0.5 align-[1px] text-meta font-semibold text-white shadow-[0_1px_4px_color-mix(in_srgb,var(--acc)_45%,transparent)] hover:brightness-110">
      <span className="size-1.5 rounded-full bg-white" />skills {o.available} available</button>}
    {step && <Dialog open onOpenChange={x => { if (!x) close() }}>
      <DialogContent id="skupd" data-step={step} aria-describedby={undefined} className="w-[min(680px,calc(100%-32px))]">
        <DialogTitle>{step === 'news' ? `Workflow skills ${v} is available` : step === 'done' ? `Workflow skills updated to ${v}` : `Update workflow skills to ${v}?`}</DialogTitle>
        <DialogDescription>{step === 'news' ? `You have ${was}. The new version came with this app; nothing is downloaded.` : plan?.target || '~/.claude'}</DialogDescription>
        {step === 'news' && o && <>
          <div id="skupd-notes" className="mb-2.5 max-h-[40vh] overflow-auto">
            {o.notes.length ? o.notes.map(n => <div key={n.version} className="mb-2">
              <div className="text-body font-semibold text-fg">{n.version} <span className="font-normal text-mute">· {n.date}</span></div>
              {n.items.length > 0 && <ul className="m-0 mt-0.5 pl-5 text-body leading-relaxed text-fg/90">{n.items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
            </div>) : <P>(The carried change log has no entry for these versions.)</P>}
          </div>
          <p className="m-0 mb-2.5 text-meta leading-relaxed text-mute">Updating changes the skills in ~/.claude and their hooks only. Your workspaces' files are not touched, and each workspace keeps running the version it is on: {was} stays installed, so a workspace can be moved to {v} or back at any time.</p>
        </>}
        {step === 'asking' && <P>Asking the installer what it would change. Nothing is written yet…</P>}
        {step === 'refused' && <><P>The skills cannot be updated from here. Nothing was changed.</P>{pre(why.join('\n'))}</>}
        {step === 'preview' && plan && <>
          <P>This is what will change on this computer:</P>
          {pre(summary(plan), 'skupd-summary')}
          {(plan.keeps || []).length > 0 && <><P>Kept, because workspaces run from it:</P>{pre(keptReleases(plan.keeps || []).join('\n'), 'skupd-kept')}</>}
          <P><b>Hooks</b> in ~/.claude/settings.json: {(plan.hooks || []).length ? `${(plan.hooks || []).length} added` : 'none added or removed'}.</P>
          {(plan.hooks || []).length > 0 && pre((plan.hooks || []).join('\n'))}
          <P>{settingsLine(plan)}</P>
          {(plan.backups || []).length > 0 && <P>{(plan.backups || []).length} file(s) you changed since they were installed are copied to ~/.claude/.cs-install-backup-… first.</P>}
          <p className="m-0 mb-2.5 text-meta leading-relaxed text-mute">Your workspaces' files are not touched by this step. The old version is kept, so you can roll back.</p>
          <details className="mb-2.5 text-meta text-mute"><summary className="cursor-pointer">Every file</summary>
            {pre([...(plan.updates || []).map(p => 'update  ' + p), ...(plan.adds || []).map(p => 'add     ' + p), ...(plan.removes || []).map(p => 'remove  ' + p)].join('\n'), 'skupd-files')}
          </details>
        </>}
        {step === 'updating' && <P>Updating…</P>}
        {step === 'failed' && <><P>The skills were not updated.</P>{pre(why.join('\n'))}</>}
        {step === 'done' && <P>The skills in {plan?.target || '~/.claude'} are now {v}. Your workspaces still run {was}; each one moves to {v} when you upgrade it.</P>}
        <div className="mt-4 flex justify-end gap-2">
          {step === 'news' && <><Button variant="outline" onClick={close}>Later</Button><Button id="skupd-go" autoFocus onClick={preview}>Update…</Button></>}
          {step !== 'news' && step !== 'done' && <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>}
          {(step === 'refused' || step === 'failed') && <Button id="skupd-go" onClick={preview}>Look again</Button>}
          {step === 'preview' && <Button id="skupd-go" autoFocus onClick={apply}>Update</Button>}
          {step === 'done' && <Button id="skupd-go" autoFocus onClick={close}>Close</Button>}
        </div>
      </DialogContent>
    </Dialog>}
  </>
}

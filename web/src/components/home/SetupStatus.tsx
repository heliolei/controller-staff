// home-always: the home page's Setup status bar, under its title: one line per check of this machine that is not ready
// (Claude Code, tmux, the workflow skills; read by the server, #159), saying what is wrong and what to do. Nothing at
// all when every check passes. #160: where the workflow skills are missing and the app carries them, their line offers
// to install them.
import type { Setup } from '@/lib/types'
import { CHECK_NAME, setupIssues } from '@/lib/setup'
import { Button } from '../ui/button'

export default function SetupStatus({ setup, canPick, onInstall }: { setup: Setup | null; canPick: boolean; onInstall: () => void }) {
  const bad = setupIssues(setup)
  if (!bad.length) return null
  return (
    <div id="setup-status" className="mx-auto mb-4 max-w-[640px] rounded-md border border-bad/45 bg-panel text-left">
      <div className="border-b border-line px-4 py-1.5 text-meta font-semibold tracking-widest text-mute uppercase">
        Setup status<small className="ml-2 font-normal tracking-normal normal-case text-dim">not ready on this machine yet · the board works meanwhile</small>
      </div>
      <ul id="start-checks" className="m-0 list-none p-0">
        {bad.map(c => (
          <li key={c.id} data-ok={c.ok} data-check={c.id} className="flex items-baseline gap-3 border-b border-line px-4 py-2 text-body last:border-b-0">
            <span className="w-4 shrink-0 font-semibold text-bad">✕</span>
            <span className="min-w-0 flex-1">
              <span className="text-fg">{CHECK_NAME[c.id] || c.id}</span>
              {c.fix && <span className="mt-0.5 block text-mute">{c.fix}</span>}
              {/* #160: only where the server says the app may install (nothing there yet); otherwise the line just says what is */}
              {c.install && <Button id="start-install" variant="outline" className="mt-2" disabled={!canPick} onClick={onInstall}>Install the workflow skills ({c.install})</Button>}
            </span>
            <span className="shrink-0 text-meta text-dim">{c.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

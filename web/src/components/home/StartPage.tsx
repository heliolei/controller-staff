// #159: the first-workspace panel, shown on the home page while no workspace exists: what a workspace is and the one
// action that leads to a controller. A button that is off says why (#178). home-always: this used to be a start page in
// place of the home page, with the machine's checks in it; the home page now always shows, the checks are its Setup
// status bar (SetupStatus), and creating a workspace no longer waits for Claude Code to be signed in.
import type { Setup } from '@/lib/types'
import { blockedWhy, ready } from '@/lib/setup'
import { cn } from '@/lib/cn'
import { Button } from '../ui/button'

const Box = ({ strong, children }: { strong?: boolean; children: string }) =>
  <span className={cn('rounded-sm border px-2.5 py-1 text-meta', strong ? 'border-acc font-semibold tracking-widest text-acc uppercase' : 'border-line text-mute')}>{children}</span>

export default function StartPage({ setup, canPick, onCreate }: { setup: Setup | null; canPick: boolean; onCreate: () => void }) {
  const ok = ready(setup)
  return (
    <div id="start" className="mx-auto mt-6 mb-6 max-w-[640px] text-center">
      <div className="text-title font-semibold text-fg">Create your first workspace</div>
      <p className="mt-2 mb-6 text-body text-mute">One folder becomes one workspace. Its controller talks to you; it opens staff sessions for the actual work.</p>
      <div className="mb-7 flex flex-col items-center gap-1.5" aria-hidden>
        <Box>You</Box>
        <div className="h-3 w-px bg-line" />
        <Box strong>Controller</Box>
        <div className="h-3 w-px bg-line" />
        <div className="flex gap-2"><Box>staff</Box><Box>staff</Box><Box>staff</Box></div>
      </div>
      <Button id="start-go" disabled={!ok || !canPick} onClick={onCreate}>Choose a folder to create your first workspace</Button>
      {/* #178: a button that is off says why, with the same rule as the home page's "+ New workspace" */}
      <p id="start-why" className={cn('mt-3 text-body', canPick && !ok && setup ? 'text-bad' : 'text-dim')}>
        {!canPick ? "Creating a workspace needs the board's own window (the desktop app): a browser tab cannot open the system's folder dialog."
          : !ok && setup ? blockedWhy(setup)
          : 'Nothing is created until you have seen the list of files and confirmed. You can add more workspaces later.'}
      </p>
    </div>
  )
}

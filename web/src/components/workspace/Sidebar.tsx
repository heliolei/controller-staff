// Sidebar: back to the board (or the lock, #44), the workspace header with its lock button, the sessions (controller
// first #40, then a–z #58; a branch line under the session it came from, #161) and the session card. #156: the sessions on top, what waits for the user below them (it takes the
// rest of the height), and the card (About) folded at the bottom.
import { useStore } from '@/store'
import { cn } from '@/lib/cn'
import { cardTitle } from '@/lib/names'
import Logo from '../Logo'
import SessionCard from './SessionCard'
import SessionList from './SessionList'
import Waiting from './Waiting'
import { LockIcon, SideIcon } from './Tabs'

// the workspace header: its name (a click opens the Overview), the lock button, its root and tmux session
export function WsHead({ k }: { k: string }) {
  const W = useStore(s => s.data!.workspaces), w = W[k], lockWs = useStore(s => s.lockWs)
  const { showTab, setLock } = useStore.getState()
  return (
    <div className="wsh cursor-pointer border-b border-line px-4 pt-1 pb-3.5" title="Workspace overview" onClick={() => showTab(null)}>
      <div className="flex items-center gap-2 text-title font-semibold tracking-tight">
        <span title={k}>{cardTitle(k, W)}</span>{/* #133: same title as the Home card; the key stays in the tooltip and the tmux line */}
        <span className={cn('ml-auto inline-flex size-6.5 flex-none items-center justify-center rounded-sm hover:bg-hover hover:text-fg', lockWs ? 'text-acc' : 'text-dim')}
          title={lockWs ? 'Locked to this workspace: click to unlock' : 'Lock this window to this workspace'}
          onClick={e => { e.stopPropagation(); setLock(lockWs ? null : k) }}><LockIcon on={!!lockWs} /></span>
      </div>
      {w.other
        ? <small className="mt-0.5 block text-meta text-mute">tmux sessions outside every controller-staff workspace · shown, not managed (#129)</small>
        : <><small className="mt-0.5 block text-meta break-all text-mute">{w.root}</small>
          <small className="block text-meta text-mute">tmux {w.tmux}</small></>}
    </div>
  )
}

export default function Sidebar({ k }: { k: string }) {
  const w = useStore(s => s.data!.workspaces[k]), lockWs = useStore(s => s.lockWs)
  const { toggleSide } = useStore.getState()
  return (
    <aside id="side" className="flex w-80 min-w-60 resize-x flex-col overflow-auto border-r border-line bg-panel">
      <div className="sbhd flex items-center px-2.5 pt-2.5 pb-1.5">
        <span className="sbt" title="Hide sidebar (Ctrl+B)" onClick={toggleSide}><SideIcon /></span>
        {lockWs
          ? <span className="back off flex flex-1 items-center justify-center gap-2 pr-7 text-body font-semibold text-dim" title={'This window is locked to ' + k + ': unlock it next to the workspace name to leave'}><Logo className="size-4.5" />Controller-Staff Board</span>
          : <a href="#" className="back flex flex-1 items-center justify-center gap-2 pr-7 text-body font-semibold text-fg hover:text-acc" title="Back to the board"><Logo className="size-4.5" />Controller-Staff Board</a>}
      </div>
      <WsHead k={k} />
      <SessionList k={k} />
      {w.other ? <div className="flex-1" /> : <Waiting k={k} />}
      <SessionCard k={k} />
    </aside>
  )
}

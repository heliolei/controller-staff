// #183: the line a + New session start became, in a board.json. By the pane target the server handed back; failing
// that (no target, or the pane part differs) by its tmux session, which carries the name the user typed. Only Other
// sessions: the dialog starts sessions outside every workspace.
import type { Board, Line } from './types.ts'

export function startedLine(d: Board | null | undefined, target: string | null | undefined, name: string): Line | undefined {
  const lines = d?.workspaces?.other?.lines ?? []
  return (target ? lines.find(l => l.target === target) : undefined) ?? lines.find(l => !!l.target && l.target.startsWith(name + ':'))
}

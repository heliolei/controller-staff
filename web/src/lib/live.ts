// #150: a line's activity straight from Claude Code's registry. board.json reaches the page through two polls (the
// collector's round, then the page's 30 s fetch), so a line that had started working still read "fresh · ready for
// work" for up to a minute. /api/health (5 s) now carries every session's status; this lays it over board.json. Pure,
// so `npm test` covers it. No live reading (older server, failed poll, another pid or session): board.json stands.
import type { Asleep, Board, Line, Live } from './types'

const SLACK = 3000   // ms: the collector reads transcripts a moment before it stamps board.json

export function liveLine(l: Line, live?: Live | null): Line {
  const v = live?.lines?.[l.pid]
  if (!v || v.sid !== l.sid) return l             // a reused pid or a session cleared since: wait for the collector
  // the status moved after the collector's last round: the session has done something board.json has not seen, so it
  // is not "no reply yet" any more, even when the turn is already over (a turn shorter than one poll leaves this trace)
  const moved = !!v.t && v.t > live!.at - SLACK
  const fresh = !!l.fresh && v.status !== 'busy' && !moved
  if (v.status === l.status && fresh === !!l.fresh) return l
  const o: Line = { ...l, status: v.status, fresh }
  if (v.status === 'waiting' && !l.ask) o.ask = { what: v.what || 'input needed', ts: v.t ? Math.floor(v.t / 1000) : undefined }
  return o
}

// board.json with every line's live status; the same object when nothing differs
export function overlay(b: Board, live?: Live | null): Board {
  if (!live || !live.lines) return b
  let any = false
  const workspaces: Board['workspaces'] = {}
  for (const [k, w] of Object.entries(b.workspaces || {})) {
    let hit = false
    const lines = w.lines.map(l => { const o = liveLine(l, live); if (o !== l) hit = true; return o })
    workspaces[k] = hit ? { ...w, lines } : w
    any = any || hit
  }
  return any ? { ...b, workspaces } : b
}

const sig = (b: Board) => Object.values(b.workspaces || {}).map(w => w.lines.map(l => l.pid + ':' + l.sid + ':' + l.status + ':' + (l.fresh ? 1 : 0) + ':' + (l.ask?.what || '')).join(',')).join('|')
// two boards made from the same board.json: does any line's activity differ?
export const sameActivity = (a: Board, b: Board) => a === b || (a.generated === b.generated && sig(a) === sig(b))

// #168: the lines whose claude process the server found gone (/api/health `exited`) leave the board at once: off the
// sidebar instead of listed for up to a minute more (collector round + the page's 30 s fetch). What their tab does is
// pruneList's (lib/prune): with no role it closes; a workspace role's stays, and is marked ended once two board.json
// rounds list the line asleep or closed (#212, #215, #216). A line a restart is moving to a new pid (#36) stays: `keep` says which.
// The same board when nothing is dropped.
export function dropExited(b: Board, exited?: number[] | null, keep?: (pid: number) => boolean): Board {
  if (!exited || !exited.length) return b
  const gone = new Set(exited.filter(p => !keep || !keep(p)))
  if (!gone.size) return b
  let any = false
  const workspaces: Board['workspaces'] = {}
  for (const [k, w] of Object.entries(b.workspaces || {})) {
    const lines = w.lines.filter(l => !gone.has(l.pid))
    workspaces[k] = lines.length !== w.lines.length ? { ...w, lines } : w
    any = any || lines.length !== w.lines.length
  }
  return any ? { ...b, workspaces } : b
}

/** #212: a line line-sleep has just put to sleep, kept laid over board.json until a newer board.json (gen = the one it was put to sleep under) */
export interface Slept { ws: string; role: string; pid: number; at: number; gen: string; by: 'manual' | 'workspace' }
// #212: a line line-sleep reported asleep leaves the session list at once and shows as an asleep row (from what its row
// said), instead of looking alive until the page's next board.json: the server re-collects at once, so its board no
// longer lists the pid and /api/health's `exited` never names it (#168 only covers a session that ends between rounds)
export function withSlept(b: Board, slept: Record<string, Slept>): Board {
  const xs = Object.values(slept); if (!xs.length) return b
  let any = false
  const workspaces: Board['workspaces'] = { ...b.workspaces }
  for (const x of xs) {
    const w = workspaces[x.ws]; if (!w) continue
    const l = w.lines.find(l => l.pid === x.pid); if (!l) continue
    const a: Asleep = { role: x.role, cwd: l.cwd, last: Math.floor(x.at / 1000), days: 0, sid: l.sid || null, title: l.title || '', state: l.state || '', slept: Math.floor(x.at / 1000), by: x.by }
    workspaces[x.ws] = { ...w, lines: w.lines.filter(y => y.pid !== x.pid), asleep: [...(w.asleep || []).filter(y => y.role !== x.role), a] }
    any = true
  }
  return any ? { ...b, workspaces } : b
}

// board.json's one type definition (written by demo-board.py; the page never writes it).
import type { StuckProc } from './stuck'

export type Status ='busy' | 'idle' | 'waiting' | 'starting' | string   // starting: no state reported yet (#203)

export interface Report { ts: number; src?: string; text: string; para?: string; full?: string; open?: boolean }
export interface Wait { ts: number; src?: string; text?: string; full?: string }
export interface Ask { ts?: number; what?: string }

export interface Card {
  goal?: { title: string; purpose?: string; file: string; mtime: number; state?: string } | null
  duty?: { text: string; file: string; mtime: number } | null
  story?: { title: string; file: string; chapter: string; mtime: number; next?: string[] } | null
  ball?: { k?: string; why?: string; name?: string }
  recent?: { rep?: Report[]; issue?: { num: number; title: string; ts: number; repo?: string }; asked?: Report; ts?: number }
}

export interface Line {
  name: string
  status: Status
  pid: number
  cwd: string
  role: string
  target: string | null
  terminal?: boolean
  registered?: boolean
  since: string
  last: string
  title: string
  state: string
  sid: string
  transcript?: string
  wait?: Wait | null
  ask?: Ask | null
  card?: Card
  parent?: string | null   // #161: the role this line branched from (the skill's branch-line), else null
  fresh?: boolean   // #144: no assistant reply in this session yet (just /clear-ed or new)
  keep_awake?: boolean   // B264 step 3: marked "Don't auto-sleep" (_beacons/<role>/keep-awake)
  unreg?: boolean        // #220: the skill's roster does not know this session as a line (not the root, not in roles.tsv, no beacon folder): Sleep greyed
}

export interface Handoff { title: string; file: string; next: string[] }

export interface Workspace {
  root: string
  tmux: string
  shell?: string            // root's basename (#109)
  project?: string | null   // the <project> of a v5 registration name <project>-<shell>, else null (#109)
  other?: boolean           // #129: the pseudo-workspace of tmux sessions outside every workspace (root "", no beacons)
  lines: Line[]
  pending?: string[]
  waiting?: { role: string; text: string }[]   // #156: every line's pending_rulings items, with the role they belong to
  handoff?: Handoff | null
  branches?: Branch[]       // #161: every line's branches entries (the parent's beacon), in file order
  background?: Background | null   // #170: set when the workspace runs unattended (_beacons/background.json)
  asleep?: Asleep[]         // #209: its lines (root + roles.tsv) with no session running, controller first
  closed?: Closed[]   // #214: lines with no session whose job is done: not drawn; a tab of one just ended may start it again
  can_sleep?: boolean       // #211: the skill's line-sleep (v4.90) can run on it: its own, or (#220) the current release's with --root
  sleep_pin?: string | null // #220: can_sleep false because its links are pinned to this release (no line-sleep there)
}

// #209: a line with no session running. last = when it was last active (s; its newest transcript, else its work order),
// sid = that newest transcript's session id, title / state = its last work order's (the controller: the handoff's title)
// #211: slept / by = put to sleep by line-sleep (its bookmark): when (s) and how ('manual' one line, 'workspace' the whole); sid is then the conversation it slept in
// #214: a closed line (no session, its work order done, no bookmark)
export interface Closed { role: string; cwd: string; last: number | null; title: string; state: string; expired?: boolean }   // expired: B264, auto-slept, done, not woken for expire_days
// B264 step 3: the head's hourly automatic-sleep round (notes/health/auto-sleep.json); mode 'list' = names only, nothing slept
export interface AutoSleepRow { workspace: string; role: string; name?: string; idle_days?: number; why: string; reason?: string }
export interface AutoSleep { ts?: string; mode: 'list' | 'on' | string; days?: number; expire_days?: number; would_sleep: AutoSleepRow[]; slept: AutoSleepRow[]; skipped: AutoSleepRow[]; deferred: AutoSleepRow[] }
export interface Asleep { role: string; cwd: string; last: number | null; days: number | null; sid: string | null; title: string; state: string; slept?: number | null; by?: 'manual' | 'workspace' | 'auto' | null; keep_awake?: boolean; name?: string; parent?: string | null }   // #221: name = the session name it had awake; parent = the line it branched from. B264: by 'auto' = put to sleep by the hourly automatic sleep

// #170: the newest output of an unattended workspace; file / date / summary are null while it has written none
export interface Background { label: string; file: string | null; date: string | null; summary: string | null }

// #161: one branch line as its parent recorded it: where the parent stopped, and once closed, when and what it concluded
export interface Branch { parent: string; role: string; date: string; stopped: string; closed?: string | null; result?: string | null }

export interface Board {
  generated: string
  workspaces: Record<string, Workspace>
  head?: string | null   // #231: the head workspace's key (the machine's ~/.config/controller-staff/head.json), else null
  errors?: { swallowed: Record<string, number>; skipped: Record<string, number>; last_error: unknown }
}

export interface Health {
  board_cmd?: string   // B302: `board` in a checkout, `csb-board` in an installed package; absent = an older server
  up?: boolean
  tmux?: 'installed' | 'missing'   // #237: missing = no tmux on the server's PATH (up is then false)
  outage?: string | null
  recent_errors?: number
  last_error?: { site?: string; type?: string } | null
  renderer_fd?: { max: number | null; warn: boolean; ts?: string } | null   // #112: null = no reading yet
  ever_seen?: boolean          // #125: false on a fresh machine (no outage record, no restore manifest, no lines)
  restore_available?: boolean  // #125: cs-restore on the server's PATH
  exited?: number[]            // #168: pids of board.json lines whose claude process has ended since the collector's round
  stuck_procs?: StuckProc | null   // #113 #148
  // #135: null = that reading's file is missing (another machine, CSB_HEALTH_DIR unset) — show nothing
  guard_integrity?: { changed: boolean; items: { path: string; status: string }[]; ts?: string; baseline_ts?: string | null } | null
  claude_backup?: { warn: boolean; pending?: boolean; restic_age_h?: number | null; mirror_age_h?: number | null; mirror_commit_age_h?: number | null; mirror_run_ok?: boolean | null; ts?: string; reading_age_h?: number | null; stale?: boolean } | null
  beacon_lint?: { ts?: string; by_root: Record<string, LintRow> } | null
  frozen?: { warn: boolean; items: { check: string; status: string; detail?: string }[]; ts?: string; baseline_ts?: string | null } | null   // #157
  live?: Live | null   // #150: every session's status from Claude Code's registry, read at this poll
  auto_sleep?: AutoSleep | null   // B264 step 3
}
// #150: `at` = when the collector last ran (ms); a line is keyed by its pid and carries the session it belongs to
export interface LiveLine { sid: string; status: Status; t?: number; what?: string | null }
export interface Live { at: number; lines: Record<string, LiveLine> }
export interface LintRow {
  name: string; level?: string; dead?: number; dead_suspect?: number; over?: number; stored_values?: number
  pending?: number; pending_14d?: number; oldest_pending_d?: number; off_layout?: number
}

// /api/act (#157): what the workspace's own script answered to a dry run, or why nothing ran
// #159: /api/setup and the two setup actions' answers
export interface SetupCheck { id: 'claude' | 'tmux' | 'skill'; ok: boolean; detail: string; fix?: string | null; install?: string | null }   // install (#160): the version the app can install
// #163: a newer version of the skills the app carries than the installed one; `why` says why there is no offer
export interface SkillNote { version: string; date: string; items: string[] }
export interface SkillUpdate { offer: { available: string; installed: string; notes: SkillNote[] } | null; why: string | null; installed?: string | null }   // installed (#167): offer or not
export interface Setup { checks: SetupCheck[]; registered: number; update?: SkillUpdate }
export interface SetupResult {
  ran: boolean; verb: string; reason?: string | null; ok?: boolean; rc?: number; apply?: boolean; version?: string | null
  stage?: string; root?: string; name?: string; dirs?: string[]; files?: string[]; links?: string[]; kept?: string[]; settings?: string | null
  created?: boolean; rolled_back?: string | null; left?: string[]; lines?: string[]; session?: string
  first_run?: 'setup' | 'login' | null; attach?: string   // #180: start-controller waiting on Claude Code's first run
  installed?: string; updates?: string[]; removes?: string[]; backups?: string[]; keeps?: string[]   // #163 update-skills
  target?: string; adds?: string[]; hooks?: string[]; backup?: string | null   // #160: install-skills
}
export interface ActResult { ran: boolean; verb: string; tool?: string; version?: string | null; rc?: number; lines?: string[]; cut?: number; reason?: string }

// /api/chat
export interface OutlineReply { items: { ts: string; text: string; reply?: string }[]; key?: string; stars?: string[] }   // /api/outline (#189); reply, key (the transcript's session id), stars (#190)
export interface ChatMsg { role: 'user' | 'assistant' | 'tool' | 'result' | 'thinking' | string; text: string; ts?: string; secs?: number | null; own?: boolean; reply?: string }   // secs: thinking only (#123); own: typed by the user (#189); reply: its answer's first line (#190)
export interface Usage {
  model?: string; effort?: string; uc?: boolean; ctx_pct?: number | null; ctx_tok?: number | null
  five?: number | null; five_reset?: number; seven?: number | null; seven_reset?: number; age?: number | null; rl_age?: number | null
}
export interface ChatReply { same?: boolean; messages: ChatMsg[]; found?: boolean; sig?: string; usage?: Usage; history?: string[]; working?: { since: string } | null; more?: boolean; since?: string | null; key?: string }   // more / since: older rows exist, the first row's time (#189)   // working: mid-turn since the newest prompt (#123)

// /api/flow
export interface FlowNode { id: string; name: string; ws?: string; cwd?: string; live?: boolean; status?: string; clash?: boolean; sessions?: number; sids?: string[] }
export interface FlowEdge { t: string; from: string; to: string; text: string; state: string; lag?: number | null }
export interface FlowData { day: string; nodes: FlowNode[]; edges: FlowEdge[] }

// /api/restart?target=…&pid=… (#36 #62)
export interface RestartCheck { version?: string; latest?: string; ok?: boolean; reason?: string; chain?: string; scope?: boolean; deleted?: boolean; auto?: number | null; moving?: string }   // auto: seconds before the server restarts it by itself (#197)
export interface RestartJob { done?: boolean; log?: string[]; newpid?: number; result?: { ok: boolean; error?: string; version?: string; backup?: string; resume?: string; rollback?: string; newpid?: number } }

// #159: when the first-workspace panel shows (the start page until home-always), and how the answers of create-workspace (the skill's promote) are worded. The board
// frames each answer in one English sentence; promote's own `reason` is shown as written, like a Check's lines (#157).
import type { Board, Setup, SetupResult, SkillUpdate, Workspace } from './types'

const OTHER_WS = 'other'
// the first-workspace panel (home-always: on the home page, which always shows): nothing on the board (sessions outside
// every workspace do not count) and nothing registered
export const showStart = (b: Board | null, s: Setup | null) =>
  !!b && !!s && s.registered === 0 && Object.keys(b.workspaces).every(k => k === OTHER_WS)
// #185: the home page's hint while tmux has never run here. With workspaces on the board (registered, none running a
// session: #179) it says just that, not "no sessions … inside a controller-staff workspace" as if there were none.
export function emptyHint(b: Board | null): string {
  const n = b ? Object.keys(b.workspaces).filter(k => k !== OTHER_WS).length : 0
  return n > 0
    ? n === 1 ? 'No session is running in this workspace yet. Its controller and staff sessions will appear on its card.'   // #238
      : `No session is running in these ${n} workspaces yet. Each one's controller and staff sessions will appear on its card.`
    : 'No sessions yet. Start a Claude line in tmux inside a controller-staff workspace and it will appear here.'
}
export const CHECK_NAME: Record<string, string> = { claude: 'Claude Code', tmux: 'tmux', skill: 'Workflow skills' }
// home-always: what is not ready on this machine, for the home page's Setup status bar (nothing when all is well)
export const setupIssues = (s: Setup | null) => (s ? s.checks.filter(c => !c.ok) : [])
// home-always: creating a workspace needs the workflow skills (promote writes it) and tmux; Claude Code, signed in or
// not, is needed only to start its controller (startBlocked)
const CREATE_NEEDS = ['tmux', 'skill']
export const ready = (s: Setup | null) => !!s && s.checks.length > 0 && s.checks.every(c => c.ok || !CREATE_NEEDS.includes(c.id))
// #178: why a workspace cannot be created yet, or null when it can. One rule for the first-workspace panel's button and
// the home page's "+ New workspace". Not read yet (null) blocks nothing here: the flow itself then says what it meets.
// What · why · what to do.
export function blockedWhy(s: Setup | null): string | null {
  const bad = s ? s.checks.filter(c => !c.ok && CREATE_NEEDS.includes(c.id)) : []
  if (!bad.length) return null
  const what = bad.map(c => `${CHECK_NAME[c.id] || c.id}: ${c.detail}`).join(' · ')
  // #238: what to do is said once, in the Setup status bar's lines, not repeated here
  return `Can't create a workspace yet: ${what}. Setup status above says what to do; this button turns on once it is done.`
}
// home-always: why a controller cannot be started yet (Claude Code missing or not signed in), or null when it can.
// Not read yet (null) blocks nothing: start-controller then says what it meets. gate-new-session: the same sentence for
// every button that starts Claude Code (+ New session too), naming that button; the server's own refusal (csb/actions.py
// not_signed_in) says it word for word.
export function startBlocked(s: Setup | null, button = 'Start controller'): string | null {
  const c = s?.checks.find(x => x.id === 'claude')
  if (!c || c.ok) return null
  return c.detail === 'not found' ? `Claude Code is not installed: install it and sign in, then press ${button}.`
    : `Claude Code is not signed in: sign in first (run \`claude\` once in a terminal), then press ${button}.`
}
// home-always: a registered workspace whose controller has never run (no session, no conversation on disk): its card
// offers Start controller (Wake is for bringing back a conversation that exists)
export const neverStarted = (w: Workspace) =>
  !w.other && w.lines.length === 0 && !!w.asleep?.some(a => a.role === 'controller' && a.last == null && !a.sid)

// what a preview says will be added, one path a line
export function planLines(r: SetupResult): string[] {
  const out = [...(r.dirs || []).map(d => d + '/'), ...(r.files || []), ...(r.links || []).map(l => `_beacons/bin/${l}  (link to the workflow's tool)`)]
  if (r.settings) out.push(`.claude/settings.json  (${r.settings === 'create' ? 'new' : 'the workflow hooks are added, the rest stays'})`)
  return out
}
export const keptLine = (r: SetupResult) => (r.kept || []).length ? `Already there, left as it is: ${r.kept!.join(', ')}` : ''
// why nothing was created, in the board's sentence plus the script's
export function failText(r: SetupResult): string[] {
  if (!r.ran) return [r.reason || 'no answer']
  const out = [`promote ${r.apply ? 'stopped' : 'refused'} (exit ${r.rc}).`]
  if (r.reason) out.push(r.reason)
  if (r.rolled_back === 'clean') out.push('Everything this run had created was removed again; the folder is as it was.')
  if (r.rolled_back === 'dirty') out.push('Not everything could be removed again. Left behind: ' + ((r.left || []).join(', ') || 'see the folder'))
  return out
}

// #160: install-skills. What install.sh's dry run says it would add under ~/.claude, counted by folder and line by line
export function installGroups(r: SetupResult): string {
  const n = new Map<string, number>()
  for (const p of r.adds || []) { const k = p.split('/').slice(0, 2).join('/'); n.set(k, (n.get(k) || 0) + 1) }
  return [...n].map(([k, v]) => `${k} (${v})`).join(' · ')
}
export const installLines = (r: SetupResult) => (r.adds || []).map(p => '~/.claude/' + p)
export function settingsLine(r: SetupResult): string {
  if (r.settings === 'create') return '~/.claude/settings.json does not exist yet: it is created and holds only these hooks.'
  if (r.settings === 'merge') return 'Your ~/.claude/settings.json is kept: these hook entries are added to it, every other setting and hook stays as it is.'
    + (r.backup ? ` A copy of the file as it is now is saved to ~/.claude/${r.backup}.` : '')
  return '~/.claude/settings.json is not changed.'
}
// why nothing was installed: the board's sentence, then install.sh's own
export function installFail(r: SetupResult): string[] {
  if (!r.ran) return [r.reason || 'no answer']
  const out = [`install.sh ${r.apply ? 'stopped' : 'refused'} (exit ${r.rc}).`]
  if (r.reason) out.push(r.reason)
  if (r.rolled_back === 'dirty') out.push('Not everything could be put back. Left behind: ' + ((r.left || []).join(', ') || 'see ~/.claude'))
  return out
}

// #167: the quiet "skills vX" at the end of the home page's summary line: the installed version when there is no offer
// (the offer's badge takes the same place); nothing when the skills are not installed or the server did not say
export const quietSkills = (u: SkillUpdate | null) => !u || u.offer || !u.installed ? null : u.installed

// #180: what the dialog says when Claude Code's first run, not the controller, holds the screen: what · why · what to do
export function firstRunText(kind: 'setup' | 'login', attach: string): string[] {
  const what = kind === 'login' ? 'Claude Code is asking you to sign in: it is not signed in on this machine yet.'
    : 'Claude Code is running its first-time setup (a text style first, then signing in): it has never run on this machine.'
  return [what,
    'The controller cannot start until that is done, and the board does not answer these steps for you. Waiting longer does not help.',
    `Open a terminal and run  ${attach || 'tmux attach'}  to see this session, follow Claude Code's steps (Enter keeps the suggested choice) until its input box appears, detach with Ctrl-b d, then press Keep waiting.`]
}
// #188: the workspace being created has one card on the home page: its placeholder until board.json has the workspace,
// then the workspace's own card, which carries the placeholder's line (a controller waiting for the user is registered
// and in tmux already, so both showed). null while the dialog is open.
export const pendingOn = (job: { open: boolean; name: string } | null, b: Board | null): 'own' | 'card' | null =>
  !job || job.open ? null : job.name && b?.workspaces[job.name] ? 'card' : 'own'
export const firstRunCard = (kind: 'setup' | 'login') => (kind === 'login' ? 'Claude Code asks you to sign in · open to see how' : "Claude Code's first-time setup needs you · open to see how")

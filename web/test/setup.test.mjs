// #159: when the first-workspace panel shows and how promote's answers are worded. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blockedWhy, emptyHint, failText, installFail, installGroups, installLines, keptLine, neverStarted, planLines, quietSkills, ready, settingsLine, setupIssues, showStart, startBlocked } from '../src/lib/setup.ts'

// #160
test('an install preview counts the files by folder and names every one', () => {
  const r = { ran: true, verb: 'install-skills', ok: true, adds: ['skills/controller-staff/SKILL.md', 'skills/controller-staff/reference/bin/promote', 'skills/boot/SKILL.md', 'tools/cs-guard/guard-blast'], hooks: ['PreToolUse[Bash] x'], settings: 'create' }
  assert.equal(installGroups(r), 'skills/controller-staff (2) · skills/boot (1) · tools/cs-guard (1)')
  assert.deepEqual(installLines(r).slice(0, 2), ['~/.claude/skills/controller-staff/SKILL.md', '~/.claude/skills/controller-staff/reference/bin/promote'])
  assert.match(settingsLine(r), /does not exist yet/)
  assert.match(settingsLine({ ...r, settings: 'merge', backup: '.cs-install-backup-1/settings.json' }), /every other setting and hook stays.*saved to ~\/\.claude\/\.cs-install-backup-1\/settings\.json/)
  assert.match(settingsLine({ ...r, settings: null }), /is not changed/)
})
test("an install that did not happen carries the installer's own sentence", () => {
  assert.deepEqual(installFail({ ran: false, verb: 'install-skills', reason: 'exists already; the board does not replace or update it' }), ['exists already; the board does not replace or update it'])
  assert.deepEqual(installFail({ ran: true, verb: 'install-skills', apply: true, rc: 1, reason: 'install.sh: stopped at a failed step (PermissionError: x)', rolled_back: 'clean' }),
    ['install.sh stopped (exit 1).', 'install.sh: stopped at a failed step (PermissionError: x)'])
  assert.deepEqual(installFail({ ran: true, verb: 'install-skills', apply: true, rc: 1, reason: 'x', rolled_back: 'dirty', left: ['skills/boot/SKILL.md'] }).at(-1), 'Not everything could be put back. Left behind: skills/boot/SKILL.md')
})

const board = ws => ({ generated: '', workspaces: ws })
const setup = (registered, ok = true) => ({ registered, checks: [{ id: 'claude', ok, detail: '' }, { id: 'tmux', ok: true, detail: '' }, { id: 'skill', ok: true, detail: '' }] })

test('the first-workspace panel shows only with no workspace on the board and none registered', () => {
  assert.equal(showStart(board({}), setup(0)), true)
  assert.equal(showStart(board({ other: { lines: [] } }), setup(0)), true)      // sessions outside every workspace do not count
  assert.equal(showStart(board({ thesis: { lines: [] } }), setup(0)), false)
  assert.equal(showStart(board({}), setup(1)), false)                           // registered, its sessions closed: the usual home page
  assert.equal(showStart(null, setup(0)), false)                                // not before both are read
  assert.equal(showStart(board({}), null), false)
})
const checks = (claude, tmux, skill) => ({ registered: 0, checks: [{ id: 'claude', ok: claude === true, detail: claude === true ? 'signed in' : claude === 'out' ? 'installed · not signed in' : 'not found', fix: 'c' }, { id: 'tmux', ok: tmux, detail: tmux ? 'installed' : 'not found', fix: 'Install tmux.' }, { id: 'skill', ok: skill, detail: skill ? 'v4.109' : 'not found', fix: 'Install the skills.' }] })
// home-always: creating a workspace needs tmux and the workflow skills only; Claude Code is for starting its controller
test('a failed tmux or skills check keeps the create buttons off; Claude Code does not', () => {
  assert.equal(ready(setup(0)), true); assert.equal(ready(null), false); assert.equal(ready({ registered: 0, checks: [] }), false)
  assert.equal(ready(setup(0, false)), true)                                      // Claude Code not signed in: create is on
  assert.equal(ready(checks(false, true, true)), true)                            // not installed: on as well
  assert.equal(ready(checks(true, false, true)), false); assert.equal(ready(checks(true, true, false)), false)
})
test('the reason a workspace cannot be created names only what is missing for it', () => {
  assert.equal(blockedWhy(checks('out', true, true)), null); assert.equal(blockedWhy(checks(false, true, true)), null)
  const w = blockedWhy(checks(false, false, false))
  // #238: one short sentence; what to do is said in the Setup status bar only
  assert.equal(w, "Can't create a workspace yet: tmux: not found · Workflow skills: not found. Setup status above says what to do; this button turns on once it is done.")
  assert.doesNotMatch(w, /Install tmux|Install the skills|come back|Claude/)
  assert.match(blockedWhy(checks(true, false, true)), /yet: tmux: not found\. /)
})
test('the Setup status bar lists every check that failed, Claude Code included, and nothing when all pass', () => {
  assert.deepEqual(setupIssues(checks('out', false, true)).map(c => c.id), ['claude', 'tmux'])
  assert.deepEqual(setupIssues(setup(0)), []); assert.deepEqual(setupIssues(null), [])
})
test('starting a controller waits for Claude Code: installed and signed in', () => {
  assert.match(startBlocked(checks('out', true, true)), /^Claude Code is not signed in: sign in first .* then press Start controller\.$/)
  assert.match(startBlocked(checks(false, true, true)), /^Claude Code is not installed: install it and sign in, then press Start controller\.$/)
  assert.equal(startBlocked(checks(true, false, false)), null); assert.equal(startBlocked(null), null)
})
// gate-new-session: + New session says the same sentence, naming its own button; signed in or not read: nothing
test('+ New session is blocked with the Start controller sentence, naming its own button', () => {
  assert.equal(startBlocked(checks('out', true, true), '+ New session'), startBlocked(checks('out', true, true)).replace('Start controller', '+ New session'))
  assert.match(startBlocked(checks(false, true, true), '+ New session'), /^Claude Code is not installed: install it and sign in, then press \+ New session\.$/)
  assert.equal(startBlocked(checks(true, true, true), '+ New session'), null); assert.equal(startBlocked(null, '+ New session'), null)
})
test('Start controller is offered only where the controller has never run', () => {
  const ctl = (x = {}) => ({ role: 'controller', cwd: '.', last: null, days: null, sid: null, title: '', state: '', ...x })
  const w = (x = {}) => ({ root: '/w', lines: [], asleep: [ctl()], ...x })
  assert.equal(neverStarted(w()), true)
  assert.equal(neverStarted(w({ asleep: [ctl({ last: 1765500000, sid: 'a' })] })), false)   // asleep after it ran: Wake, as before
  assert.equal(neverStarted(w({ asleep: [ctl({ sid: 'b' })] })), false)
  assert.equal(neverStarted(w({ lines: [{ role: 'controller' }], asleep: [] })), false)          // running
  assert.equal(neverStarted(w({ asleep: [] })), false); assert.equal(neverStarted(w({ asleep: undefined })), false)
  assert.equal(neverStarted(w({ other: true })), false)
})
test('a preview lists every path promote names', () => {
  const r = { ran: true, verb: 'create-workspace', ok: true, dirs: ['_beacons', '_beacons/bin'], files: ['CLAUDE.md'], links: ['beacon-size'], settings: 'merge', kept: ['CLAUDE.md'] }
  assert.deepEqual(planLines(r), ['_beacons/', '_beacons/bin/', 'CLAUDE.md', "_beacons/bin/beacon-size  (link to the workflow's tool)", '.claude/settings.json  (the workflow hooks are added, the rest stays)'])
  assert.equal(keptLine(r), 'Already there, left as it is: CLAUDE.md'); assert.equal(keptLine({ ran: true, verb: 'x' }), '')
})
test("a failure carries promote's own sentence and what became of the folder", () => {
  assert.deepEqual(failText({ ran: false, verb: 'create-workspace', reason: 'this folder is a workspace already (it has _beacons/)' }), ['this folder is a workspace already (it has _beacons/)'])
  assert.deepEqual(failText({ ran: true, verb: 'create-workspace', rc: 3, reason: '目录不可写' }), ['promote refused (exit 3).', '目录不可写'])
  assert.deepEqual(failText({ ran: true, verb: 'create-workspace', apply: true, rc: 6, reason: 'x', rolled_back: 'clean' }),
    ['promote stopped (exit 6).', 'x', 'Everything this run had created was removed again; the folder is as it was.'])
  assert.match(failText({ ran: true, verb: 'create-workspace', apply: true, rc: 7, rolled_back: 'dirty', left: ['_beacons/bin'] }).at(-1), /Left behind: _beacons\/bin/)
})

// #167
test('the quiet skills version shows only without an offer, and only when the server names one', () => {
  assert.equal(quietSkills({ offer: null, why: 'x', installed: 'v4.61' }), 'v4.61')
  assert.equal(quietSkills({ offer: { available: 'v4.62', installed: 'v4.61', notes: [] }, why: null, installed: 'v4.61' }), null)   // the badge instead
  assert.equal(quietSkills({ offer: null, why: 'the skills are not installed', installed: null }), null)
  assert.equal(quietSkills({ offer: null, why: 'x' }), null)          // an older server: nothing
  assert.equal(quietSkills(null), null)                               // the request failed: nothing, no error
})

// #178: one rule for both create buttons, and the reason is spelled out
// home-always: a not-signed-in Claude Code no longer blocks creating (it blocks starting the controller, startBlocked)
test('a missing tmux blocks creating a workspace and says what to do', () => {
  const s = { registered: 0, checks: [{ id: 'claude', ok: false, detail: 'installed · not signed in', fix: 'Run `claude` once in a terminal and sign in.' }, { id: 'tmux', ok: false, detail: 'not found', fix: 'Install tmux (for example `sudo apt install tmux`).' }, { id: 'skill', ok: true, detail: 'v4.76' }] }
  const w = blockedWhy(s)
  assert.match(w, /^Can't create a workspace yet: tmux: not found\. Setup status above says what to do/)
  assert.doesNotMatch(w, /sudo apt install tmux/); assert.match(w, /turns on once it is done/); assert.doesNotMatch(w, /sign in/)   // #238: the fix is in Setup status
  assert.equal(ready(s), false)                                   // the first-workspace panel's button: off, for the same reason
  assert.equal(blockedWhy(setup(0)), null); assert.equal(blockedWhy(null), null)
})

// #180: Claude Code's first run, not the controller, holds the screen: say what it is and what to do
test("a first run says what it is, that waiting does not help, and how to answer it", async () => {
  const { firstRunText, firstRunCard } = await import('../src/lib/setup.ts')
  const t = firstRunText('setup', 'tmux attach -t delta')
  assert.match(t[0], /first-time setup/); assert.match(t[1], /Waiting longer does not help/); assert.match(t[2], /run {2}tmux attach -t delta {2}/)
  assert.match(firstRunText('login', '')[0], /asking you to sign in/); assert.match(firstRunCard('login'), /sign in/)
})

// #238: the hint above the cards with registered workspaces and no session, one and several
test('the empty hint speaks of one workspace or of several, in the README\'s words', () => {
  const ws = n => ({ root: '/w/' + n, shell: n, lines: [], pending: [], waiting: [], handoff: null })
  assert.equal(emptyHint(board({ a: ws('a') })), 'No session is running in this workspace yet. Its controller and staff sessions will appear on its card.')
  assert.equal(emptyHint(board({ a: ws('a'), b: ws('b') })), "No session is running in these 2 workspaces yet. Each one's controller and staff sessions will appear on its card.")
  assert.doesNotMatch(emptyHint(board({ a: ws('a') })) + emptyHint(board({ a: ws('a'), b: ws('b') })), /Claude line|one of them/)
})

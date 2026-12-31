#!/bin/bash
# #185 smoke: the home page's empty hint on a fresh machine (tmux never started, no lines ever) with three registered
# workspaces and no session (the board.json #179 makes: alpha / beta / gamma, lines []) must not say "No sessions yet …
# inside a controller-staff workspace" as if none existed; with no workspace at all it still says that. The page's own
# lib function under node; no server, no browser.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd)
r=$(cd "$H/web" && node --experimental-strip-types --no-warnings -e "
import('./src/lib/setup.ts').then(m => {
  if (!m.emptyHint) { console.log('FAIL the hint is one fixed sentence whatever the board holds'); return }
  const ws = n => ({ root: '/Users/u/work/' + n, shell: n, lines: [], pending: [], waiting: [], handoff: null })
  const three = m.emptyHint({ workspaces: { alpha: ws('alpha'), beta: ws('beta'), gamma: ws('gamma') } })
  const none = m.emptyHint({ workspaces: {} }), other = m.emptyHint({ workspaces: { other: { ...ws('o'), other: true } } })
  const ok = !/No sessions yet/.test(three) && /workspace/.test(three) && /No sessions yet/.test(none) && /No sessions yet/.test(other)
  console.log((ok ? 'PASS' : 'FAIL') + ' three workspaces: \"' + three + '\" | none: \"' + none + '\"')
})" 2>&1)
echo "$r"; case "$r" in PASS*) exit 0;; *) exit 1;; esac

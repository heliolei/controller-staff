#!/bin/bash
# #188 smoke: New workspace → delta, its controller stops at Claude Code's first-time setup, the dialog is closed (Not now).
# board.json already has delta (registered, its controller line in tmux), as on the fresh machine of the 0.1.157 retest.
# The home page must show delta once: on its own card, carrying the "needs you" line; the placeholder only while
# board.json does not have it yet. No tmux, no claude: the page's own lib function under node on that board.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd)
r=$(cd "$H/web" && node --experimental-strip-types --no-warnings -e "
import('./src/lib/setup.ts').then(m => {
  if (!m.pendingOn) return console.log('missing: pendingOn, the placeholder card stays whatever board.json holds')
  const line = { name: 'controller', role: 'controller', target: 'delta:0.%5', status: 'idle' }
  const on = { generated: '', workspaces: { alpha: { lines: [] }, delta: { tmux: 'delta', lines: [line] }, other: { other: true, lines: [] } } }
  const off = { generated: '', workspaces: { alpha: { lines: [] } } }
  const job = { step: 'waiting', name: 'delta', open: false, firstRun: 'setup' }
  console.log([m.pendingOn(job, on), m.pendingOn(job, off), m.pendingOn({ ...job, open: true }, on), m.pendingOn(null, on)].join(' '))
}).catch(e => console.log('error: ' + e.message.split('\n')[0]))" 2>&1)
[ "$r" = "card own  " ] && echo "PASS delta on the board: its own card carries the line; not yet: the placeholder; dialog open: neither" \
  || { echo "FAIL one card per workspace: $r (want: card own <none> <none>)"; exit 1; }

#!/bin/bash
# #183 smoke: a session started by + New session (`claude --name quick-1000` in tmux session quick-1000, folder ~) on a
# fresh machine, before Claude Code lists it in `claude agents` or writes its session file (first run, not signed in).
# 1) the collector names its line quick-1000, not the home folder's name; 2) the dialog's match finds it by its tmux
# session when the pane part differs. No tmux, no claude: map_sessions() on the guest's recorded inputs, and the page's
# own lib function under node.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); fail=0
r=$(python3 -c "
import sys; sys.path.insert(0,'$H/csb'); import collector
pid=4242
proc={'ppid':{pid:1},'exe':{pid:'/Users/guest/.local/share/claude/versions/2.1.330'},
      'cmdline':{pid:['/Users/guest/.local/bin/claude','--name','quick-1000']},
      'cwd':{pid:'/Users/guest'},'start':{pid:1763888460.0}}
out=collector.map_sessions([],[['quick-1000','0','%3',str(pid),'claude']],proc,{})
print(out[0][0].get('name') if out else None)" 2>&1)
[ "$r" = "quick-1000" ] && echo "PASS line name: $r" || { echo "FAIL line name: $r (want quick-1000)"; fail=1; }
r=$(cd "$H/web" && node --experimental-strip-types --no-warnings -e "
import('./src/lib/newsession.ts').then(m => {
  const d = { workspaces: { other: { lines: [{ name: 'quick-1000', target: 'quick-1000:0.%3' }] } } }
  const a = m.startedLine(d, 'quick-1000:0.%3', 'quick-1000'), b = m.startedLine(d, null, 'quick-1000'), c = m.startedLine(d, 'x:0.%9', 'nope')
  console.log(a && b && !c ? 'ok' : 'bad')
}).catch(e => console.log('missing: ' + e.message.split('\n')[0]))" 2>&1)
[ "$r" = "ok" ] && echo "PASS dialog finds the started session" || { echo "FAIL dialog match: $r"; fail=1; }
exit $fail

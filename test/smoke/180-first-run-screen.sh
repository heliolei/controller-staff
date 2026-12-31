#!/bin/bash
# #180 smoke: starting a controller on a machine where Claude Code has never run. A tmux server of its own (-L t180smoke,
# never the main one; ended by kill-session) whose pane shows Claude Code's first-run screen as recorded in the onboarding
# rehearsal; a stand-in start-controller that answers "waiting" with the last lines only, as the real one does.
# The board must hand the page the screen from its top and say it is Claude Code's first run, with the attach command.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); L=t180smoke; S="${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)/$L"
trap 'tmux -L $L kill-session -t =delta 2>/dev/null; rm -rf "$T"' EXIT
SCREEN="$H/test/smoke/180-first-run-screen.txt"
tmux -L $L -f /dev/null new-session -d -s delta -x 200 -y 60 "cat '$SCREEN'; sleep 60"
for i in $(seq 30); do tmux -L $L capture-pane -p -t =delta: | grep -q 'Syntax theme' && break; sleep 0.1; done
mkdir -p "$T/skill/releases/current/bin" "$T/ws/delta/_beacons"
cat >"$T/skill/releases/current/bin/start-controller" <<EOF
#!/bin/sh
echo '{"ok": false, "stage": "waiting", "tmux": "delta", "socket": "$S", "lines": ["  Light mode", "  Syntax theme: Monokai Extended (ctrl+t to disable)"]}'
exit 11
EOF
chmod +x "$T/skill/releases/current/bin/start-controller"
r=$(cd "$T" && env -i HOME="$T" PATH=/usr/bin:/bin CS_SKILL_ROOT="$T/skill" python3 -c "
import sys; sys.path.insert(0,'$H/csb'); import actions
actions._picks['k']={'name':'delta','path':'$T/ws/delta','state':'created'}
r=actions.start('k',False,actions.child_env('$S'),wait=1)
print(r.get('first_run')); print(r.get('attach')); print(r['lines'][0] if r.get('lines') else '')" 2>&1)
kind=$(sed -n 1p <<<"$r"); att=$(sed -n 2p <<<"$r"); top=$(sed -n 3p <<<"$r"); bad=0
[ "$kind" = setup ] && echo "PASS recognised as Claude Code's first run ($kind)" || { echo "FAIL first run not recognised: $r"; bad=1; }
case "$top" in *"Welcome to Claude Code"*) echo "PASS screen starts at its top: $top";; *) echo "FAIL screen top: ${top:-none}"; bad=1;; esac
case "$att" in *"-S $S attach -t delta") echo "PASS attach command: $att";; *) echo "FAIL attach command: ${att:-none}"; bad=1;; esac
exit $bad

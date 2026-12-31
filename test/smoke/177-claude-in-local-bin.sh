#!/bin/bash
# #177 smoke: Claude Code installed by the official installer lives in ~/.local/bin, which a desktop session started before
# the install does not have on its PATH. A throwaway HOME with a stand-in claude there, PATH without it:
#   1. the start page's check (actions.checks on child_env) must find it;
#   2. `board`'s PATH (handed to every unit: server, collector, Electron) must include it.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/.local/bin"; printf '#!/bin/sh\n[ "$1 $2" = "auth status" ] && echo "{\\"loggedIn\\": false}"\nexit 0\n' >"$T/.local/bin/claude"; chmod +x "$T/.local/bin/claude"
P=/usr/bin:/bin; bad=0
r=$(env -i HOME="$T" PATH="$P" CS_SKILL_ROOT="$T/none" python3 -c "
import sys; sys.path.insert(0,'$H/csb'); import actions
c=[x for x in actions.checks(actions.child_env('$T/sock')) if x['id']=='claude'][0]; print(c['detail'])")
case "$r" in *"not found"*|"") echo "FAIL start page check: claude ${r:-error}"; bad=1;; *) echo "PASS start page check: claude $r";; esac
p=$(env -i HOME="$T" PATH="$P" bash -c "$(grep -m1 '#177' "$H/board")"$'\n''echo "$PATH"')
case ":$p:" in *":$T/.local/bin:"*) echo "PASS board PATH has ~/.local/bin";; *) echo "FAIL board PATH lacks ~/.local/bin: $p"; bad=1;; esac
exit $bad

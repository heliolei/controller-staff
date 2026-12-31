#!/bin/bash
# #179 smoke: three workspaces created on a fresh machine (registered by promote, no session running in any) must all be
# on the board. A throwaway skill root with its registry, three folders with _beacons/, no tmux, no claude: the
# collector's registry step alone, against an empty board.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/skill/releases"; printf '# registry\n' >"$T/skill/releases/instances.tsv"
for n in alpha beta gamma; do mkdir -p "$T/work/$n/_beacons"; printf '%s\t%s\n' "$n" "$T/work/$n" >>"$T/skill/releases/instances.tsv"; done
mkdir -p "$T/work/gone"; printf 'gone\t%s\n' "$T/work/gone" >>"$T/skill/releases/instances.tsv"   # no _beacons/: left out
r=$(cd "$T" && CS_SKILL_ROOT="$T/skill" python3 -c "
import sys; sys.path.insert(0,'$H/csb'); import collector
ws={}; collector.add_registered(ws); print(' '.join(sorted(k for k,w in ws.items() if w['lines']==[])))" 2>&1)
[ "$r" = "alpha beta gamma" ] && echo "PASS all three registered workspaces are on the board: $r" || { echo "FAIL board has: ${r:-nothing}"; exit 1; }

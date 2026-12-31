#!/bin/bash
# html-preview.sh <outdir>: an .html file in a file tab, in a window nobody sees (run.sh). The real server handler serves a
# made-up workspace on CSB_PORT (default 7697); a recorder stands where the terminals are (CSB_PORT+1). One page draws
# charts from inline scripts; the other tries to reach the board. Exit 0 when html-preview.js's checks all hold.
# NOGUARD=1 is the control: without the sandbox and the CSP, no_board_dom, no_node_no_bridge, no_board_api and no_terminal must FAIL.
set -u
OUT=$(realpath -m "$1"); HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd); export CSB_PORT=${CSB_PORT:-7697}
rm -rf "$OUT/ws"; mkdir -p "$OUT/run" "$OUT/log" "$OUT/ws"; chmod 700 "$OUT/run"; rm -f "$OUT"/requests.jsonl; cp -r "$HERE/html-preview/." "$OUT/ws/"
cp "$HERE/red.png" "$OUT/ws/img/red.png"
XDG_RUNTIME_DIR="$OUT/run" CSB_LOG_DIR="$OUT/log" CSB_STARS="$OUT/log/stars.json" CS_TMUX_SOCKET="$OUT/run/no-tmux" python3 "$HERE/html-preview-serve.py" "$REPO" "$OUT" "$CSB_PORT" & PY=$!
trap 'kill $PY 2>/dev/null' EXIT
for _ in $(seq 50); do [ -e "$OUT/run/controller-staff-board/act-token-$CSB_PORT" ] && break; sleep 0.1; done
TIMEOUT=${TIMEOUT:-120} "$HERE/run.sh" "$HERE/html-preview.js" "$OUT" "http://127.0.0.1:$CSB_PORT/app.html"
python3 - "$OUT/html-preview.json" <<'PY'
import json, sys
r = json.load(open(sys.argv[1])); bad = [k for k, v in r["checks"].items() if v is not True]
for k, v in r["checks"].items(): print("  ok  " if v is True else "  FAIL", k)
sys.exit(1 if bad or not r["checks"] else 0)
PY

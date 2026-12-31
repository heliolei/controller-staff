#!/bin/bash
# matrix-one.sh <outdir> "<checks>": some of matrix.js's checks alone, with the same stand-in board and ttyd
set -u
T=$(cd "$(dirname "$0")" && pwd); OUT=$(realpath -m "$1"); rm -rf "$OUT"; mkdir -p "$OUT"
P=17680; export CSB_PORT=$P CSB_ELECTRON_UNIT=csb-test-none.service CHECKS="$2"
node "$T/serve.js" $P "$T/www" >/dev/null 2>&1 & S=$!
env -i HOME="$OUT" PATH=/usr/bin:/bin TERM=xterm-256color ~/.local/bin/ttyd -i 127.0.0.1 -p $((P+1)) -W -t disableLeaveAlert=true -t altClickMovesCursor=false bash --norc --noprofile >"$OUT/ttyd.log" 2>&1 & Y=$!
sleep 1
TIMEOUT=120 "$T/run.sh" "$T/matrix.js" "$OUT" "http://127.0.0.1:$P/app.html" >/dev/null 2>&1
kill $S $Y; cat "$OUT/matrix.jsonl"

#!/bin/bash
# matrix.sh <outdir>: the #67–#87 checks of notes/electron-matrix.md that run without a person, under Xvfb, against a
# stand-in board (www/) on :17680 and a ttyd running a bare bash on :17681. Results: <outdir>/matrix.jsonl.
set -u
T=$(cd "$(dirname "$0")" && pwd); OUT=$(realpath -m "$1"); rm -rf "$OUT"; mkdir -p "$OUT"
P=17680; export CSB_PORT=$P CSB_ELECTRON_UNIT=csb-test-none.service
node "$T/serve.js" $P "$T/www" & S=$!
env -i HOME="$OUT" PATH=/usr/bin:/bin TERM=xterm-256color ~/.local/bin/ttyd -i 127.0.0.1 -p $((P+1)) -W -t disableLeaveAlert=true -t altClickMovesCursor=false bash --norc --noprofile >"$OUT/ttyd.log" 2>&1 & Y=$!
sleep 1
U="http://127.0.0.1:$P/app.html"
LOCK_THEN_TERM=1 TIMEOUT=240 "$T/run.sh" "$T/matrix.js" "$OUT" "$U"
echo "--- electron.json after SIGTERM"; cat "$OUT/cfg/controller-staff-board/electron.json"; echo
MODE=restore TIMEOUT=60 "$T/run.sh" "$T/after.js" "$OUT"
kill $S $Y
P=17690; MODE=up CSB_PORT=$P CSB_ELECTRON_UP="node $T/serve.js $P $T/www 4" TIMEOUT=60 "$T/run.sh" "$T/after.js" "$OUT/up"
cat "$OUT/up/matrix.jsonl" >> "$OUT/matrix.jsonl"; pkill -f "serve.js $P" 2>/dev/null
echo "=== matrix"; cut -c1-200 "$OUT/matrix.jsonl"

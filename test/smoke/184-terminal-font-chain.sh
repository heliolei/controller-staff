#!/bin/bash
# #184 smoke: the terminal font chain reaches xterm.js whole, in the repo layout and in the packaged one.
# ttyd hands each -t value to json-c, which keeps only the first string of a value that starts with a quote; the chain
# was "'Sarasa Term SC', 'Noto Sans Mono CJK SC', monospace" and xterm.js got just "Sarasa Term SC" (a machine without
# Sarasa then measured the cell in a proportional face: letters one cell apart). For each layout this takes the chain
# `board` would pass (no ttyd-font override: a throwaway XDG_CONFIG_HOME), starts a ttyd of its own on 127.0.0.1:17687
# and reads the preferences ttyd sends a client over its WebSocket. Packaged layout: a fake /opt tree (CSB_OPT) with this
# checkout's board installed the way packaging/build.sh does, opened through packaging/csb-board with a throwaway
# XDG_DATA_HOME and HOME. Needs ttyd and node; nothing of the real board, ttyd :7681 or ~/.config is touched.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); TP=
trap '[ -n "$TP" ] && kill "$TP" 2>/dev/null; rm -rf "$T"' EXIT
TTYD="${TTYD:-$(command -v ttyd || echo "$HOME/.local/bin/ttyd")}"
[ -x "$TTYD" ] && command -v node >/dev/null || { echo "SKIP needs ttyd and node"; exit 0; }
PORT=17687
cat >"$T/prefs.mjs" <<'EOF'
const ws = new WebSocket(`ws://127.0.0.1:${process.argv[2]}/ws`, ['tty']); ws.binaryType = 'arraybuffer'
const t = setTimeout(() => { console.log('{}'); process.exit(1) }, 5000)
ws.onopen = () => ws.send(new TextEncoder().encode(JSON.stringify({ AuthToken: '', columns: 80, rows: 24 })))
ws.onmessage = e => { const b = new Uint8Array(e.data); if (b[0] === 0x32) { console.log(new TextDecoder().decode(b.slice(1))); clearTimeout(t); ws.close(); process.exit(0) } }
EOF
chain(){ (C="$T/cfg/controller-staff-board"; eval "$(sed -n '/^font(){/,/; }$/p' "$1")"; font); }
received(){ "$TTYD" -W -i lo -p $PORT -t fontFamily="$1" -t fontSize=15 sleep 5 >/dev/null 2>&1 & TP=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do ss -Hltn "sport = :$PORT" | grep -q . && break; sleep 0.2; done
  node "$T/prefs.mjs" $PORT | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).fontFamily??"")}catch{console.log("")}})'
  kill "$TP" 2>/dev/null; wait "$TP" 2>/dev/null; TP=; }
# the packaged layout: board as build.sh installs it, reached through the launcher's per-user root
O="$T/opt"; mkdir -p "$O/app-root/electron" "$O/electron" "$O/bin" "$T/home"
grep -q 'install -m 755 "$R/board"' "$H/packaging/build.sh" || { echo "FAIL packaging/build.sh no longer installs the repo's board; check where the packaged board comes from"; exit 1; }
install -m 755 "$H/board" "$H/view.sh" "$O/app-root/"; : >"$O/electron/electron"
for f in csb web assets skill-bundle; do mkdir -p "$O/app-root/$f"; done
cp "$H"/electron/*.js "$H/electron/package.json" "$O/app-root/electron/"
CSB_OPT="$O" XDG_DATA_HOME="$T/data" HOME="$T/home" bash "$H/packaging/csb-board" no-such-subcommand >/dev/null 2>&1
P="$T/data/controller-staff-board/app/board"; [ -e "$P" ] || { echo "FAIL the launcher made no $P"; exit 1; }
bad=0
for layout in "repo:$H/board" "packaged:$P"; do
  name="${layout%%:*}"; f="${layout#*:}"; c="$(chain "$f")"; got="$(received "$c")"
  if [ "$got" != "$c" ]; then echo "FAIL $name: board passes \"$c\", ttyd hands xterm.js \"$got\""; bad=1
  elif case "$c" in "Sarasa Term SC,"*monospace) false;; esac; then echo "FAIL $name: chain \"$c\" does not start with Sarasa Term SC and end with monospace"; bad=1
  else echo "PASS $name: xterm.js gets the whole chain \"$got\""; fi
done
exit $bad

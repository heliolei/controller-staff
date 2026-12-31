#!/bin/bash
# #237 smoke (B301): on a machine without tmux, /api/health must answer (200, tmux reported missing) and the page must
# not show the "board server down" alert. A private copy of csb/ and web/dist/ serves a throwaway state on its own port
# with a PATH that holds python3 only (no tmux anywhere on it); nothing of the user's (state, logs, runtime dir, tmux
# server) is touched. The page is loaded in headless Chrome (no window, no X display) for 20 s of its own time, enough
# for four health polls; its DOM must have no #outage card and no "board server down" chip.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d); PORT=$((17000 + RANDOM % 2000)); fail=0; SP=
trap '[ -n "$SP" ] && { kill $SP 2>/dev/null; wait $SP 2>/dev/null; }; rm -rf "$T"' EXIT
mkdir -p "$T/root/web" "$T/bin" "$T/run" "$T/state" "$T/home" "$T/skill/releases"
cp -r "$H/csb" "$T/root/csb"; cp -r "$H/web/dist" "$T/root/web/dist"
printf '# registry\n' >"$T/skill/releases/instances.tsv"
ln -s "$(command -v python3)" "$T/bin/python3"
printf '{"generated":"","workspaces":{},"head":null}\n' >"$T/root/board.json"
( cd "$T/root" && exec env -i HOME="$T/home" PATH="$T/bin" XDG_RUNTIME_DIR="$T/run" CSB_LOG_DIR="$T/state" CS_STATE_DIR="$T/state" \
  CSB_HEALTH_DIR="$T/state" CS_TMUX_SOCKET="$T/no-tmux" CS_SKILL_ROOT="$T/skill" python3 csb/server.py "$PORT" ) >"$T/server.out" 2>&1 & SP=$!
for _ in $(seq 50); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.1; done
ok() { echo "PASS $1"; }; bad() { echo "FAIL $1"; fail=1; }

if PATH="$T/bin" command -v tmux >/dev/null; then bad "the server's PATH has a tmux: the pit is not set"; fi
c=$(curl -s -o "$T/h.json" -w '%{http_code}' "http://127.0.0.1:$PORT/api/health")
if [ "$c" = 200 ]; then ok "/api/health answers 200 with no tmux on PATH"; else bad "/api/health: http ${c:-none} (server log: $(tail -n 3 "$T/server.out" | tr '\n' ' '))"; fi
if [ "$c" = 200 ]; then
  r=$(jq -r '"\(.up) \(.tmux) \(.sessions) \(.ever_seen)"' "$T/h.json" 2>&1)
  [ "$r" = "false missing 0 false" ] && ok "health says tmux missing: up/tmux/sessions/ever_seen = $r" || bad "health fields up/tmux/sessions/ever_seen = $r"
fi
c=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/setup")
[ "$c" = 200 ] && ok "/api/setup answers 200" || bad "/api/setup: http $c"

prof=$(mktemp -d "$T/prof.XXXX")
timeout 60 google-chrome --headless=new --no-first-run --disable-gpu --user-data-dir="$prof" --window-size=1600,1000 \
  --virtual-time-budget=20000 --dump-dom "http://127.0.0.1:$PORT/" >"$T/dom.html" 2>/dev/null
if ! grep -q 'id="home"' "$T/dom.html"; then bad "the page did not render its home page"
elif grep -q 'id="outage"\|board server down\|Board server not responding\|board server is not responding' "$T/dom.html"; then bad "the page shows the board-server-down alert"
else ok "the page shows the home page and no board-server-down alert after 20 s"; fi
grep -q 'tmux' "$T/dom.html" && grep -q 'setup-status' "$T/dom.html" && ok "Setup status is on the page" || bad "no Setup status on the page"
exit $fail

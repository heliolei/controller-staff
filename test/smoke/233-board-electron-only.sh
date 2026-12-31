#!/bin/bash
# #233 smoke: the board has one window host (Electron); ttyd is found on PATH too; a missing ttyd or Electron, or a board
# port held by another program, makes board up / open / status say so and exit non-zero.
# Six pits: 1 no Chrome, Electron installed -> board open starts the board and an Electron window · 2 no Electron -> one
# line on how to install it, rc 1, nothing started · 3 ttyd only on PATH · 4 no ttyd -> rc 1, a running board untouched
# · 5 7681 held by another program, also one whose pid ss does not show (a root ttyd.service) · 6 the existing start
# paths (board open electron [URL], board host electron, board status, board down, /api/window).
# Isolation: a private network namespace (own 127.0.0.1, so 7680 / 7681 are free even with a real board running), a
# private pid namespace, fake systemctl / systemd-run (no real user unit is touched), a throwaway HOME and
# XDG_RUNTIME_DIR, a private tmux socket. Xvfb runs outside the namespaces: inside a private pid namespace it cannot see
# the real display lock holders, takes their display for stale and unlinks their /tmp/.X11-unix socket.
# Needs: unshare (user + net namespaces), Xvfb, xwininfo, ttyd (TTYD_BIN, else ~/.local/bin/ttyd, else PATH),
# electron/node_modules (pit 1, 6 and 7a are skipped without it). Usage: test/smoke/233-board-electron-only.sh
# #234 adds pit 7 (chrome-sandbox not root 4755 where user namespaces are closed: board open / host refuse with the
# chown / chmod line; CSB_PROC_SYS stands in for /proc/sys) and pit 8 (an Electron that quits right after it starts:
# board open rc 1 with electron.log's FATAL line; a second start handed to the running window stays rc 0), both on a
# fake Electron in an app copy where the real one is not needed.
# #236 adds pits 9-11 on the packaged layout (what packaging/csb-board builds from a fake /opt, CSB_OPT: the per-user
# electron is a link into /opt, with no chrome-sandbox beside it): 9 /opt's helper root 4755 -> the window opens; 10 a
# 0755 or missing helper -> refused, naming /opt's file; 11 started from the desktop (stderr not a terminal) -> the
# reason also goes to a notification (fake notify-send, else a fake gdbus).
set -u
W=$(cd "$(dirname "$0")/../.." && pwd); SELF="$W/test/smoke/$(basename "$0")"
if [ -z "${CSB233_INNER:-}" ]; then
  REALTTYD="${TTYD_BIN:-}"; [ -n "$REALTTYD" ] || { [ -x "$HOME/.local/bin/ttyd" ] && REALTTYD="$HOME/.local/bin/ttyd"; } || true
  [ -n "$REALTTYD" ] || REALTTYD="$(command -v ttyd || true)"
  [ -x "$REALTTYD" ] || { echo "SKIP no ttyd binary (TTYD_BIN=)"; exit 0; }
  unshare -rn true 2>/dev/null || { echo "SKIP no unprivileged user + network namespaces"; exit 0; }
  T=$(mktemp -d); trap 'kill $XV 2>/dev/null; rm -rf "$T"' EXIT
  # an explicit display number of 90 or above whose lock and socket do not exist (no -displayfd: it picks low numbers
  # and judges locks itself); the files of other displays are never touched
  D=""; for n in $(seq 90 99); do [ -e /tmp/.X$n-lock ] || [ -e /tmp/.X11-unix/X$n ] || { D=$n; break; }; done
  [ -n "$D" ] || { echo "SKIP no free display in :90-:99"; exit 0; }
  Xvfb :$D -screen 0 1400x900x24 -nolisten tcp >/dev/null 2>&1 & XV=$!
  for i in $(seq 50); do [ -e /tmp/.X11-unix/X$D ] && break; sleep 0.1; done
  DISPLAY=:$D CSB233_INNER=1 T="$T" REALTTYD="$REALTTYD" UID0=$(id -u) GID0=$(id -g) timeout 300 \
    unshare -rn --pid --fork --mount-proc sh -c 'ip link set lo up && exec unshare -U --map-user="$UID0" --map-group="$GID0" bash "$0"' "$SELF"
  exit $?
fi
mkdir -p "$T/fakebin"
cat >"$T/fakebin/systemd-run" <<'FAKE'
#!/bin/bash
# fake systemd-run --user: runs the command as a detached process group, records its pid under $FS/units/<unit>.pid
FS=${FAKE_SYSTEMD:?}; mkdir -p "$FS/units"; unit=""; wd="$PWD"; out=/dev/null; envs=()
while [ $# -gt 0 ]; do case "$1" in
  --) shift; break;;
  --unit=*) unit="${1#--unit=}";;
  -p) shift; case "$1" in WorkingDirectory=*) wd="${1#*=}";; StandardOutput=truncate:*) out="${1#StandardOutput=truncate:}"; : >"$out";; StandardOutput=append:*) out="${1#StandardOutput=append:}";; esac;;
  -E) shift; envs+=("$1");;
  *) ;;
esac; shift; done
[ -n "$unit" ] || unit="run-$RANDOM"; echo "$unit $*" >>"$FS/calls.log"
( cd "$wd" && exec setsid env -i HOME="$HOME" XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" DISPLAY="${DISPLAY:-}" LANG=C.UTF-8 "${envs[@]}" "$@" >>"$out" 2>&1 ) & echo $! >"$FS/units/$unit.pid"
exit 0
FAKE
cat >"$T/fakebin/systemctl" <<'FAKE'
#!/bin/bash
# fake systemctl: --user units are the fake systemd-run's process groups; the system ttyd.service is $FAKE_SYS_TTYD
FS=${FAKE_SYSTEMD:?}; user=0; quiet=0; a=()
for x in "$@"; do case "$x" in --user) user=1;; --quiet) quiet=1;; --no-legend) ;; *) a+=("$x");; esac; done
alive(){ local p; p=$(cat "$FS/units/$1.pid" 2>/dev/null) && kill -0 "$p" 2>/dev/null; }
case "${a[0]}" in
  show-environment) [ -n "${FAKE_NO_SYSTEMD:-}" ] && exit 1; echo PATH=$PATH; exit 0;;
  stop) for u in "${a[@]:1}"; do u=${u%.service}; p=$(cat "$FS/units/$u.pid" 2>/dev/null) && { kill -TERM -- "-$p" 2>/dev/null; for i in $(seq 20); do kill -0 "$p" 2>/dev/null || break; sleep 0.1; done; kill -KILL -- "-$p" 2>/dev/null; }; rm -f "$FS/units/$u.pid"; done; exit 0;;
  reset-failed) exit 0;;
  is-active) u=${a[1]%.service}
    if [ $user = 0 ]; then s=${FAKE_SYS_TTYD:-inactive}; [ "$u" = ttyd ] || s=inactive; else alive "$u" && s=active || s=inactive; fi
    [ $quiet = 1 ] || echo "$s"; [ "$s" = active ];;
  list-units) for f in "$FS"/units/*.pid; do [ -e "$f" ] || continue; u=$(basename "$f" .pid); case "$u" in ${a[1]%.service}) alive "$u" && echo "$u.service loaded active running";; esac; done; exit 0;;
  show) echo "";;
  *) exit 0;;
esac
FAKE
cat >"$T/fakebin/ss" <<'FAKE'
#!/bin/bash
# real ss; with FAKE_SS_HIDE=<port> the users:(…) of that port's sockets are dropped, as an unprivileged user sees a root socket
if [ -n "${FAKE_SS_HIDE:-}" ]; then /usr/bin/ss "$@" | sed -E "/:${FAKE_SS_HIDE}[[:space:]]/ s/[[:space:]]*users:\(\(.*\)\)//"; else exec /usr/bin/ss "$@"; fi
FAKE
cat >"$T/fakebin/google-chrome" <<'FAKE'
#!/bin/bash
echo "LAUNCHED $*" >>"${FAKE_SYSTEMD:?}/chrome.log"; exit 0
FAKE
chmod +x "$T"/fakebin/*; BASEPATH="$T/fakebin:/usr/local/bin:/usr/bin:/bin"
HAVE_EL=0; [ -x "$W/electron/node_modules/electron/dist/electron" ] && HAVE_EL=1
pass=0; fail=0; ok(){ echo "PASS $*"; pass=$((pass+1)); }; no(){ echo "FAIL $*"; fail=$((fail+1)); }
fresh(){ # fresh sandbox: HOME, runtime dir, fake systemd state; $1 = with ttyd in ~/.local/bin (1/0)
  for f in "${FAKE_SYSTEMD:-/nonexistent}"/units/*.pid; do [ -e "$f" ] && kill -KILL -- "-$(cat "$f")" 2>/dev/null; done
  C=$T/case-$1; rm -rf "$C"; mkdir -p "$C/home/.local/bin" "$C/run" "$C/fs"; chmod 700 "$C/run"
  [ "$2" = 1 ] && ln -s "$REALTTYD" "$C/home/.local/bin/ttyd"
  export HOME="$C/home" XDG_RUNTIME_DIR="$C/run" FAKE_SYSTEMD="$C/fs" CS_TMUX_SOCKET="$C/tmux.sock" PATH="$BASEPATH"
  unset FAKE_SYS_TTYD FAKE_SS_HIDE TTYD XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME DBUS_SESSION_BUS_ADDRESS WAYLAND_DISPLAY TMUX GIO_LAUNCHED_DESKTOP_FILE CSB_DESKTOP CSB_NOTE_ERR
}
units(){ for f in "$FAKE_SYSTEMD"/units/*.pid; do [ -e "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null && basename "$f" .pid; done | sort | tr '\n' ' '; }
listening(){ [ -n "$(/usr/bin/ss -Hltn "sport = :$1")" ]; }

if [ $HAVE_EL = 1 ]; then
echo "== pit 1: no Chrome, Electron installed: board open starts the board and an Electron window"
fresh 1 1; o=$("$W/board" open 2>&1); rc=$?; sleep 6
echo "$o" | sed 's/^/  | /'; echo "  units: $(units)"
[ $rc = 0 ] && ok "rc 0" || no "rc $rc"
units | grep -q csb-electron- && ok "an Electron unit runs" || no "no Electron unit"
pgrep -f "dist/electron $W/electron" >/dev/null && ok "Electron process from the worktree runs" || no "no Electron process"
xwininfo -root -tree -display $DISPLAY 2>/dev/null | grep -q '"Controller-Staff Board' && ok "a 'Controller-Staff Board' window on the Xvfb display" || no "no board window on $DISPLAY ($(xwininfo -root -tree -display $DISPLAY 2>/dev/null | grep -c '"'))"
units | grep -q csb-server && listening 7680 && ok "csb-server up on 7680 (board up ran first)" || no "server not up"
[ ! -e "$FAKE_SYSTEMD/chrome.log" ] && ok "google-chrome never called" || no "google-chrome called: $(cat $FAKE_SYSTEMD/chrome.log)"
echo "== pit 6 (regression, on the running board of pit 1): the user's start paths"
nw(){ xwininfo -root -tree -display $DISPLAY 2>/dev/null | grep -c '"Controller-Staff Board'; }
w0=$(nw); o=$("$W/board" open electron 2>&1); rc=$?; sleep 3; w1=$(nw)
[ $rc = 0 ] && [ "$w1" -gt "$w0" ] && ok "board open electron (desktop launcher, csb-board) rc 0, board windows $w0 -> $w1 (handed to the running Electron)" || no "board open electron rc $rc windows $w0 -> $w1: $o"
o=$("$W/board" open electron 'http://127.0.0.1:7680/app.html#ws=x&t=y' 2>&1); rc=$?; [ $rc = 0 ] && ok "board open electron <URL> (notification link) rc 0" || no "board open electron URL rc $rc: $o"
o=$("$W/board" open 'http://127.0.0.1:7680/app.html#ws=x' 2>&1); rc=$?; [ $rc = 0 ] && ok "board open <URL> rc 0" || no "board open URL rc $rc: $o"
o=$("$W/board" open chrome 2>&1); rc=$?; echo "  | $o"; [ $rc != 0 ] && [ -n "$o" ] && ok "board open chrome rc $rc with a line" || no "board open chrome rc $rc"
o=$("$W/board" open https://example.org 2>&1); rc=$?; [ $rc = 2 ] && ok "board open <foreign URL> refused rc 2" || no "foreign URL rc $rc"
o=$("$W/board" host 2>&1); echo "$o" | grep -q '^host: electron' && ok "board host: $o" || no "board host: $o"
o=$("$W/board" host electron 2>&1); rc=$?; grep -q "^Exec=\"$W/board\" open$" "$HOME/.local/share/applications/controller-staff-board.desktop" && [ $rc = 0 ] && ok "board host electron writes a launcher with Exec=\".../board\" open" || no "launcher: rc $rc $o"
o=$("$W/board" host chrome 2>&1); rc=$?; [ $rc = 2 ] && ok "board host chrome rc 2: $o" || no "board host chrome rc $rc"
o=$("$W/board" status 2>&1); echo "$o" | sed 's/^/  | /'; echo "$o" | grep -q WARNING && no "status warns on a healthy board" || ok "status: no WARNING on a healthy board"
n0=$(wc -l <"$FAKE_SYSTEMD/calls.log")
tok=$(cat "$XDG_RUNTIME_DIR"/controller-staff-board/act-token-7680 2>/dev/null)
r=$(curl -s -m 5 -X POST -H 'Origin: http://127.0.0.1:7680' -H 'Content-Type: application/json' -d '{"ws":"nope","target":"","host":"chrome"}' http://127.0.0.1:7680/api/window); echo "  | /api/window unknown ws: $r"
echo "$r" | grep -q 'unknown workspace' && ok "/api/window still checks the workspace" || no "/api/window: $r"
pkill -f "dist/electron $W/electron"; sleep 1
o=$("$W/board" down 2>&1); sleep 1; [ -z "$(units | grep -E 'csb-(server|ttyd|refresh)')" ] && ! listening 7680 && ! listening 7681 && ok "board down stops the three units" || no "after down: $(units)"
[ ! -e "$FAKE_SYSTEMD/chrome.log" ] && ok "google-chrome never called in pit 6" || no "google-chrome called"

else echo "SKIP pit 1 and 6: no electron/node_modules (cd electron && npm install)"; fi

echo "== pit 2: Electron not installed: board open says how to install it, rc != 0, nothing started"
fresh 2 1; A=$T/app-noel; rm -rf "$A"; mkdir -p "$A/electron"; for f in board view.sh csb web assets; do ln -s "$W/$f" "$A/$f"; done; cp "$W"/electron/*.js "$W/electron/package.json" "$A/electron/"
o=$("$A/board" open 2>&1); rc=$?; echo "  | $o"
[ $rc != 0 ] && ok "rc $rc" || no "rc 0"
echo "$o" | grep -q 'npm install' && ok "the line says how to install Electron" || no "no install line"
[ -z "$(units)" ] && ok "no unit started" || no "units started: $(units)"
o=$("$A/board" host electron 2>&1); rc=$?; [ $rc != 0 ] && [ ! -e "$HOME/.local/share/applications/controller-staff-board.desktop" ] && ok "board host electron refuses too (rc $rc), no launcher" || no "host electron rc $rc"

echo "== pit 3: ttyd only on PATH (as apt puts it in /usr/bin): board up uses it"
fresh 3 0; mkdir -p "$C/usrbin"; ln -s "$REALTTYD" "$C/usrbin/ttyd"; export PATH="$BASEPATH:$C/usrbin"
o=$("$W/board" up 2>&1); rc=$?; sleep 1.5; echo "$o" | sed 's/^/  | /'
[ $rc = 0 ] && ok "rc 0" || no "rc $rc"
grep -q "^csb-ttyd $C/usrbin/ttyd " "$FAKE_SYSTEMD/calls.log" && ok "csb-ttyd runs $C/usrbin/ttyd" || no "csb-ttyd command: $(grep csb-ttyd $FAKE_SYSTEMD/calls.log | cut -c1-80)"
listening 7681 && units | grep -q csb-ttyd && ok "7681 listening, csb-ttyd alive" || no "ttyd not up"
"$W/board" down >/dev/null 2>&1

echo "== pit 4: no ttyd anywhere: board up rc != 0, says what to do, a running board is left alone"
fresh 4 1; "$W/board" up >/dev/null 2>&1; sleep 1; before=$(units); rm "$HOME/.local/bin/ttyd"
o=$("$W/board" up 2>&1); rc=$?; sleep 0.5; echo "  | $o"
[ $rc != 0 ] && ok "rc $rc" || no "rc 0"
echo "$o" | grep -q 'apt install ttyd' && ok "the line says how to install ttyd" || no "no install hint"
[ "$(units)" = "$before" ] && ok "the board that ran is untouched ($before)" || no "units changed: $before -> $(units)"
o=$("$W/board" ttyd 2>&1); rc=$?; [ $rc != 0 ] && units | grep -q csb-ttyd && ok "board ttyd also refuses (rc $rc), csb-ttyd kept" || no "board ttyd rc $rc"
[ $HAVE_EL = 1 ] && { o=$("$W/board" open 2>&1); rc=$?; [ $rc = 0 ] && ok "board open on a running board still opens (rc 0)" || no "open rc $rc: $o"; }
pkill -f "dist/electron $W/electron"; "$W/board" down >/dev/null 2>&1
if [ $HAVE_EL = 1 ]; then fresh 4b 0; o=$("$W/board" open 2>&1); rc=$?; echo "  | $o"; [ $rc != 0 ] && echo "$o" | grep -q 'ttyd not found' && [ -z "$(units)" ] && ok "board open with no ttyd and no board: rc $rc, the ttyd line, nothing started" || no "open/no ttyd: rc $rc units $(units)"; fi

echo "== pit 5a: 7681 held by another user-level program"
fresh 5a 1; python3 -c 'import socket,time;s=socket.socket();s.bind(("127.0.0.1",7681));s.listen();time.sleep(60)' & HOG=$!; sleep 0.5
o=$("$W/board" up 2>&1); rc=$?; echo "  | $o"
[ $rc != 0 ] && echo "$o" | grep -q "port 7681 is held by another program: pid $HOG" && ok "board up rc $rc names port 7681 and pid $HOG" || no "board up rc $rc: $o"
o=$("$W/board" status 2>&1); echo "$o" | sed 's/^/  | /'; echo "$o" | grep -q "WARNING: port 7681 is not held by csb-ttyd.service" && ok "status warns" || no "status does not warn"
kill $HOG; wait $HOG 2>/dev/null
echo "== pit 5b: 7681 held by a process whose pid we cannot see (root ttyd.service: ss shows no users)"
fresh 5b 1; export FAKE_SS_HIDE=7681 FAKE_SYS_TTYD=active
python3 -c 'import socket,time;s=socket.socket();s.bind(("127.0.0.1",7681));s.listen();time.sleep(60)' & HOG=$!; sleep 0.5
o=$("$W/board" up 2>&1); rc=$?; echo "  | $o"
[ $rc != 0 ] && echo "$o" | grep -q "a process you cannot see" && echo "$o" | grep -q "sudo systemctl disable --now ttyd" && ok "board up rc $rc, says it is not visible and how to stop ttyd.service" || no "board up rc $rc: $o"
o=$("$W/board" status 2>&1); echo "$o" | sed 's/^/  | /'; echo "$o" | grep -q "WARNING: port 7681 is not held by csb-ttyd.service but by a process you cannot see" && ok "status warns" || no "status does not warn"
echo "== pit 5c: same, while csb-ttyd 'runs' (unit active) but the port is the hidden holder's"
"$W/board" server >/dev/null 2>&1; FAKE_SYSTEMD=$FAKE_SYSTEMD systemd-run --user --unit=csb-ttyd -- sleep 60; sleep 0.3
o=$("$W/board" status 2>&1); echo "$o" | grep -q "WARNING: port 7681 is not held by csb-ttyd.service" && ok "status warns even with csb-ttyd active (no visible pid)" || no "5c: $o"
kill $HOG; wait $HOG 2>/dev/null; "$W/board" down >/dev/null 2>&1

# an app copy whose Electron is a script (pit 7 / 8): $1 = directory; ./mode picks what the fake Electron does
fakeapp(){ local A="$1"; rm -rf "$A"; mkdir -p "$A/electron/node_modules/electron/dist" "$A/sys/kernel" "$A/sys/user"
  for f in board view.sh csb web assets; do ln -s "$W/$f" "$A/$f"; done; cp "$W"/electron/*.js "$W/electron/package.json" "$A/electron/"
  cat >"$A/electron/node_modules/electron/dist/electron" <<'FAKEEL'
#!/bin/bash
# fake Electron: what it does is in <app>/mode (env is not passed through the fake systemd-run)
case "$(cat "$(dirname "$0")/../../../../mode" 2>/dev/null)" in
  suid) echo "[1234:1212/170000.000000:FATAL:setuid_sandbox_host.cc(158)] The SUID sandbox helper binary was found, but is not configured correctly. Rather than run without sandboxing I'm aborting now. You need to make sure that $(dirname "$0")/chrome-sandbox is owned by root and has mode 4755."; exit 133;;
  crash) echo "loading the app"; echo "Error: cannot open display"; exit 1;;
  handoff) exit 0;;
  *) exec sleep 300;;
esac
FAKEEL
  chmod +x "$A/electron/node_modules/electron/dist/electron"; : >"$A/electron/node_modules/electron/dist/chrome-sandbox"; chmod 755 "$A/electron/node_modules/electron/dist/chrome-sandbox"
  echo 1 >"$A/sys/kernel/apparmor_restrict_unprivileged_userns"; echo 1 >"$A/sys/kernel/unprivileged_userns_clone"; echo 65536 >"$A/sys/user/max_user_namespaces"; }

echo "== pit 7: chrome-sandbox not root 4755 where user namespaces are closed (Ubuntu 24.04+ AppArmor setting)"
fresh 7 1; F=$T/app-7; fakeapp "$F"
if [ $HAVE_EL = 1 ]; then
  WSB="$(readlink -f "$W/electron/node_modules/electron/dist")/chrome-sandbox"   # the real file (electron/node_modules may be a link)
  o=$(CSB_PROC_SYS="$F/sys" "$W/board" open 2>&1); rc=$?; echo "  | $o"
  [ $rc = 1 ] && echo "$o" | grep -qF "sudo chown root:root $WSB && sudo chmod 4755 $WSB" && ok "7a real Electron, user-owned 0755 chrome-sandbox: board open rc 1 with the chown / chmod line (full path)" || no "7a rc $rc: $o"
  [ -z "$(units)" ] && ok "7a nothing started (no board, no window)" || no "7a units started: $(units)"
  o=$(CSB_PROC_SYS="$F/sys" "$W/board" host electron 2>&1); rc=$?; [ $rc = 1 ] && [ ! -e "$HOME/.local/share/applications/controller-staff-board.desktop" ] && ok "7a board host electron refuses too (rc 1), no launcher" || no "7a host rc $rc"
  o=$("$W/board" open 2>&1); rc=$?; [ $rc = 0 ] && echo "$o" | grep -q '^electron window: unit' && ok "7a same Electron with this machine's /proc/sys (user namespaces open): board open rc 0 (behaviour unchanged here)" || no "7a real /proc/sys rc $rc: $o"
  pkill -f "dist/electron $W/electron"; sleep 0.5; "$W/board" down >/dev/null 2>&1
else echo "SKIP 7a: no electron/node_modules"; fi
fresh 7b 1; N=$T/app-noel7; rm -rf "$N"; mkdir -p "$N/electron"; for f in board view.sh csb web assets; do ln -s "$W/$f" "$N/$f"; done; cp "$W"/electron/*.js "$W/electron/package.json" "$N/electron/"
o=$(CSB_PROC_SYS="$F/sys" "$N/board" open 2>&1); rc=$?; echo "  | $o"
[ $rc = 1 ] && [ "$(echo "$o" | wc -l)" = 1 ] && echo "$o" | grep -qF "npm install && node node_modules/electron/install.js && sudo chown root:root $N/electron/node_modules/electron/dist/chrome-sandbox && sudo chmod 4755" && ok "7b no Electron, namespaces closed: one line, npm install and the chown / chmod in one command" || no "7b rc $rc: $o"
o=$("$N/board" open 2>&1); echo "$o" | grep -q 'sudo' && no "7b namespaces open: the line asks for sudo: $o" || ok "7b namespaces open: the line has no sudo (as before)"
for k in "kernel/unprivileged_userns_clone 0" "user/max_user_namespaces 0"; do fresh 7c 1; G=$T/app-7c; fakeapp "$G"; echo 0 >"$G/sys/kernel/apparmor_restrict_unprivileged_userns"; echo "${k#* }" >"$G/sys/${k% *}"
  o=$(CSB_PROC_SYS="$G/sys" "$G/board" open 2>&1); rc=$?; [ $rc = 1 ] && echo "$o" | grep -q 'sudo chown root:root' && ok "7c ${k% *} = ${k#* }: refused with the line too" || no "7c ${k% *}: rc $rc $o"; done
fresh 7d 1; "$W/board" up >/dev/null 2>&1; sleep 1; G=$T/app-7d; fakeapp "$G"; chmod 4755 "$G/electron/node_modules/electron/dist/chrome-sandbox"; echo stay >"$G/mode"
o=$(CSB_PROC_SYS="$G/sys" unshare -r "$G/board" open 2>&1); rc=$?; echo "  | $o"
[ $rc = 0 ] && echo "$o" | grep -q '^electron window: unit' && ok "7d chrome-sandbox root 4755 (seen as root in a user namespace), namespaces closed: board open rc 0" || no "7d rc $rc: $o"
for f in "$FAKE_SYSTEMD"/units/csb-electron-*.pid; do [ -e "$f" ] && kill -- "-$(cat "$f")" 2>/dev/null; done; "$W/board" down >/dev/null 2>&1

echo "== pit 8: Electron quits right after it starts"
fresh 8 1; "$W/board" up >/dev/null 2>&1; sleep 1; F=$T/app-8; fakeapp "$F"; echo 0 >"$F/sys/kernel/apparmor_restrict_unprivileged_userns"; export CSB_PROC_SYS="$F/sys"
echo suid >"$F/mode"; o=$("$F/board" open 2>&1); rc=$?; echo "$o" | sed 's/^/  | /'
[ $rc = 1 ] && echo "$o" | grep -q 'quit right after it started' && echo "$o" | grep -q 'FATAL:setuid_sandbox_host' && ok "8a sandbox FATAL: rc 1, the FATAL line from electron.log on screen" || no "8a rc $rc"
echo "$o" | grep -qF "sudo chown root:root $F/electron/node_modules/electron/dist/chrome-sandbox && sudo chmod 4755" && ok "8a and the chown / chmod line (the pre-check passed: namespaces open by /proc/sys, Chromium disagreed)" || no "8a no fix line"
echo crash >"$F/mode"; o=$("$F/board" open 2>&1); rc=$?; echo "$o" | sed 's/^/  | /'
[ $rc = 1 ] && echo "$o" | grep -q 'cannot open display' && ! echo "$o" | grep -q 'sudo' && ok "8b any early quit without FATAL: rc 1, electron.log's last lines, no sandbox hint" || no "8b rc $rc"
echo handoff >"$F/mode"; o=$("$F/board" open 2>&1); rc=$?; [ $rc = 1 ] && ok "8c quits at once with nothing running to hand over to: rc 1" || no "8c rc $rc: $o"
echo stay >"$F/mode"; o=$("$F/board" open 2>&1); rc=$?; [ $rc = 0 ] && echo "$o" | grep -q '^electron window: unit' && ok "8d stays up: rc 0, 'electron window: unit …'" || no "8d rc $rc: $o"
echo handoff >"$F/mode"; o=$("$F/board" open 'http://127.0.0.1:7680/app.html#ws=x' 2>&1); rc=$?; [ $rc = 0 ] && echo "$o" | grep -q 'handed to the board window already running' && ok "8e a second start handed to the running window: rc 0, says so" || no "8e rc $rc: $o"
echo "== pit 12: the same with no systemd user manager (B300): the window is a plain process, watched the same way"
export FAKE_NO_SYSTEMD=1; for f in "$FAKE_SYSTEMD"/units/csb-electron-*.pid; do [ -e "$f" ] && kill -- "-$(cat "$f")" 2>/dev/null; done; sleep 0.3
echo suid >"$F/mode"; o=$("$F/board" open 2>&1); rc=$?; echo "$o" | sed 's/^/  | /'
[ $rc = 1 ] && echo "$o" | grep -q 'quit right after it started' && echo "$o" | grep -q 'FATAL:setuid_sandbox_host' && ok "12a sandbox FATAL: rc 1 with the FATAL line" || no "12a rc $rc: $o"
echo stay >"$F/mode"; o=$("$F/board" open 2>&1); rc=$?; p12=$(sed -n 's/^electron window: pid \([0-9]*\) .*/\1/p' <<<"$o")
[ $rc = 0 ] && [ -n "$p12" ] && sleep 0.5 && kill -0 "$p12" && ok "12b stays up: rc 0, its pid named, still there after board open has ended" || no "12b rc $rc: $o"
[ -n "$p12" ] && kill -- "-$p12" 2>/dev/null; unset FAKE_NO_SYSTEMD
unset CSB_PROC_SYS; for f in "$FAKE_SYSTEMD"/units/csb-electron-*.pid; do [ -e "$f" ] && kill -- "-$(cat "$f")" 2>/dev/null; done; "$W/board" down >/dev/null 2>&1

# the packaged layout (#236): what csb-board builds from /opt on an installed .deb. Its per-user electron/.../dist/electron
# is a link into /opt and has no chrome-sandbox beside it; Chromium takes the helper from the real binary's directory.
# $1 = name, $2 = mode of /opt's chrome-sandbox ("" = none). Sets O (fake /opt) and UA (the per-user app root).
optapp(){ O="$T/opt-$1"; rm -rf "$O"; mkdir -p "$O/app-root/electron" "$O/app-root/skill-bundle" "$O/electron" "$O/bin" "$O/sys/kernel" "$O/sys/user"
  for f in board view.sh csb web assets; do ln -s "$W/$f" "$O/app-root/$f"; done
  cp "$W"/electron/*.js "$W/electron/package.json" "$O/app-root/electron/"
  printf '#!/bin/bash\n# fake Electron of the packaged layout: stays up\nexec sleep 300\n' >"$O/electron/electron"; chmod +x "$O/electron/electron"
  [ -n "$2" ] && { : >"$O/electron/chrome-sandbox"; chmod "$2" "$O/electron/chrome-sandbox"; }; ln -s "$REALTTYD" "$O/bin/ttyd"
  echo 1 >"$O/sys/kernel/apparmor_restrict_unprivileged_userns"; echo 1 >"$O/sys/kernel/unprivileged_userns_clone"; echo 65536 >"$O/sys/user/max_user_namespaces"
  export XDG_DATA_HOME="$T/data-$1"; UA="$XDG_DATA_HOME/controller-staff-board/app"; }
# csb-board as the menu runs it (no arguments), as "root" in a user namespace so /opt's 4755 file reads as root 4755
csbboard(){ CSB_OPT="$O" CSB_PROC_SYS="$O/sys" unshare -r bash "$W/packaging/csb-board" "$@"; }
stopel(){ for f in "$FAKE_SYSTEMD"/units/csb-electron-*.pid; do [ -e "$f" ] && kill -- "-$(cat "$f")" 2>/dev/null; done; }

echo "== pit 13: namespaces closed by AppArmor, but a profile opens them to this Electron (B300)"
fresh 13 1; "$W/board" up >/dev/null 2>&1; sleep 1; G=$T/app-13; fakeapp "$G"; echo stay >"$G/mode"; AD=$T/apparmor.d; mkdir -p "$AD"; E13="$(readlink -f "$G/electron/node_modules/electron/dist/electron")"
op13(){ CSB_APPARMOR_D="$AD" CSB_PROC_SYS="$G/sys" "$G/board" open 2>&1; }
o=$(op13); rc=$?; [ $rc = 1 ] && echo "$o" | grep -q 'sudo chown root:root' && ok "13a no profile: refused as before" || no "13a rc $rc: $o"
printf 'profile other /usr/bin/other flags=(unconfined) {\n  userns,\n}\n' >"$AD/other"; printf 'profile e %s flags=(unconfined) {\n  # userns,\n}\n' "$E13" >"$AD/e"
o=$(op13); rc=$?; [ $rc = 1 ] && ok "13b another program's profile, or one for this Electron without userns: refused" || no "13b rc $rc: $o"
printf 'profile e %s flags=(unconfined) {\n  userns,\n}\n' "$E13" >"$AD/e"
o=$(op13); rc=$?; [ $rc = 0 ] && echo "$o" | grep -q '^electron window: unit' && ok "13c its profile grants userns: the window opens" || no "13c rc $rc: $o"
for f in "$FAKE_SYSTEMD"/units/csb-electron-*.pid; do [ -e "$f" ] && kill -- "-$(cat "$f")" 2>/dev/null; done; sleep 0.3
echo suid >"$G/mode"; o=$(op13); rc=$?; [ $rc = 1 ] && echo "$o" | grep -q 'sudo chown root:root' && ok "13d a profile on disk that is not in force: Electron's own refusal, rc 1 with the fix" || no "13d rc $rc: $o"
echo 0 >"$G/sys/user/max_user_namespaces"; o=$(op13); rc=$?; [ $rc = 1 ] && ! echo "$o" | grep -q 'quit right after' && ok "13e namespaces off for everyone: a profile does not help, refused before the start" || no "13e rc $rc: $o"
"$W/board" down >/dev/null 2>&1

echo "== pit 9: packaged layout (.deb), user namespaces closed, /opt's chrome-sandbox root 4755: the window opens"
fresh 9p 1; "$W/board" up >/dev/null 2>&1; sleep 1; optapp 9 4755
o=$(csbboard 2>&1); rc=$?; echo "$o" | sed 's/^/  | /'
[ -L "$UA/electron/node_modules/electron/dist/electron" ] && [ ! -e "$UA/electron/node_modules/electron/dist/chrome-sandbox" ] && ok "9 layout as installed: the per-user electron is a link into /opt, no chrome-sandbox beside it" || no "9 layout differs: $(ls -l "$UA/electron/node_modules/electron/dist/")"
[ $rc = 0 ] && echo "$o" | grep -q '^electron window: unit' && ok "9 csb-board (the menu's Exec): rc 0, the window unit runs" || no "9 rc $rc: $o"
stopel; "$W/board" down >/dev/null 2>&1

echo "== pit 10: same layout, /opt's chrome-sandbox wrong or missing: refused, naming /opt's file"
fresh 10 1; optapp 10 0755
o=$(csbboard 2>&1); rc=$?; echo "  | $o"
[ $rc = 1 ] && echo "$o" | grep -qF "sudo chown root:root $O/electron/chrome-sandbox && sudo chmod 4755 $O/electron/chrome-sandbox" && ok "10a 0755: rc 1, the chown / chmod line names /opt's file (the one Electron uses)" || no "10a rc $rc: $o"
echo "$o" | grep -qF "$UA/electron/node_modules/electron/dist/chrome-sandbox" && no "10a the line names the per-user link directory" || ok "10a no path under the per-user link directory"
[ -z "$(units)" ] && ok "10a nothing started" || no "10a units started: $(units)"
rm -f "$O/electron/chrome-sandbox"; o=$(csbboard 2>&1); rc=$?; echo "  | $o"
[ $rc = 1 ] && echo "$o" | grep -qF "$O/electron/chrome-sandbox is missing" && ! echo "$o" | grep -q 'chmod 4755' && ok "10b no chrome-sandbox at all: rc 1, says it is missing (no chown / chmod line)" || no "10b rc $rc: $o"
echo "$o" | grep -q 'controller-staff-board package' && ! echo "$o" | grep -q 'npm install' && ok "10b packaged: says to reinstall the package (no npm line)" || no "10b hint: $o"
fresh 10c 1; G=$T/app-10c; fakeapp "$G"; rm -f "$G/electron/node_modules/electron/dist/chrome-sandbox"
o=$(CSB_PROC_SYS="$G/sys" "$G/board" open 2>&1); rc=$?; echo "  | $o"
[ $rc = 1 ] && echo "$o" | grep -qF "$G/electron/node_modules/electron/dist/chrome-sandbox is missing" && echo "$o" | grep -q 'npm install' && ok "10c a checkout without chrome-sandbox: rc 1, missing, the npm reinstall line" || no "10c rc $rc: $o"

echo "== pit 11: started from the desktop (no terminal) and the window cannot open: the reason reaches the desktop as a notification"
printf '#!/bin/bash\n{ echo "notify-send $*"; } >>"$FAKE_SYSTEMD/notify.log"\n' >"$T/fakebin/notify-send"; chmod +x "$T/fakebin/notify-send"
fresh 11 1; optapp 11 0755
csbboard </dev/null >/dev/null 2>"$T/err11"; rc=$?
[ $rc = 1 ] && grep -q 'chrome-sandbox' "$FAKE_SYSTEMD/notify.log" 2>/dev/null && grep -qF "$O/electron/chrome-sandbox" "$FAKE_SYSTEMD/notify.log" && ok "11a csb-board from the menu (stderr not a terminal): rc 1, a notification with the reason and /opt's path" || no "11a rc $rc, notifications: $(cat "$FAKE_SYSTEMD/notify.log" 2>/dev/null)"
[ "$(grep -c '' "$FAKE_SYSTEMD/notify.log")" = 1 ] && ! grep -q 'the board could not start' "$FAKE_SYSTEMD/notify.log" && ok "11a the notification is one line, without the closing 'the board could not start' (B302)" || no "11a notification: $(cat "$FAKE_SYSTEMD/notify.log")"
grep -q 'chrome-sandbox' "$T/err11" && ok "11a the line still goes to stderr (the journal) too" || no "11a stderr: $(cat "$T/err11")"
: >"$FAKE_SYSTEMD/notify.log"; CSB_OPT="$O" CSB_PROC_SYS="$O/sys" script -qec "unshare -r bash $W/packaging/csb-board" /dev/null >/dev/null 2>&1
[ ! -s "$FAKE_SYSTEMD/notify.log" ] && ok "11b the same from a terminal: no notification (the line is on screen)" || no "11b notified from a terminal: $(cat "$FAKE_SYSTEMD/notify.log")"
fresh 11c 1; G=$T/app-11c; fakeapp "$G"
GIO_LAUNCHED_DESKTOP_FILE="$HOME/.local/share/applications/controller-staff-board.desktop" CSB_PROC_SYS="$G/sys" "$G/board" open </dev/null >/dev/null 2>&1; rc=$?
[ $rc = 1 ] && grep -q 'sudo chown root:root' "$FAKE_SYSTEMD/notify.log" 2>/dev/null && ok "11c board host's launcher (Exec board open, GLib's GIO_LAUNCHED_DESKTOP_FILE): rc 1, notified" || no "11c rc $rc: $(cat "$FAKE_SYSTEMD/notify.log" 2>/dev/null)"
fresh 11d 1; "$W/board" up >/dev/null 2>&1; sleep 1; G=$T/app-11d; fakeapp "$G"; echo 0 >"$G/sys/kernel/apparmor_restrict_unprivileged_userns"; echo suid >"$G/mode"
GIO_LAUNCHED_DESKTOP_FILE=x CSB_PROC_SYS="$G/sys" "$G/board" open </dev/null >/dev/null 2>&1; rc=$?
[ $rc = 1 ] && grep -q 'FATAL:setuid_sandbox_host' "$FAKE_SYSTEMD/notify.log" 2>/dev/null && ! grep -q 'the board could not start' "$FAKE_SYSTEMD/notify.log" && ok "11d an Electron that quits at start, from the desktop: rc 1, the FATAL line in the notification" || no "11d rc $rc: $(cat "$FAKE_SYSTEMD/notify.log" 2>/dev/null)"
stopel; "$W/board" down >/dev/null 2>&1
fresh 11e 1; "$W/board" up >/dev/null 2>&1; sleep 1; optapp 11e 4755; csbboard </dev/null >/dev/null 2>&1; rc=$?
[ $rc = 0 ] && [ ! -s "$FAKE_SYSTEMD/notify.log" ] && ok "11e a window that opens, from the desktop: rc 0, no notification" || no "11e rc $rc: $(cat "$FAKE_SYSTEMD/notify.log" 2>/dev/null)"
stopel; "$W/board" down >/dev/null 2>&1
# no notify-send (libnotify-bin is not a dependency): gdbus (libglib2.0-bin) calls org.freedesktop.Notifications.Notify
fresh 11f 1; optapp 11f 0755; NB=$T/nonotify; rm -rf "$NB"; mkdir -p "$NB"
for f in /usr/local/bin/* /usr/bin/* /bin/* "$T"/fakebin/*; do b=${f##*/}; case "$b" in notify-send|gdbus) ;; *) [ -e "$NB/$b" ] || [ -L "$NB/$b" ] || ln -s "$f" "$NB/$b";; esac; done
printf '#!/bin/bash\n{ echo "gdbus $*"; } >>"$FAKE_SYSTEMD/notify.log"\n' >"$NB/gdbus"; chmod +x "$NB/gdbus"
PATH="$NB" CSB_OPT="$O" CSB_PROC_SYS="$O/sys" unshare -r bash "$W/packaging/csb-board" </dev/null >/dev/null 2>&1; rc=$?
[ $rc = 1 ] && grep -q 'gdbus call --session --dest org.freedesktop.Notifications' "$FAKE_SYSTEMD/notify.log" 2>/dev/null && grep -qF "$O/electron/chrome-sandbox" "$FAKE_SYSTEMD/notify.log" && ok "11f no notify-send: gdbus Notify with the reason" || no "11f rc $rc: $(cat "$FAKE_SYSTEMD/notify.log" 2>/dev/null)"
rm -f "$T/fakebin/notify-send"; unset XDG_DATA_HOME

echo "== board up's last line points at board open"
fresh 9 1; o=$("$W/board" up 2>&1); echo "$o" | tail -1 | sed 's/^/  | /'; echo "$o" | tail -1 | grep -qF "$W/board open" && ! echo "$o" | grep -q 'open http' && ok "board up ends with '… $W/board open'" || no "last line: $(echo "$o" | tail -1)"
"$W/board" down >/dev/null 2>&1

fresh end 0
echo "== $pass pass, $fail fail"; [ $fail = 0 ]

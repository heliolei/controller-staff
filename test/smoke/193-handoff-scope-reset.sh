#!/bin/bash
# #193: a second Electron start hands its URLs to the running instance and exits; GNOME Shell then asks systemd for an
# app-controller-staff-board-<pid>.scope for that dead PID, which fails ('resources'). The running instance must reset
# that one scope (and no other). Here GNOME's request is made by hand (StartTransientUnit with the dead PID), under a
# private Xvfb display and throwaway XDG config/data dirs; the user's own windows, profile and electron.json are not
# touched. XDG_RUNTIME_DIR stays real: the reset goes through the user's systemd, as in use.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); EL="$H/electron/node_modules/electron/dist/electron"
T=$(mktemp -d); SLEEPS=()
trap 'kill $X $P1 "${SLEEPS[@]}" 2>/dev/null; systemctl --user reset-failed "$U2" "$U3" 2>/dev/null; rm -rf "$T" 2>/dev/null' EXIT
mkdir -p "$T"/{cfg,data}; echo 'module.exports = () => {};' >"$T/stub.js"
# B299: an explicit display number of 90 or above whose lock and socket do not exist (no -displayfd: it picks low
# numbers and judges other displays' locks itself); the files of other displays are never touched
N=""; for n in $(seq 90 119); do [ -e /tmp/.X$n-lock ] || [ -e /tmp/.X11-unix/X$n ] || { N=$n; break; }; done
[ -n "$N" ] || { echo "SKIP no free display in :90-:119"; exit 0; }
Xvfb :$N -screen 0 1280x800x24 -nolisten tcp >/dev/null 2>&1 & X=$!
for i in $(seq 50); do [ -e /tmp/.X11-unix/X$N ] && break; sleep 0.1; done; echo $N >"$T/display"
run() { exec env -u WAYLAND_DISPLAY DISPLAY=:$(cat "$T/display") XDG_SESSION_TYPE=x11 XDG_CONFIG_HOME="$T/cfg" XDG_DATA_HOME="$T/data" \
  CSB_ELECTRON_DEBUG=1 CSB_ELECTRON_TEST="$T/stub.js" CSB_ELECTRON_UNIT=csb-test-none.service CSB_ELECTRON_UP=true "$EL" "$H/electron" "$@"; }
fake() {   # a failed scope by the name GNOME Shell gives it. GNOME's own failure ('resources': the PID is gone when systemd
  # moves it) is a race systemd 257 no longer lets a caller reproduce (it checks the PID up front), so the scope holds a
  # sleep and fails by RuntimeMaxSec ('timeout'); `reset-failed` treats both the same.
  local u="app-controller\\x2dstaff\\x2dboard-$1.scope"; sleep 30 & local s=$!; SLEEPS+=($s)
  busctl --user call org.freedesktop.systemd1 /org/freedesktop/systemd1 org.freedesktop.systemd1.Manager StartTransientUnit \
    'ssa(sv)a(sa(sv))' "$u" fail 2 PIDs au 1 $s RuntimeMaxUSec t 1000000 0 >/dev/null || echo "FAIL StartTransientUnit $u"; }
run >"$T/first.log" 2>&1 & P1=$!; sleep 6
kill -0 $P1 2>/dev/null || { echo "FAIL first instance did not stay up"; tail -5 "$T/first.log"; exit 1; }
run "http://127.0.0.1:7680/app.html#ws=x" >/dev/null 2>&1 & P2=$!; wait $P2
sleep 1; bash -c 'exit 0' & P3=$!; wait $P3                 # a dead PID that no second start handed over (the control)
U2="app-controller\\x2dstaff\\x2dboard-$P2.scope"; U3="app-controller\\x2dstaff\\x2dboard-$P3.scope"
# Electron (Chromium) asks systemd for app-<app>-<pid>.scope itself at start; the second start is usually gone before
# systemd moves it, so the scope may already be there and failed ('resources', as in use). Fake one only if it is not.
how=real; [ "$(systemctl --user is-failed "$U2")" = failed ] || { how=faked; fake $P2; }; fake $P3; sleep 1.5
[ "$(systemctl --user is-failed "$U2")" = failed ] || { echo "FAIL could not fake the failed scope (is-failed: $(systemctl --user is-failed "$U2"))"; exit 1; }
sleep 5
s2=$(systemctl --user is-failed "$U2"); s3=$(systemctl --user is-failed "$U3")
grep -q 'second start' "$T/first.log" || { echo "FAIL the first instance never saw the second start"; exit 1; }
[ "$s2" != failed ] || { echo "FAIL the handed-over scope is still failed"; exit 1; }
[ "$s3" = failed ] || { echo "FAIL the control scope was reset too ($s3): the reset is not by exact name"; exit 1; }
echo "ok handed-over scope ($how failure) reset ($s2), control scope left failed ($s3)"

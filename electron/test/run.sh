#!/bin/bash
# run.sh <test.js> <outdir> [electron args...]: one Electron instance under its own Xvfb display and XDG dirs, so it
# shares nothing with the user's windows (no Wayland, no profile, no electron.json). Extra env passes through.
set -u
T=$(realpath "$1"); OUT=$(realpath -m "$2"); shift 2
HERE=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$OUT"/{cfg,data,run}; chmod 700 "$OUT/run"
# B299: an explicit display number of 90 or above whose lock and socket do not exist (no -displayfd: it picks low
# numbers and judges other displays' locks itself); the files of other displays are never touched
N=""; for n in $(seq 90 119); do [ -e /tmp/.X$n-lock ] || [ -e /tmp/.X11-unix/X$n ] || { N=$n; break; }; done
[ -n "$N" ] || { echo "run.sh: no free display in :90-:119"; exit 1; }
Xvfb :$N -screen 0 1600x1000x24 -nolisten tcp >/dev/null 2>&1 & X=$!
for i in $(seq 50); do [ -e /tmp/.X11-unix/X$N ] && break; sleep 0.1; done; D=:$N; echo $N >"$OUT/run/display"
# B311: no session bus: over it Chromium asks the user's own systemd for an app-<app>-<pid>.scope, and the scope of a second
# start that is gone by then stays there failed (the running instance resets it by XDG_RUNTIME_DIR, which is $OUT/run here)
cd "$HERE" && env -u WAYLAND_DISPLAY -u DBUS_SESSION_BUS_ADDRESS DISPLAY=$D XDG_SESSION_TYPE=x11 XDG_CONFIG_HOME="$OUT/cfg" XDG_DATA_HOME="$OUT/data" \
  XDG_RUNTIME_DIR="$OUT/run" OUT="$OUT" CSB_ELECTRON_TEST="$T" timeout ${TIMEOUT:-90} ./node_modules/.bin/electron . "$@" 2>&1 \
  | grep -vE 'dbus|Failed to connect to the bus|viz_main_impl|gpu_init|command_buffer|angle' | tee "$OUT/electron.log"
rc=${PIPESTATUS[0]}; kill $X 2>/dev/null; exit $rc

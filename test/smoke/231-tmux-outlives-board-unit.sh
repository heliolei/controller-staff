#!/bin/bash
# #231 smoke: on a fresh machine the first tmux server is started by the board itself (+ New session, or a new
# workspace's controller), from inside csb-server.service. It must not sit in that unit's cgroup: `systemctl --user
# stop csb-*` (board down, the top-bar Restart, the package's prerm on upgrade) would end every session with it.
# A throwaway unit named like the board's (csb-probe-231-*) runs the board's own new_session() and start() against two
# tmux servers of its own (-S in a temp folder, never the main one; ended by kill-session), then is stopped.
# Pass: both servers outlive the unit; the unit's own process is gone (stopping still stops what it should).
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); TM=/usr/bin/tmux
D=$(mktemp -d "${XDG_RUNTIME_DIR:-/tmp}/t231.XXXX"); U=csb-probe-231-$$; S1=$D/a; S2=$D/b; bad=0
trap '$TM -S $S1 kill-session -t =q 2>/dev/null; $TM -S $S2 kill-session -t =delta 2>/dev/null
      systemctl --user stop $U 2>/dev/null; systemctl --user reset-failed $U 2>/dev/null; rm -rf "$D"' EXIT
mkdir -p "$D/home" "$D/bin" "$D/ws/delta/_beacons" "$D/skill/releases/current/bin"
# a signed-in stand-in: gate-new-session asks `claude auth status` before the first start
printf '#!/bin/sh\n[ "$1 $2" = "auth status" ] && { echo "{\\"loggedIn\\": true}"; exit 0; }\nexec sleep 600\n' >"$D/bin/claude"
cat >"$D/skill/releases/current/bin/start-controller" <<EOF
#!/bin/sh
$TM -S "\$CS_TMUX_SOCKET" new-session -d -s delta 'sleep 600' || exit 1
echo '{"ok": true, "stage": "started", "name": "delta", "tmux": "delta"}'
EOF
chmod +x "$D/bin/claude" "$D/skill/releases/current/bin/start-controller"
cat >"$D/run.py" <<EOF
import sys; sys.path.insert(0,'$H/csb'); import actions
actions.refresh_soon=lambda *a,**k: None
r=actions.new_session('q','$D/ws',actions.child_env('$S1'),'$S1'); print('new-session',r.get('ran'),r.get('reason'),flush=True)
actions._picks['k']={'name':'delta','path':'$D/ws/delta','state':'created'}
r=actions.start('k',False,actions.child_env('$S2'),wait=1); print('start-controller',r.get('ran'),r.get('stage'),r.get('reason'),flush=True)
EOF
systemd-run --user --quiet --collect --unit="$U" -p StandardOutput="file:$D/out" -p StandardError="file:$D/err" \
  -- /usr/bin/env -i HOME="$D/home" PATH="$D/bin:/usr/bin:/bin" XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" CS_SKILL_ROOT="$D/skill" \
  /bin/bash -c "python3 '$D/run.py'; exec sleep 600"
for i in $(seq 50); do [ "$(cat "$D/out" 2>/dev/null | grep -c .)" -ge 2 ] && break; sleep 0.2; done
sed 's/^/  unit: /' "$D/out"; [ -s "$D/err" ] && sed 's/^/  unit stderr: /' "$D/err"
main=$(systemctl --user show "$U" -p MainPID --value)
for s in "$S1:q" "$S2:delta"; do
  sock=${s%%:*} n=${s##*:}; pid=$($TM -S "$sock" display -p -t "=$n:" '#{pid}' 2>/dev/null)
  [ -n "$pid" ] || { echo "FAIL $n: no tmux server was started"; bad=1; continue; }
  echo "  $n: tmux server $pid in $(cut -d: -f3 /proc/$pid/cgroup)"
done
systemctl --user stop "$U"; sleep 0.5
for s in "$S1:q" "$S2:delta"; do
  sock=${s%%:*} n=${s##*:}
  $TM -S "$sock" has-session -t "=$n" 2>/dev/null && echo "PASS $n's tmux server outlives the stopped unit" \
    || { echo "FAIL $n's tmux server died with the unit"; bad=1; }
done
[ -n "$main" ] && [ "$main" != 0 ] && [ ! -d "/proc/$main" ] && echo "PASS the unit's own process $main stopped" \
  || { echo "FAIL the unit's own process ${main:-?} is still there"; bad=1; }
exit $bad

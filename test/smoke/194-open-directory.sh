#!/bin/bash
# #194 smoke: POST /api/opendir opens a session's working directory, looked up by workspace + pid in board.json, never a
# path the page sends. A private copy of csb/ serves a throwaway board.json on its own port, with a stub xdg-open on
# PATH that only logs its argument: no file manager opens, nothing of the user's (state, logs, runtime dir) is touched.
# Five traps: a folder with a space, a CJK folder, a folder reached through a symlink (like ~/data), a folder that is
# gone, and forged requests (an absolute or escaping path, a cwd in the body, an unknown pid, another workspace, no Origin).
set -u
H=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d); PORT=$((17000 + RANDOM % 2000)); fail=0
trap 'kill $SP 2>/dev/null; wait $SP 2>/dev/null; rm -rf "$T"' EXIT
mkdir -p "$T/root" "$T/bin" "$T/run" "$T/state" "$T/d/a b" "$T/d/中文 目录" "$T/d/gone" "$T/real/x"
ln -s "$T/real" "$T/data"; cp -r "$H/csb" "$T/root/csb"
printf '#!/bin/sh\nprintf "%%s\\n" "$1" >> "%s/opened.log"\n' "$T" > "$T/bin/xdg-open"; chmod +x "$T/bin/xdg-open"
# cwds as the collector writes them: relative to the workspace root ("." = the root), absolute in "other" (root "")
jq -n --arg d "$T/d" --arg s "$T/data/x" '{workspaces:{w:{root:$d,lines:[
  {name:"w",pid:100,cwd:"."},{name:"sp",pid:111,cwd:"a b"},{name:"cjk",pid:222,cwd:"中文 目录"},
  {name:"gone",pid:444,cwd:"gone"}]},
  other:{root:"",other:true,lines:[{name:"lnk",pid:333,cwd:$s}]},
  v:{root:"/",lines:[{name:"etc",pid:555,cwd:"etc"}]}}}' > "$T/root/board.json"
rmdir "$T/d/gone"
( cd "$T/root" && PATH="$T/bin:$PATH" XDG_RUNTIME_DIR="$T/run" CSB_LOG_DIR="$T/state" CS_STATE_DIR="$T/state" \
  CSB_HEALTH_DIR="$T/state" CS_TMUX_SOCKET="$T/no-tmux" exec python3 csb/server.py "$PORT" ) >"$T/server.out" 2>&1 & SP=$!
for _ in $(seq 50); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.1; done
post() { curl -s -o "$T/body" -w '%{http_code}' -X POST -H 'Content-Type: application/json' ${2:+-H "Origin: http://127.0.0.1:$PORT"} \
  --data-binary "$1" "http://127.0.0.1:$PORT/api/opendir"; }
check() {  # name, body, want code, want opened path ('' = nothing opened)
  : > "$T/opened.log"; local c; c=$(post "$2" o); sleep 0.3; local got; got=$(cat "$T/opened.log")
  if [ "$c" = "$3" ] && [ "$got" = "$4" ]; then echo "PASS $1: $c $(cat "$T/body")"
  else echo "FAIL $1: got $c opened='$got' body=$(cat "$T/body"); want $3 opened='$4'"; fail=1; fi
}
check "space in name"      '{"ws":"w","pid":111}' 200 "$T/d/a b"
check "CJK name"           '{"ws":"w","pid":222}' 200 "$T/d/中文 目录"
check "workspace root"     '{"ws":"w","pid":100}' 200 "$T/d"
check "through a symlink"  '{"ws":"other","pid":333}' 200 "$T/data/x"
check "folder gone"        '{"ws":"w","pid":444}' 404 ""
# since #204 "path" is a real field (a folder under the session's directory, checked by files_dir), so a forged one is
# asked of a session that exists: it must be refused without opening anything, and a forged "cwd" must be ignored
check "forged absolute path" '{"ws":"w","pid":111,"path":"/etc"}' 403 ""
check "forged path escape" '{"ws":"w","pid":111,"path":"../../../../../../etc"}' 403 ""
check "forged cwd field"   '{"ws":"w","pid":111,"cwd":"/etc"}' 200 "$T/d/a b"
check "forged path, no session" '{"ws":"w","pid":0,"path":"/etc","cwd":"/etc"}' 404 ""
check "unknown pid"        '{"ws":"w","pid":999}' 404 ""
check "pid of another ws"  '{"ws":"w","pid":555}' 404 ""
check "no ws"              '{"pid":111}' 404 ""
: > "$T/opened.log"; c=$(post '{"ws":"w","pid":111}'); sleep 0.3
if [ "$c" = 403 ] && [ ! -s "$T/opened.log" ]; then echo "PASS no Origin header: 403"; else echo "FAIL no Origin header: $c"; fail=1; fi
exit $fail

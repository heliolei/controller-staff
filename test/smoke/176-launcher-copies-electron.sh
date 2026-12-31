#!/bin/bash
# #176 smoke: the packaged launcher (packaging/csb-board) gives the per-user app root every module electron/ requires.
# A fake /opt tree (CSB_OPT) built from this checkout, a throwaway XDG_DATA_HOME and a stub `board`; nothing real is touched.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
O="$T/opt"; mkdir -p "$O/app-root/electron" "$O/electron" "$O/bin"
cp "$H"/electron/*.js "$H/electron/package.json" "$O/app-root/electron/"
printf '#!/bin/sh\nexit 0\n' >"$O/app-root/board"; chmod +x "$O/app-root/board"; : >"$O/electron/electron"
for f in view.sh csb web assets skill-bundle; do mkdir -p "$O/app-root/$f"; done
CSB_OPT="$O" XDG_DATA_HOME="$T/data" bash "$H/packaging/csb-board" status >/dev/null 2>&1 || { echo "FAIL launcher exited non-zero"; exit 1; }
U="$T/data/controller-staff-board/app/electron"; bad=0
for js in "$U"/*.js; do
  for m in $(grep -oE "require\('\./[^']+'\)" "$js" | sed -E "s/require\('\.\/([^']+)'\)/\1/"); do
    [ -f "$U/$m" ] || [ -f "$U/$m.js" ] || { echo "FAIL $(basename "$js") requires ./$m, missing in the user copy"; bad=1; }
  done
done
[ $bad = 0 ] && echo "PASS every ./module required in the user copy is there ($(ls "$U" | tr '\n' ' '))"; exit $bad

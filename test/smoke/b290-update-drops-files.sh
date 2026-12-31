#!/bin/bash
# B290 smoke: an update must remove files the new payload no longer has, also inside the release the payload carries
# (releases/<current>/), and must keep the files of earlier releases, the user's own files and the list of workspaces.
# Everything is installed into a throwaway home; ~/.claude is not touched.
# usage: b290-update-drops-files.sh [<install.sh to test>]
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); INS=${1:-$H/skill/install.sh}
T=$(mktemp -d); trap 'chmod -R u+w "$T"; rm -rf "$T"' EXIT; fail=0
ok() { echo "PASS $1"; }; bad() { echo "FAIL $1"; fail=1; }
mkdir -p "$T/old" "$T/new" "$T/home"; cp -a "$H/skill/payload" "$T/old/payload"; cp -a "$H/skill/payload" "$T/new/payload"
cp "$INS" "$T/old/install.sh"; cp "$INS" "$T/new/install.sh"
cur=$(readlink "$T/old/payload/claude/skills/controller-staff/releases/current"); C=skills/controller-staff; h=$(printf old | sha256sum | cut -d' ' -f1)
for f in $C/releases/$cur/bin/dropped $C/releases/$cur/bin/dropped-edited $C/releases/v0.1/bin/x $C/reference/dropped; do   # only the old payload has these
  mkdir -p "$T/old/payload/claude/$(dirname $f)"; printf old >"$T/old/payload/claude/$f"; printf 'f\t644\t%s\t%s\n' $h $f >>"$T/old/payload/MANIFEST"
done
D=$T/home/.claude; go() { env -u CLAUDE_HOME HOME="$T/home" bash "$T/$1/install.sh" "${@:2}" >"$T/out" 2>&1 || bad "$* failed: $(tail -1 "$T/out")"; }
go old
printf edited >"$D/$C/releases/$cur/bin/dropped-edited"; echo mine >"$D/$C/releases/$cur/bin/mine"; echo ws >"$D/$C/releases/instances.tsv"
go new
[ ! -e "$D/$C/releases/$cur/bin/dropped" ] && ok "a file dropped from the current release is gone" || bad "releases/$cur/bin/dropped is still there"
[ ! -e "$D/$C/releases/$cur/bin/dropped-edited" ] && grep -rqx edited "$D"/.cs-install-backup-*/ && ok "one edited since is gone, with a copy in the backup" || bad "releases/$cur/bin/dropped-edited: still there or no backup"
[ ! -e "$D/$C/reference/dropped" ] && ok "a dropped file outside releases/ is gone" || bad "reference/dropped is still there"
[ -e "$D/$C/releases/v0.1/bin/x" ] && ok "an earlier release is kept" || bad "releases/v0.1 was removed"
[ -e "$D/$C/releases/$cur/bin/mine" ] && [ "$(cat "$D/$C/releases/instances.tsv")" = ws ] && ok "files install did not write are kept" || bad "a file of the user was removed"
n=0; while IFS=$'\t' read -r t _ v r; do
  if [ "$t" = l ]; then [ "$(readlink "$D/$r")" = "$v" ]; else [ "$(sha256sum <"$D/$r" | cut -d' ' -f1)" = "$v" ]; fi || n=$((n + 1))
done <"$T/new/payload/MANIFEST"
[ $n = 0 ] && ok "every file of the new payload is in place" || bad "$n payload file(s) missing or different"
go new; grep -q '^install: 0 change' "$T/out" && ok "a second update changes nothing" || bad "second update: $(tail -1 "$T/out")"
go new --uninstall; [ ! -e "$D/$C/releases/v0.1" ] && [ -e "$D/$C/releases/$cur/bin/mine" ] && ok "uninstall removes the kept release and leaves the user's file" || bad "uninstall left releases/v0.1 or took the user's file"
exit $fail

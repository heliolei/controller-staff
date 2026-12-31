#!/bin/bash
# pinned release smoke: export.sh recomputes releases/<current>/MANIFEST for the scrubbed bin/. A pinned file changed,
# removed or added on the source machine must refuse the export (exit 4) and leave the previous payload as it was; an
# untouched release still exports. The source is a throwaway home filled from skill/payload; ~/.claude is not read.
# usage: b291-export-changed-release.sh [<export.sh to test>]
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); EXP=${1:-$H/skill/export.sh}
T=$(mktemp -d); trap 'chmod -R u+w "$T"; rm -rf "$T"' EXIT; fail=0
L=.claude/skills/controller-staff/releases; V=$(readlink "$H/skill/payload/claude/skills/controller-staff/releases/current"); P=$L/$V
edit="chmod u+w $P/bin/metrics; echo '# x' >>$P/bin/metrics"
resum="chmod u+w $P/MANIFEST; (cd $P/bin && find . -maxdepth 1 -type f -printf '%f\\n' | sort | xargs sha256sum) >$P/MANIFEST"
base="printf '{\"manifests\": {\"$V\": \"%s\"}}' \$(sha256sum <$P/MANIFEST | cut -c1-64) >$L/.frozen-baseline.json"
run() {  # <name> <expected rc> <text expected on stderr> <command run in the source home>
  local d=$T/case rc before after; chmod -R u+w "$d" 2>/dev/null; rm -rf "$d"; mkdir -p "$d/home" "$d/skill"
  cp -a "$H/skill/payload/claude" "$d/home/.claude"; cp -a "$H/skill/payload" "$d/skill/payload"; cp "$EXP" "$d/skill/export.sh"
  echo '{}' >"$d/home/.claude/settings.json"
  touch "$d/home/.claude/skills/controller-staff/releases/current/RELEASED"      # a checkout has no meaningful file times
  ( cd "$d/home" && eval "$4" ) || { echo "FAIL $1: could not set the case up"; fail=1; return; }
  before=$(cat "$d/skill/payload/VERSION" "$d/skill/payload/MANIFEST" | sha256sum)
  env -u CS_SKILL_ROOT -u CLAUDE_HOME HOME="$d/home" CS_EXPORT_SCRUB=none bash "$d/skill/export.sh" >"$d/out" 2>"$d/err"; rc=$?
  after=$(cat "$d/skill/payload/VERSION" "$d/skill/payload/MANIFEST" | sha256sum)
  local kept=replaced; [ "$before" = "$after" ] && kept=kept
  local want=replaced; [ "$2" = 0 ] || want=kept
  if [ "$rc" = "$2" ] && [ $kept = $want ] && grep -qF -- "$3" "$d/err" "$d/out"; then echo "PASS $1: rc=$rc, payload $kept"
  else echo "FAIL $1: rc=$rc (want $2), payload $kept (want $want): $(grep -h '^export:\|sums refreshed' "$d/err" "$d/out" | head -3 | cut -c1-200)"; fail=1; fi
}
run "untouched release exports" 0 "manifest_sha256=" true
run "untouched release, baseline agrees" 0 "manifest_sha256=" "$base"
run "untouched release, baseline has no entry for it yet" 0 "manifest_sha256=" "echo '{\"manifests\": {}}' >$L/.frozen-baseline.json"
run "untouched release, python cache beside it" 0 "manifest_sha256=" "mkdir $P/bin/__pycache__; echo x >$P/bin/__pycache__/a.pyc"
run "file changed" 4 "bin/metrics differs from MANIFEST" "$edit"
run "file removed" 4 "bin/metrics is missing" "rm -f $P/bin/metrics"
run "file replaced by a link" 4 "bin/metrics is missing" "ln -sfn dispatch $P/bin/metrics"
run "file added" 4 "bin/extra is not in MANIFEST" "echo x >$P/bin/extra"
run "link to somewhere else added" 4 "bin/extra is not in MANIFEST" "ln -s /etc/hostname $P/bin/extra"
run "file added beside bin/" 4 "notes.md does not belong" "echo x >$P/notes.md"
run "no MANIFEST" 4 "MANIFEST is missing" "rm -f $P/MANIFEST"
run "empty MANIFEST" 4 "is not in MANIFEST" "chmod u+w $P/MANIFEST; : >$P/MANIFEST"
run "MANIFEST line damaged" 4 "line 1 is not readable" "chmod u+w $P/MANIFEST; sed -i 1s/^....// $P/MANIFEST"
run "file and MANIFEST changed together, baseline knows the release" 4 "MANIFEST itself was changed" "$base; $edit; $resum"
run "baseline is not JSON" 4 "is not readable" "echo x >$L/.frozen-baseline.json"
# without a baseline the MANIFEST vouches for the change; reference/bin/ still tells (B189-a)
run "file and MANIFEST changed together, no baseline" 4 "reference/bin/metrics differs from the release" "$edit; $resum"
exit $fail

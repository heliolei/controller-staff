#!/bin/bash
# B291 smoke: export.sh recomputes the guard baseline and the frozen sums for the scrubbed files. A guard or frozen file
# changed on the source machine and not accepted there must refuse the export (exit 4) and leave the previous payload as
# it was; an untouched source still exports. The source is a throwaway home filled from skill/payload; ~/.claude is not read.
# usage: b291-export-unaccepted-guard.sh [<export.sh to test>]
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); EXP=${1:-$H/skill/export.sh}
T=$(mktemp -d); trap 'chmod -R u+w "$T"; rm -rf "$T"' EXIT; fail=0
G=.claude/tools/cs-guard; R=.claude/skills/controller-staff/reference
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
  else echo "FAIL $1: rc=$rc (want $2), payload $kept (want $want): $(grep -h '^export:\|cs-guard integrity' "$d/err" "$d/out" | head -3 | cut -c1-200)"; fail=1; fi
}
run "untouched source exports" 0 "manifest_sha256=" true
run "changed guard, not accepted" 4 "kill-guard" "echo '# x' >>$G/kill-guard"
run "guard removed" 4 "tmux-guard" "rm $G/tmux-guard"
run "no guard baseline" 4 "integrity-baseline.json is missing" "rm $G/integrity-baseline.json"
run "guard baseline is not JSON" 4 "" "echo x >$G/integrity-baseline.json"
run "changed frozen file" 4 "reference/bin/metrics" "echo '# x' >>$R/bin/metrics"
run "changed frozen file, checker not executable" 4 "reference/bin/metrics" "echo '# x' >>$R/bin/metrics; chmod -x $R/bin/release-smoke"
run "changed frozen file, checker missing" 4 "release-smoke is missing" "echo '# x' >>$R/bin/metrics; rm $R/bin/release-smoke"
run "checker made to say yes" 4 "release-smoke is missing or differs" "echo 'exit 0' >$R/bin/release-smoke"
run "changed file that is neither guard nor frozen" 0 "manifest_sha256=" "echo x >>$R/PROTOCOL.md; touch $R/../releases/current/RELEASED"
exit $fail

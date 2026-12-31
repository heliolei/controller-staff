#!/bin/bash
# The update dialog's text: export.sh gives the newest 6 versions the sentence of their CHANGELOG heading, and leaves it out
# when something private is in it; actions.news reads the result. The source is a throwaway home filled from skill/payload;
# ~/.claude is not read.
# usage: skill-news-sentence.sh [<export.sh to test>]
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); EXP=${1:-$H/skill/export.sh}
T=$(mktemp -d); trap 'chmod -R u+w "$T"; rm -rf "$T"' EXIT; fail=0
C=.claude/skills/controller-staff; V=$(readlink "$H/skill/payload/claude/skills/controller-staff/releases/current")
printf 'lit\tsecretproj\tdemo\nre\t(?m)^# controller\t# controller\ndeny\t(?i)hiddenname\n' >"$T/table.tsv"
mkdir -p "$T/home/.claude" "$T/roots/privatedir" "$T/repo/skill"
cp -a "$H/skill/payload/claude/." "$T/home/.claude/"; echo '{}' >"$T/home/.claude/settings.json"
find "$T/home/.claude" ! -type d -exec touch -h -d '1 hour ago' {} +; touch -d '30 seconds ago' "$T/home/$C/releases/$V/RELEASED"
cp "$EXP" "$T/repo/skill/export.sh"; O=$T/repo/skill/payload/claude/skills/controller-staff/CHANGELOG.md
run() {  # <name> <expected headings below the current one, one per line> <6 heading texts, newest first; the 1st is the current version's>
  local name=$1 want=$2 got i=0; shift 2
  { echo "# CHANGELOG"; for t in "$@"; do if [ $i = 0 ]; then echo "## $V · 2026-12-28$t"; else echo "## v0.$((90 - i)) · 2026-12-0$i$t"; fi; echo "- body secretproj"; i=$((i + 1)); done; } >"$T/home/$C/CHANGELOG.md"
  env -u CS_SKILL_ROOT -u CLAUDE_HOME HOME="$T/home" CS_EXPORT_SCRUB="$T/table.tsv" CS_SWEEP_ROOTS="$T/roots:1" CS_TMUX_SOCKET="$T/none" \
    bash "$T/repo/skill/export.sh" >"$T/out" 2>"$T/err" || { echo "FAIL $name: export rc=$?: $(head -3 "$T/err")"; fail=1; return; }
  got=$(python3 - "$H" "$T/repo/skill" <<'PY'
import sys
sys.path[:0] = [sys.argv[1], sys.argv[1] + "/csb", sys.argv[1] + "/test/server"]
import isolate, csb.server as s
for n in s.actions.news(sys.argv[2], "v0.1", "v999"): print("|".join(n["items"]) or "-")
PY
)
  if [ "$got" = "$want" ] && ! grep -q 'secretproj\|hiddenname\|privatedir' "$O"; then echo "PASS $name"
  else echo "FAIL $name: got"; echo "$got"; echo "want"; echo "$want"; cat "$T/out" | grep CHANGELOG; fail=1; fi; }
[ -f "$H/skill/dirname-sweep" ] || { echo "SKIP no skill/dirname-sweep (a maintainer tool, not in the public tree)"; exit 0; }
cp "$H/skill/dirname-sweep" "$T/repo/skill/"
run "sentence kept, backlog number at its end cut" $'plain one\ntwo|parts\ncut here\n-\n-\n-' " —— plain one" " —— two · parts" " —— cut here(B279)" "" "" ""
run "private text leaves only version and date" $'fine\n-\n-\n-\n-\n-' " —— fine" " —— reads /Users/x/y" " —— for secretproj" " —— for HiddenName" " —— 在privatedir区里改" " —— see B12 there"
run "address, home path, issue number, name against Chinese" $'fine\n-\n-\n-\n-\n-' " —— fine" " —— to a@b.example" " —— in ~x" " —— as #12 says" " —— 给secretproj改" " —— 改了B12"
run "a slash between words is no path, one inside a word is" $'fine\nregex / JSON\n-\n-\n-\n-' " —— fine" " —— regex / JSON" " —— in notes/a.md" " —— under dir/" "" ""
run "the 7th version has none" $'1\n2\n3\n4\n5\n6' " —— 1" " —— 2" " —— 3" " —— 4" " —— 5" " —— 6" " —— seventh"
grep -q seventh "$O" && { echo "FAIL the 7th sentence was exported"; fail=1; }
rm "$T/repo/skill/dirname-sweep"
run "no dirname-sweep: no sentence" $'-\n-' " —— one" " —— two"
exit $fail

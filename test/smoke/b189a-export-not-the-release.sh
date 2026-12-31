#!/bin/bash
# B189-a smoke: everything but the pinned release is exported from the live files. Files that are no longer the current
# release must refuse the export (exit 4) and leave the previous payload; an edit from before the release cannot be told
# from a finished one, so sync.sh names it. The source is a throwaway home filled from skill/payload and the repository a
# throwaway one with a local bare origin; ~/.claude is not read.
# usage: b189a-export-not-the-release.sh [<export.sh to test> [<sync.sh to test>]]
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); EXP=${1:-$H/skill/export.sh}; SYN=${2:-$H/skill/sync.sh}
T=$(mktemp -d); trap 'chmod -R u+w "$T"; rm -rf "$T"' EXIT; fail=0
K=.claude/skills; C=$K/controller-staff; R=$C/reference; G=.claude/tools/cs-guard
V=$(readlink "$H/skill/payload/claude/skills/controller-staff/releases/current")
before="touch -d '1 minute ago'"      # an edit made before the release
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
setup() {  # <command run in the source home>
  d=$T/case; chmod -R u+w "$d" 2>/dev/null; rm -rf "$d"; mkdir -p "$d/home" "$d/repo/skill"
  cp -a "$H/skill/payload/claude" "$d/home/.claude"; cp -a "$H/skill/payload" "$d/repo/skill/payload"
  cp "$EXP" "$d/repo/skill/export.sh"; cp "$SYN" "$d/repo/skill/sync.sh"; echo '{}' >"$d/home/.claude/settings.json"
  find "$d/home/.claude" ! -type d -exec touch -h -d '1 hour ago' {} +; touch -d '30 seconds ago' "$d/home/$C/releases/$V/RELEASED"
  ( cd "$d/home" && eval "$1" ); }
go() { env -u CS_SKILL_ROOT -u CLAUDE_HOME HOME="$d/home" CS_EXPORT_SCRUB=none bash "$@" >"$d/out" 2>"$d/err"; }
sums() { cat "$d/repo/skill/payload/VERSION" "$d/repo/skill/payload/MANIFEST" | sha256sum; }
run() {  # <name> <expected rc> <expected text> <command run in the source home>
  local rc a b want=replaced kept=replaced; setup "$4" || { echo "FAIL $1: could not set the case up"; fail=1; return; }
  a=$(sums); go "$d/repo/skill/export.sh"; rc=$?; b=$(sums); [ "$a" = "$b" ] && kept=kept; [ "$2" = 0 ] || want=kept
  if [ $rc = "$2" ] && [ $kept = $want ] && grep -qF -- "$3" "$d/err" "$d/out"; then echo "PASS $1: rc=$rc, payload $kept"
  else echo "FAIL $1: rc=$rc (want $2), payload $kept (want $want): $(head -2 "$d/err" | cut -c1-200)"; fail=1; fi; }
late="written after the release was made"
run "nothing edited" 0 "manifest_sha256=" true
run "protocol edited after the release" 4 "$late: skills/controller-staff/reference/PROTOCOL.md" "echo x >>$R/PROTOCOL.md"
run "template edited after the release" 4 "$late" "echo x >>$R/templates/CLAUDE.md"
run "story edited after the release" 4 "$late: skills/story/SKILL.md" "echo x >>$K/story/SKILL.md"
run "new file after the release" 4 "$late: skills/story/draft.md" "echo x >$K/story/draft.md"
run "guard file outside the baseline edited after the release" 4 "$late: tools/cs-guard/cs-restore" "echo '# x' >>$G/cs-restore"
run "head script edited, old time" 4 "reference/bin/dispatch differs" "echo '# x' >>$R/bin/dispatch; $before $R/bin/dispatch"
run "head script added" 4 "reference/bin/extra differs" "echo x >$R/bin/extra; $before $R/bin/extra"
run "head script removed" 4 "reference/bin/dispatch differs" "rm $R/bin/dispatch"
run "next version already heads the CHANGELOG" 4 "the CHANGELOG head is v99.1" "sed -i '0,/^## v/s//## v99.1 · 2030-01-01\n\n## v/' $C/CHANGELOG.md"
run "no RELEASED" 4 "RELEASED is missing" "chmod u+w $C/releases/$V; rm -f $C/releases/$V/RELEASED"
run "note added to the CHANGELOG after the release" 0 "manifest_sha256=" "echo '- rolled out' >>$C/CHANGELOG.md"
run "baselines accepted after the release" 0 "manifest_sha256=" "touch $R/frozen.sha256 $G/integrity-baseline.json"
run "python cache and backup beside it, after the release" 0 "manifest_sha256=" "mkdir -p $R/bin/__pycache__; echo x >$R/bin/__pycache__/a.pyc; echo x >$R/PROTOCOL.md.bak"
run "edited before the release (not refused, see below)" 0 "manifest_sha256=" "echo x >>$R/PROTOCOL.md; $before $R/PROTOCOL.md"

sync() {  # <name> <expected rc> <text expected in the sync: lines> <text that must not be there> <command run in the source home>
  local rc; setup "$5"; git init -q --bare "$d/origin.git"
  ( cd "$d/repo" && git init -q -b main && git remote add origin "$d/origin.git" && git add -A && git commit -qm base &&
    git push -q origin main ) >/dev/null 2>&1 || { echo "FAIL $1: could not set the repository up"; fail=1; return; }
  go "$d/repo/skill/sync.sh"; rc=$?
  if [ $rc = "$2" ] && grep -h '^sync:\|^export:' "$d/out" "$d/err" | grep -qF -- "$3" && ! grep -qF -- "$4" "$d/out"; then echo "PASS $1: rc=$rc"
  else echo "FAIL $1: rc=$rc (want $2): $(cat "$d/out" "$d/err" | cut -c1-300 | head -5)"; fail=1; fi; }
loose="without a release snapshot behind it"
sync "sync names a live file edited before the release" 0 "$loose, read before relying on it: " "WARN" "echo x >>$R/PROTOCOL.md; $before $R/PROTOCOL.md"
grep -q "$loose.*skills/controller-staff/reference/PROTOCOL.md" "$d/out" || { echo "FAIL sync did not name PROTOCOL.md"; fail=1; }
sync "sync commits nothing when the export refuses" 1 "written after the release was made" "sync: committed" "echo x >>$R/PROTOCOL.md"
[ "$(git -C "$d/repo" log --oneline | wc -l)" = 1 ] && [ -z "$(git -C "$d/repo" status --porcelain)" ] || { echo "FAIL a refused export left a commit or a dirty skill/"; fail=1; }
exit $fail

#!/usr/bin/env bash
# sync.sh — run on the development machine after a release (release calls it). One step:
#   export -> commit skill/ only -> tag skill-vX.Y -> push.
#   ./sync.sh            do it
#   ./sync.sh --check    export and show what would be committed / tagged; nothing is committed or pushed
# The checkout is a working tree someone develops in, so this never disturbs it:
#   - current branch is not main (or HEAD is detached)          -> skip, WARN, exit 0
#   - a rebase / merge / cherry-pick is in progress              -> skip, WARN, exit 0
#   - skill/ itself has uncommitted edits                        -> skip, WARN, exit 0 (the export would overwrite them)
#   - uncommitted changes elsewhere                              -> no pull (no stash juggling); commit skill/ only, then push
#   - clean tree                                                 -> git pull --rebase first, then commit, then push
#   - local main already had someone's unpushed commits          -> commit locally, do not push (would carry them), WARN
#     (our own earlier "skill: export" commits that failed to push are pushed with the next sync)
#   - push rejected / no network                                 -> committed locally, WARN, exit 0
#   - no content change in skill/                                -> no commit (no empty commits), nothing pushed
# Only skill/ goes into the commit (git commit -- skill/). Exit 1 only when the export itself fails.
# Every line meant for the caller starts with "sync:".
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(git -C "$HERE" rev-parse --show-toplevel 2>/dev/null) || { echo "sync: WARN $HERE is not in a git checkout; skipped"; exit 0; }
cd "$ROOT"
CHECK=0; [[ ${1:-} == --check ]] && CHECK=1
export GIT_TERMINAL_PROMPT=0

br=$(git symbolic-ref -q --short HEAD || true)
[[ $br == main ]] || { echo "sync: WARN checkout $ROOT is on '${br:-detached HEAD}', not main; skipped (run skill/sync.sh on main later)"; exit 0; }
gd=$(git rev-parse --git-dir)
for f in rebase-merge rebase-apply MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD; do
  [[ -e $gd/$f ]] && { echo "sync: WARN a ${f%%_*} is in progress in $ROOT; skipped"; exit 0; }
done
[[ -z $(git status --porcelain -- skill) ]] || { echo "sync: WARN skill/ has uncommitted edits in $ROOT; skipped (skill/payload is an export, do not edit by hand)"; exit 0; }

has_origin=0; git remote get-url origin >/dev/null 2>&1 && has_origin=1
dirty=0; [[ -z $(git status --porcelain --untracked-files=no) ]] || dirty=1

if (( ! CHECK && has_origin )); then
  if (( dirty )); then
    echo "sync: WARN uncommitted changes outside skill/ in $ROOT; not pulling (they are left alone)"
  elif ! git pull -q --rebase origin main >/dev/null 2>&1; then
    [[ -e $gd/rebase-merge || -e $gd/rebase-apply ]] && git rebase --abort >/dev/null 2>&1
    echo "sync: WARN git pull --rebase failed (offline or conflict); going on with the local main"
  fi
fi
# someone else's commits on local main that origin does not have: pushing would carry them
# (earlier "skill: export" commits of ours that could not be pushed do not count; they go out now)
ahead=0
(( has_origin )) && git rev-parse -q --verify refs/remotes/origin/main >/dev/null && \
  ahead=$(git log --format=%s refs/remotes/origin/main..HEAD | grep -vc '^skill: export ')

# export.sh builds in a temp dir and keeps the old payload when it refuses; still, never leave skill/ dirty behind a
# failure: a dirty skill/ makes every later sync skip silently ("skill/ has uncommitted edits")
"$HERE/export.sh" >/dev/null || { rc=$?; git checkout -q -- skill 2>/dev/null; git clean -qfd -- skill >/dev/null 2>&1
  echo "sync: export failed (rc=$rc; skill/ left as committed); run skill/export.sh by hand to see why"; exit 1; }
base=$(sed -n 's/^base=//p' skill/payload/VERSION); n=$(sed -n 's/^unreleased_entries=//p' skill/payload/VERSION)
tag=skill-$base; [[ $n == 0 ]] || tag="skill-$base+$n"
# VERSION carries the export time, so it always differs; "changed" means anything besides that line
changed=$( { git diff --name-only -- skill; git ls-files --others --exclude-standard -- skill; } | grep -vx 'skill/payload/VERSION' | sort -u || true)
if [[ -z $changed ]] && git diff -U0 -- skill/payload/VERSION | grep -E '^[+-][a-z]' | grep -qv '^[+-]exported='; then changed=skill/payload/VERSION; fi

# Only the pinned release and reference/bin/ are known to be what was released. Everything else is copied live, and an edit
# someone was in the middle of at release time looks like any other: name those files. (No WARN: most releases have some.)
loose=$(grep -vE '^skill/payload/(MANIFEST|VERSION)$|/CHANGELOG\.md$|/reference/frozen\.sha256$|/integrity-baseline\.json$|/controller-staff/(releases|reference/bin)/' <<<"$changed" \
  | sed -nE 's#^skill/payload/(claude/)?##p' || true)

restore() { git checkout -q -- skill 2>/dev/null || true; git clean -qfd -- skill >/dev/null 2>&1 || true; }
if (( CHECK )); then
  echo "sync --check: tag would be $tag; $( [[ -n $changed ]] && echo "$(wc -l <<<"$changed") file(s) changed" || echo "no content change" )"
  [[ -n $changed ]] && sed 's/^/  /' <<<"$changed" | head -20
  [[ -z $loose ]] || echo "sync --check: without a release snapshot behind it: $(paste -sd' ' - <<<"$loose")"
  restore; exit 0
fi

if [[ -n $changed ]]; then
  git add --all -- skill
  git commit -q -m "skill: export $tag" -- skill || { echo "sync: WARN commit failed; skill/ left as exported"; exit 0; }
  echo "sync: committed $(git rev-parse --short HEAD) · skill export $tag"
  [[ -z $loose ]] || echo "sync: changed here without a release snapshot behind it, read before relying on it: $(paste -sd' ' - <<<"$loose")"
else
  restore; echo "sync: no content change since $(git rev-parse --short HEAD)"
fi
if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
  [[ $(git rev-parse "$tag^{commit}") == $(git rev-parse HEAD) ]] || [[ -z $changed ]] || echo "sync: WARN tag $tag already exists on an older commit; not moved"
elif [[ -n $changed ]]; then
  git tag -a "$tag" -m "controller-staff skill $tag" && echo "sync: tagged $tag"
fi
if (( ! has_origin )); then [[ -n $changed ]] && echo "sync: no remote 'origin' — committed and tagged locally only"; exit 0; fi
# nothing new and nothing of ours waiting to go out -> done
pending=0; git rev-parse -q --verify refs/remotes/origin/main >/dev/null && pending=$(git rev-list --count refs/remotes/origin/main..HEAD)
[[ -n $changed ]] || (( pending > 0 && ahead == 0 )) || exit 0
if (( ahead > 0 )); then echo "sync: WARN local main had $ahead unpushed commit(s) before this sync; not pushed (push them together after review)"; exit 0; fi
if git push -q origin main "refs/tags/$tag" >/dev/null 2>&1; then
  echo "sync: pushed to $(git remote get-url origin | sed -E 's#https://[^@]*@#https://#')"
else
  echo "sync: WARN push failed (offline or origin ahead); committed locally, push later: git -C $ROOT push origin main --follow-tags"
fi
exit 0

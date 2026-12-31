#!/bin/bash
# make-demo.sh — build three synthetic controller-staff workspaces for screenshots and demos.
#
#   demo/make-demo.sh [--root DIR] [--home DIR] [--dry-run] [--force]
#
# --root DIR   where the three workspaces go (default: $DEMO_ROOT, else ./demo-workspaces). The board shows this path
#              under each workspace's title; for screenshots use something a reader takes in at a glance, e.g.
#              --root /tmp/projects
# --home DIR   a sandbox HOME: the workspaces are added to <DIR>/.claude/skills/controller-staff/releases/instances.tsv
#              (the registry the board reads, so they show with nothing running) and one staff report is written as a
#              transcript under <DIR>/.claude/projects/ for the Chat view. Without --home, nothing outside --root is
#              written. Never point --home at your real HOME.
# --dry-run    list what would be written, write nothing
# --force      replace an existing --root
#
# The projects match the chart in docs/intro-chart.png: web-app (2 decisions waiting), paper-draft (nothing waiting),
# data-pipeline (1). Delivered orders are marked as checked by the controller, so the board shows no "your review"
# on them and the header reads "3 rulings waiting · 2 waiting on you", one-to-one with the cards. Everything is
# invented; no real names, paths or data. Dates and times are relative to now, so ages read the same whenever it is
# run. File times are spread out, which shows in "last activity" only for lines with no session running: for a
# running line the board takes that column from tmux's window activity, which this script cannot set.
set -euo pipefail

ROOT="${DEMO_ROOT:-./demo-workspaces}"; SANDBOX_HOME=""; DRY=0; FORCE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --root) ROOT="$2"; shift 2 ;;
    --home) SANDBOX_HOME="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --force) FORCE=1; shift ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "make-demo: unknown argument $1" >&2; exit 2 ;;
  esac
done
if [ -n "$SANDBOX_HOME" ] && [ "$(realpath -m "$SANDBOX_HOME")" = "$(realpath -m "$HOME")" ]; then
  echo "make-demo: --home is your real HOME; use a sandbox directory" >&2; exit 2
fi
ROOT="$(realpath -m "$ROOT")"
if [ -e "$ROOT" ] && [ "$FORCE" = 0 ] && [ "$DRY" = 0 ]; then
  echo "make-demo: $ROOT exists (use --force to replace it)" >&2; exit 2
fi

ago() { date -d "-$1 day" +%m-%d; }          # MM-DD, n days ago
MIN=0                                         # minutes back for the next file's mtime: each line looks active at its own time
age() { MIN=$((MIN + $1)); [ "$DRY" = 1 ] || touch -d "-$MIN min" "$2"; }
iso() { date -d "-$1 day" +%Y-%m-%d; }

put() {                                       # put <path> ; content on stdin
  local p="$1"
  if [ "$DRY" = 1 ]; then echo "would write $p"; cat >/dev/null; return; fi
  mkdir -p "$(dirname "$p")"; cat >"$p"
}

[ "$DRY" = 0 ] && [ "$FORCE" = 1 ] && rm -rf -- "$ROOT"

# ---------------------------------------------------------------- one workspace
# workspace <key> <title> <purpose> ; then lines via line(), decisions via DECISIONS
workspace() {
  WS="$ROOT/$1"; B="$WS/_beacons"
  put "$WS/README.md" <<EOF
# $2

$3 (synthetic demo workspace)
EOF
  : >"${TMPDIR:-/tmp}/make-demo-roles.$$"
}

line() {                                      # line <role> <name> <state> <title> <purpose> <done-when> <check>
  local role="$1" name="$2" state="$3" title="$4" purpose="$5" done="$6" check="$7"
  printf '%s\t%s\n' "$role" "$WS/_lines/$role" >>"${TMPDIR:-/tmp}/make-demo-roles.$$"
  put "$WS/_lines/$role/.keep" </dev/null
  put "$B/$role/assignment.md" <<EOF
- state: $state
- title: $title
- name: $name
- purpose: $purpose
- main problem: $title
- done when: $done · check: $check
- off limits: anything outside _lines/$role/ and the files this order names
- tier: one pass
- model: (default)
- budget: 45 min
- disagreements: write them in the report, or "none"
- report to: the controller
EOF
  age 17 "$B/$role/assignment.md"
  put "$B/$role/beacon.md" <<EOF
# $role / beacon.md

## identity
- role: $role · launch folder _lines/$role/ · session name $name

## pending_rulings
- (none)

## completed
EOF
}

finish() {                                    # finish <controller.md pending block> <handoff first moves>
  local pending="$1" moves="$2"
  put "$B/roles.tsv" <"${TMPDIR:-/tmp}/make-demo-roles.$$"
  rm -f "${TMPDIR:-/tmp}/make-demo-roles.$$"
  age 9 "$B/roles.tsv"
  put "$B/controller.md" <<EOF
# controller.md

## standing_orders
- Reports at most 15 lines, verdict first.
- Every work order carries its completion check as a command.

## pending_rulings
$pending

## lines
$(cut -f1 "$B/roles.tsv" 2>/dev/null | sed 's/^/- /')
EOF
  put "$B/staff-common.md" <<'EOF'
# staff-common.md

## rules
1. Touch only your own folder and the files your order names.
2. Report at most 15 lines, verdict first; disagreements are mandatory.
3. Stuck means ask now: report "blocked" with the question and your suggestion.
EOF
  put "$B/handoff-$(iso 0).md" <<EOF
# Handoff $(iso 0)

## 0. Next session: first moves
$moves
EOF
  put "$B/log-$(iso 0).md" <<EOF
# Log $(iso 0)
- $(date -d '-52 min' +%H:%M) · dispatch · controller → $(head -1 "$B/roles.tsv" 2>/dev/null | cut -f1) · acknowledged in 41 s
- $(date -d '-18 min' +%H:%M) · report · done · checked by the controller
EOF
}

# ---------------------------------------------------------------- web-app
workspace web-app "Booking site" "A small team's appointment booking website"
line fix csv-export-comma-fix "delivered · checked by the controller" "Export to CSV drops rows whose name contains a comma" \
  "The weekly export loses 3-5 rows; users noticed." "the fixture round-trips" "python -m pytest tests/test_export.py -k comma"
line tests flaky-login-test assigned "The login test fails about one run in ten" \
  "CI is red often enough that people stopped trusting it." "50 runs in a row pass" "for i in \$(seq 50); do pytest tests/test_login.py -q || exit 1; done"
line docs api-reference-pass blocked "API reference is missing the v2 endpoints" \
  "Integrators ask the same questions every week." "every v2 endpoint has a page" "python tools/check_api_docs.py"
finish "- $(ago 3) · Keep the old fields in the v2 API for one release? Recommend: yes, one release, then remove (docs line is blocked on this).
- $(ago 1) · Paywall on the booking page or on the confirmation page? Recommend: confirmation page; fewer drop-offs in the last test." \
"- Ask for the v2 API decision first; the docs line waits on it.
- Check the flaky-login report when it arrives."

# ---------------------------------------------------------------- paper-draft
workspace paper-draft "Paper draft" "A methods paper, from survey to figures"
line survey related-work-update "delivered · checked by the controller" "Related work misses the last two years" \
  "A reviewer will ask about recent methods." "the table lists 2025-2026 papers" "grep -c '202[56]' related_work.md"
line writing section3-rewrite assigned "Section 3 explains the method in the wrong order" \
  "Readers meet the result before the assumption it needs." "section 3 reads assumption, method, result" "python tools/outline.py paper.md --section 3"
line figures figure4-colours "delivered · checked by the controller" "Figure 4 is unreadable in greyscale" \
  "Printed copies lose the comparison." "figure 4 passes the greyscale check" "python tools/greyscale_check.py fig4.pdf"
finish "- (none)" "- Read the section 3 report when it arrives."

# ---------------------------------------------------------------- data-pipeline
workspace data-pipeline "Data pipeline" "Weather-station data: cleaning and a daily report"
line ingest new-station-onboarding assigned "Three new stations are not ingested yet" \
  "Their data is on the server but missing from the report." "the three stations appear in today's table" "python ingest.py --check stations.yml"
line analysis gap-filling-method "delivered · checked by the controller" "Missing readings are filled with zeros" \
  "Zeros pull the daily averages down." "two methods compared on last year's data" "python analysis/compare_fill.py --year last"
line report daily-report-template assigned "The daily report has no summary line" \
  "Readers scroll past the table to find the one number they need." "the report opens with one summary sentence" "python report.py --dry-run | head -3"
finish "- $(ago 2) · Fill gaps with linear interpolation or a seasonal model? Recommend: seasonal; it halves the error on last year's data." \
"- Ask for the gap-filling decision; analysis has the comparison ready."

# ---------------------------------------------------------------- sandbox registry + one transcript
if [ -n "$SANDBOX_HOME" ]; then
  REG="$SANDBOX_HOME/.claude/skills/controller-staff/releases/instances.tsv"
  { echo "# name<TAB>root (synthetic demo)"; for k in web-app paper-draft data-pipeline; do printf '%s\t%s\n' "$k" "$ROOT/$k"; done; } | put "$REG"
  FOLDER="$ROOT/web-app/_lines/fix"
  PROJ="$SANDBOX_HOME/.claude/projects/$(printf '%s' "$FOLDER" | sed 's/[^A-Za-z0-9]/-/g')"
  SID="7c4a1e92-3b5d-4f60-9a2e-5d81c3f0b417"          # lowercase hex only: the board's chat route accepts nothing else
  T0="$(date -u -d '-52 min' +%Y-%m-%dT%H:%M:%S.000Z)"   # order
  T1="$(date -u -d '-51 min -19 sec' +%Y-%m-%dT%H:%M:%S.000Z)"   # acknowledgement, 41 s later
  T2="$(date -u -d '-18 min' +%Y-%m-%dT%H:%M:%S.000Z)"   # report, 34 min after the order
  REPORT='done · Export to CSV drops rows whose name contains a comma

The weekly export no longer loses rows: names with commas are now quoted, and the fixture with 5 such rows round-trips.
- check: python -m pytest tests/test_export.py -k comma → 3 passed
- check: python -m pytest -q → 214 passed, nothing else changed state
- commit a1b2c3d on fix/csv-comma, CHANGELOG has two lines
Disagreements: none.'
  python3 - "$REPORT" "$SID" "$T0" "$T1" "$T2" "$FOLDER" <<'PY' | put "$PROJ/$SID.jsonl"
import json, sys
report, sid, t0, t1, t2, cwd = sys.argv[1:7]
rows = [
  {"type": "user", "sessionId": sid, "timestamp": t0, "cwd": cwd,
   "message": {"role": "user", "content": "New work order in _beacons/fix/assignment.md. Acknowledge, then boot and start."}},
  {"type": "assistant", "sessionId": sid, "timestamp": t1, "cwd": cwd,
   "message": {"role": "assistant", "content": [{"type": "text", "text": "csv-export-comma-fix · Export to CSV drops rows whose name contains a comma · first step: reproduce with the fixture"}]}},
  {"type": "assistant", "sessionId": sid, "timestamp": t2, "cwd": cwd,
   "message": {"role": "assistant", "content": [{"type": "text", "text": report}]}},
]
for r in rows: print(json.dumps(r))
PY
fi

[ "$DRY" = 1 ] && echo "dry run: nothing written" || echo "demo workspaces in $ROOT"

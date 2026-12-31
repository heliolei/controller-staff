#!/bin/bash
# On the maintainer's machine: an export of the real ~/.claude (only read) with the real scrub table, built in a throwaway
# folder, must hold no name dirname-sweep finds here. The table is outside this repository, so without it this is skipped,
# as it is while the source is not a finished release (export.sh exits 4).
# usage: export-no-machine-names.sh [<scrub table to test>]
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); TB=${1:-${CS_EXPORT_SCRUB:-$HOME/.config/controller-staff/export-scrub.tsv}}
[ -f "$H/skill/dirname-sweep" ] || { echo "SKIP no skill/dirname-sweep (a maintainer tool, not in the public tree)"; exit 0; }
[ -f "$TB" ] || { echo "SKIP no scrub table on this machine"; exit 0; }
T=$(mktemp -d); trap 'chmod -R u+w "$T"; rm -rf "$T"' EXIT
mkdir "$T/skill"; cp "$H/skill/export.sh" "$H/skill/dirname-sweep" "$T/skill/"
CS_EXPORT_SCRUB=$(realpath "$TB") bash "$T/skill/export.sh" >"$T/out" 2>"$T/err"; rc=$?
[ $rc = 4 ] && { echo "SKIP the source is not a finished release: $(head -1 "$T/err")"; exit 0; }
[ $rc = 0 ] || { echo "FAIL export rc=$rc: $(head -3 "$T/err")"; exit 1; }
python3 "$T/skill/dirname-sweep" "$T/skill/payload" >"$T/sweep"; rc=$?
if [ $rc = 0 ] && grep -q '^dirname-sweep: 0 name' "$T/sweep"; then echo "PASS no name of this machine in the export"
else echo "FAIL the export holds names of this machine:"; cat "$T/sweep"; exit 1; fi

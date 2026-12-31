#!/bin/bash
# #182 smoke: the footer version in the built page (web/dist) must be CHANGELOG.md's newest heading, the line the
# package version comes from (packaging/build.sh), not a hand-typed string. Reads files only; builds nothing.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd)
want=$(grep -m1 -oE '^## v[0-9]+\.[0-9]+\.[0-9]+.*' "$H/CHANGELOG.md" | sed -e 's/^## //' -e 's/-prototype//')
js=$(ls "$H"/web/dist/static/*.js 2>/dev/null)
[ -n "$want" ] || { echo "FAIL no version heading in CHANGELOG.md"; exit 1; }
if grep -qF "$want" $js; then echo "PASS footer shows: $want"
else echo "FAIL footer does not show \"$want\"; the bundle has: $(grep -ohE 'web [0-9]+\.[0-9]+\.[0-9]+ · [0-9-]+' $js | head -1)"; exit 1; fi

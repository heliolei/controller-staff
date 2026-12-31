#!/bin/bash
# tools/export-public --check on a package: the Maintainer and Homepage given to be published are no hit in their own control
# line, and still are anywhere else, when not given, when another value was given, or when it is an author's real address.
# Builds tiny packages in a throwaway folder, with a made-up scrub table.
set -u
H=$(cd "$(dirname "$0")/../.." && pwd); X="$H/tools/export-public"
[ -f "$X" ] || { echo "SKIP no tools/export-public (a maintainer tool, not in the public tree)"; exit 0; }
O=$(git -C "$H" remote get-url origin 2>/dev/null | sed -E 's#^.*github\.com[:/]##; s#\.git$##')
REAL=$(git -C "$H" log --all --format=%ae | grep -v noreply | head -1)
[ -n "$O" ] && [ -n "$REAL" ] || { echo "SKIP no origin or no author address to look for (not the maintainers' checkout)"; exit 0; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; bad=0
printf 'deny\tzzquill\n' > "$T/table"; export CS_EXPORT_SCRUB="$T/table"
M='zzquill Person <1+zzquill@users.noreply.github.com>'; W="https://github.com/$O"
pkg() {  # pkg <name> <maintainer> <homepage> <description> <file text>
  mkdir -p "$T/$1/DEBIAN" "$T/$1/usr/share/doc/x"; echo "$5" > "$T/$1/usr/share/doc/x/README"
  printf 'Package: x\nVersion: 1\nArchitecture: all\nMaintainer: %s\nHomepage: %s\nDescription: %s\n' "$2" "$3" "$4" > "$T/$1/DEBIAN/control"
  dpkg-deb --root-owner-group --build "$T/$1" "$T/$1.deb" >/dev/null || { echo "FAIL cannot build $1"; exit 1; }; }
t() {  # t <what> <rc> <hits> <deb> [VAR=value…]
  local what=$1 rc=$2 n=$3 deb=$4 got; shift 4
  env -u CSB_MAINTAINER -u CSB_HOMEPAGE "$@" python3 "$X" --check "$T/$deb.deb" > "$T/out" 2>&1; got=$?
  if [ $got = "$rc" ] && grep -q " $n hit(s)$" "$T/out"; then echo "ok   $what"; else echo "FAIL $what: rc=$got, wanted $rc with $n hit(s)"; cat "$T/out"; bad=1; fi; }
pkg good "$M" "$W" "a tool" "plain text"
pkg desc "$M" "$W" "by zzquill, $W" "plain text"
pkg file "$M" "$W" "a tool" "Maintainer: $M"
pkg real "Someone <$REAL>" "$W" "a tool" "plain text"
t "both values given: no hit"                      0 0 good "CSB_MAINTAINER=$M" "CSB_HOMEPAGE=$W"
t "nothing given: both lines are hits"             1 3 good
t "only the homepage given"                        1 2 good "CSB_HOMEPAGE=$W"
t "another maintainer given"                       1 2 good "CSB_MAINTAINER=zzquill <a@b.c>" "CSB_HOMEPAGE=$W"
t "the values in another control line are hits"    1 2 desc "CSB_MAINTAINER=$M" "CSB_HOMEPAGE=$W"
t "the values in another file are hits"            1 2 file "CSB_MAINTAINER=$M" "CSB_HOMEPAGE=$W"
t "an author's real address is a hit though given" 1 1 real "CSB_MAINTAINER=Someone <$REAL>" "CSB_HOMEPAGE=$W"
[ $bad = 0 ] && echo "PASS only the given Maintainer and Homepage are let through"; exit $bad

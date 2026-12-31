#!/bin/bash
# build.sh — stage and build controller-staff-board_<ver>_amd64.deb with dpkg-deb (no root, no electron-builder).
#
#   packaging/build.sh [--ttyd /path/to/ttyd] [--version X.Y.Z] [--allow-dirty] [--skill-ref REF]
#
# The workflow skills the app carries (#160, #164): skill/install.sh + skill/payload/ of ONE commit or tag of this
# repository, taken with `git archive REF:skill` (never the work tree). REF defaults to the newest skill-v* tag (written
# by skill/sync.sh at each release), else HEAD. A REF whose install.sh lacks --json (#160) or does not keep the earlier
# releases on update (board #163) is refused: it would break workspaces on a later update.
#
# Refuses to build unless the checkout is a clean `main` (--allow-dirty skips that check, for local experiments only),
# and always rebuilds web/dist with `npm --prefix web run build` first, so the package never carries a stale bundle.
#
# Inputs (all from this checkout): board, view.sh, csb/*.py, web/dist/, assets/, electron/{main.js,preload.js,tray.js,tray-labels.js,package.json},
# the Electron runtime at electron/node_modules/electron/dist/ (npm install in electron/ first), and a static ttyd
# binary (default ~/.local/bin/ttyd). Output: packaging/dist/<pkg>_<ver>_amd64.deb + .sha256. Nothing is installed.
# The control file's Maintainer ("Name <email>") is $CSB_MAINTAINER and its Homepage is $CSB_HOMEPAGE (https://…, or set but
# empty for no Homepage line). Both must be given: without either the script stops (exit 2). It never takes them from git
# (config or remote), which would put a private address or repository into a package without anyone noticing.
set -euo pipefail
P="$(cd "$(dirname "$0")" && pwd)"; R="$(cd "$P/.." && pwd)"
TTYD="${HOME}/.local/bin/ttyd"; VER=""; ALLOW_DIRTY=0; SKILL_REF=""
while [ $# -gt 0 ]; do case "$1" in --ttyd) TTYD="$2"; shift 2;; --version) VER="$2"; shift 2;; --allow-dirty) ALLOW_DIRTY=1; shift;;
  --skill-ref) SKILL_REF="$2"; shift 2;;
  *) echo "unknown arg $1" >&2; exit 2;; esac; done

MAINTAINER="${CSB_MAINTAINER:-}"
[[ "$MAINTAINER" =~ ^[^\<\>]+\ \<[^\<\>\ ]+\>$ ]] || { echo "no maintainer: set CSB_MAINTAINER=\"Name <email>\" (it is published in the package; never taken from git)" >&2; exit 2; }
[ -n "${CSB_HOMEPAGE+set}" ] || { echo "no homepage: set CSB_HOMEPAGE=https://… (or CSB_HOMEPAGE= for none; never taken from the git remote)" >&2; exit 2; }
HOMEPAGE="$CSB_HOMEPAGE"
case "$HOMEPAGE" in ""|https://*) ;; *) echo "CSB_HOMEPAGE must start with https:// (or be empty)" >&2; exit 2;; esac
echo "control: Maintainer: $MAINTAINER · Homepage: ${HOMEPAGE:-none}"

# 1. build only from a clean main
BRANCH="$(git -C "$R" rev-parse --abbrev-ref HEAD)"; DIRTY="$(git -C "$R" status --short)"
if [ "$ALLOW_DIRTY" = 0 ]; then
  [ "$BRANCH" = main ] || { echo "refusing to build: on branch '$BRANCH', not main (--allow-dirty to override)" >&2; exit 3; }
  [ -z "$DIRTY" ] || { echo "refusing to build: working tree is dirty (--allow-dirty to override):" >&2; echo "$DIRTY" >&2; exit 3; }
else
  echo "WARNING: --allow-dirty: branch '$BRANCH', $(printf '%s' "$DIRTY" | grep -c . || true) changed path(s); do not archive this package" >&2
fi
COMMIT="$(git -C "$R" rev-parse --short HEAD)"

# 2. version: --version, else the newest `## vX.Y.Z` heading of CHANGELOG.md (a -prototype suffix is dropped)
if [ -n "$VER" ]; then VSRC="--version $VER"
else
  VSRC="$(grep -m1 -E '^## v[0-9]+\.[0-9]+\.[0-9]+' "$R/CHANGELOG.md" || true)"
  VER="$(printf '%s' "$VSRC" | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | head -1 | cut -c2-)"
fi
[ -n "$VER" ] || { echo "no version in CHANGELOG.md; pass --version" >&2; exit 1; }
echo "version $VER  (from: $VSRC)  commit $COMMIT"
EL="$R/electron/node_modules/electron/dist"
[ -x "$EL/electron" ] || { echo "no Electron runtime at $EL (cd electron && npm install && node node_modules/electron/install.js)" >&2; exit 1; }
[ -x "$TTYD" ] || { echo "no ttyd at $TTYD (--ttyd)" >&2; exit 1; }
# the carried skills: resolve the ref before any slow step, so a bad ref fails fast
[ -n "$SKILL_REF" ] || SKILL_REF="$(git -C "$R" tag --list 'skill-v*' --sort=-v:refname | head -1)"
[ -n "$SKILL_REF" ] || SKILL_REF=HEAD
SKILL_SHA="$(git -C "$R" rev-parse -q --verify "${SKILL_REF}^{commit}" 2>/dev/null)" || { echo "no commit or tag '$SKILL_REF' in $R (--skill-ref)" >&2; exit 1; }
# refuse a ref the app's installer cannot use safely (checked in the ref itself, before any slow step)
git -C "$R" show "$SKILL_SHA:skill/install.sh" 2>/dev/null | grep -q -- '--json' \
  || { echo "ref $SKILL_REF: install.sh missing or has no --json (needs #160)" >&2; exit 1; }
git -C "$R" show "$SKILL_SHA:skill/install.sh" | grep -q 'KEEP_REL = "skills/controller-staff/releases/v"' \
  || { echo "ref $SKILL_REF: install.sh removes earlier releases on update (needs board #163)" >&2; exit 1; }
git -C "$R" show "$SKILL_SHA:skill/payload/VERSION" >/dev/null 2>&1 \
  || { echo "ref $SKILL_REF: payload has no VERSION" >&2; exit 1; }
git -C "$R" show "$SKILL_SHA:skill/payload/MANIFEST" 2>/dev/null | grep -q 'releases/current$' \
  || { echo "ref $SKILL_REF: payload has no MANIFEST with a current release" >&2; exit 1; }
echo "skills: skill/ @ $SKILL_REF ($SKILL_SHA)"
# 3. always rebuild the web bundle; never trust an existing web/dist
[ -d "$R/web/node_modules" ] || { echo "no web/node_modules: run 'npm --prefix web ci' first (not done automatically)" >&2; exit 1; }
echo "rebuilding web/dist: npm --prefix web run build"
npm --prefix "$R/web" run build >&2 || { echo "web build failed" >&2; exit 1; }
[ -s "$R/web/dist/index.html" ] || { echo "web build produced no web/dist/index.html" >&2; exit 1; }
# the licenses of what the package carries must be those of this bundle (tools/third-party-notices)
"$R/tools/third-party-notices" --check >&2 || { echo "THIRD-PARTY-NOTICES.md does not fit this checkout (above)" >&2; exit 1; }
# web/dist is tracked in git: a diff after the rebuild means the committed bundle was stale (the package uses the fresh one)
DISTDIFF="$(git -C "$R" status --short -- web/dist)"
[ -z "$DISTDIFF" ] || echo "WARNING: rebuilt web/dist differs from the committed one ($(printf '%s\n' "$DISTDIFF" | grep -c .) path(s)); commit it on main" >&2

PKG=controller-staff-board; B="$P/build/${PKG}_${VER}_amd64"; O="$P/dist"
rm -rf "$B"; mkdir -p "$B/DEBIAN" "$O"
OPT="$B/opt/$PKG"
install -d -m 755 "$OPT/electron" "$OPT/app-root/csb" "$OPT/app-root/electron" "$OPT/app-root/web/dist" "$OPT/app-root/assets" "$OPT/app-root/skill-bundle" "$OPT/bin" \
  "$B/usr/bin" "$B/usr/share/applications" "$B/usr/share/icons/hicolor/512x512/apps" "$B/usr/share/icons/hicolor/192x192/apps" "$B/usr/share/doc/$PKG"

# Electron runtime, as npm delivered it
cp -a "$EL/." "$OPT/electron/"
chmod 4755 "$OPT/electron/chrome-sandbox"
# the board itself
install -m 755 "$R/board" "$R/view.sh" "$OPT/app-root/"
install -m 644 "$R/csb/"*.py "$OPT/app-root/csb/"
install -m 644 "$R/electron/main.js" "$R/electron/preload.js" "$R/electron/tray.js" "$R/electron/tray-labels.js" "$R/electron/package.json" "$OPT/app-root/electron/"
cp -a "$R/web/dist/." "$OPT/app-root/web/dist/"
install -m 644 "$R/assets/"*.* "$OPT/app-root/assets/"
install -D -m 644 -t "$OPT/app-root/assets/tray" "$R/assets/tray/"*.png   # the top-bar icons (#127)
install -m 755 "$TTYD" "$OPT/bin/ttyd"
# the carried skills, from the ref (never the work tree; checked above)
SB="$OPT/app-root/skill-bundle"
git -C "$R" archive "$SKILL_SHA:skill" install.sh payload | tar -x -C "$SB"
# versions only: a commit id of the checkout it was built in may exist in no repository a user can reach
printf 'board=v%s\nskills=%s\n' "$VER" "$(sed -n 's/^base=//p' "$SB/payload/VERSION")" > "$SB/SOURCE"
chmod 755 "$SB/install.sh"
# entry points
install -m 755 "$P/csb-board" "$B/usr/bin/csb-board"
install -m 644 "$P/$PKG.desktop" "$B/usr/share/applications/"
install -m 644 "$R/assets/icon-512.png" "$B/usr/share/icons/hicolor/512x512/apps/$PKG.png"
install -m 644 "$R/assets/icon-192.png" "$B/usr/share/icons/hicolor/192x192/apps/$PKG.png"
install -m 644 "$R/README.md" "$B/usr/share/doc/$PKG/README.md"
install -m 644 "$P/README.md" "$B/usr/share/doc/$PKG/PACKAGING.md"
install -m 644 "$R/CHANGELOG.md" "$B/usr/share/doc/$PKG/changelog"
install -m 644 "$R/LICENSE" "$B/usr/share/doc/$PKG/copyright"
install -m 644 "$R/THIRD-PARTY-NOTICES.md" "$B/usr/share/doc/$PKG/THIRD-PARTY-NOTICES.md"
install -m 644 "$EL/LICENSE" "$B/usr/share/doc/$PKG/copyright.electron"
install -m 755 "$P/postinst" "$B/DEBIAN/postinst"
install -m 755 "$P/prerm" "$B/DEBIAN/prerm"
install -m 755 "$P/postrm" "$B/DEBIAN/postrm"
find "$B" -type d -exec chmod 755 {} +

ELV="$(cat "$EL/version")"; TTV="$("$TTYD" --version 2>&1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)"
grep -qF "| ttyd | $TTV |" "$R/THIRD-PARTY-NOTICES.md" || echo "WARNING: THIRD-PARTY-NOTICES.md is not about ttyd $TTV: update packaging/third-party/ before handing this package out" >&2
grep -qF "Electron $ELV," "$R/THIRD-PARTY-NOTICES.md" || echo "WARNING: THIRD-PARTY-NOTICES.md is not about Electron $ELV" >&2
case "$HOMEPAGE" in https://*) HP=(-e "s|@HOMEPAGE@|$HOMEPAGE|");; *) HP=(-e '/^Homepage: @HOMEPAGE@$/d');; esac
sed -e "s/@VERSION@/$VER/" -e "s/@SIZE@/$(du -sk --exclude=DEBIAN "$B" | cut -f1)/" -e "s/@ELECTRON@/$ELV/" -e "s/@TTYD@/$TTV/" -e "s|@MAINTAINER@|$MAINTAINER|" "${HP[@]}" \
  "$P/control.in" > "$B/DEBIAN/control"
chmod 644 "$B/DEBIAN/control"

DEB="$O/${PKG}_${VER}_amd64.deb"
dpkg-deb --root-owner-group -Zxz --build "$B" "$DEB" >/dev/null
(cd "$O" && sha256sum "$(basename "$DEB")" > "$(basename "$DEB").sha256")
echo "built $DEB ($(du -h "$DEB" | cut -f1); Electron $ELV, ttyd $TTV)"

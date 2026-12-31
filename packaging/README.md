# packaging/ — the board as a releasable .deb (B110)

`packaging/build.sh` stages this checkout plus the Electron runtime and a static ttyd into one Debian package and
builds it with `dpkg-deb` (no root, no electron-builder). The board's sources are not changed: the package puts the
repo's own files under `/opt` and a launcher gives them a writable root per user.

```bash
cd electron && npm install && node node_modules/electron/install.js   # once: the Electron runtime
export CSB_MAINTAINER='Your Name <you@example.org>' CSB_HOMEPAGE=https://example.org/board   # required, both published
packaging/build.sh                      # => packaging/dist/controller-staff-board_<ver>_amd64.deb (+ .sha256)
packaging/build.sh --ttyd /path/ttyd --version 0.1.94
```

The version is the newest `## vX.Y.Z` heading of `CHANGELOG.md` (a `-prototype` suffix is dropped); the script
prints it with the heading it came from and the commit.

`CSB_MAINTAINER` ("Name <email>") and `CSB_HOMEPAGE` (an https URL, or set but empty for no Homepage line) go into the
package's control file, where every user can read them. The script stops (exit 2) when either is not set, and prints both
when they are; it does not fall back to `git config` or the `origin` remote. For a package of your own, never handed out:
`CSB_MAINTAINER='local build <root@localhost>' CSB_HOMEPAGE= packaging/build.sh`.

The package also carries `CHANGELOG.md` as it is in the checkout, so a package that others will get is built from the
public repository's checkout.

Guards (since 2026-11-05): the script refuses to build unless the checkout is a clean `main` (exit 3;
`--allow-dirty` overrides, for local experiments only — never archive such a package), and it always runs
`npm --prefix web run build` before staging, so `web/dist` is never taken on trust. It does not install
dependencies: without `web/node_modules` it stops and points at `npm --prefix web ci`. Since `web/dist` is tracked,
a rebuild that differs from the committed bundle prints a warning (the committed bundle was stale).

`THIRD-PARTY-NOTICES.md` lists the third-party software in the package with its licenses. `tools/third-party-notices`
writes it: the npm packages from the build itself, ttyd and its libraries from `packaging/third-party/`, kept by hand.
`build.sh` stops when the file is out of date, and warns when the ttyd or Electron it packs is another version.

**Handing a package out: FFmpeg's source goes with it.** The Electron runtime contains FFmpeg (`libffmpeg.so`), which is under
the LGPL 2.1 or later. Put its source next to the `.deb`, in the same release:

```
REV=2b68d2babae73714846961fb0ee47e3b3d2e39a9    # for Electron 44.9.3; kept in packaging/third-party/electron.md
curl -fLo ffmpeg-source-${REV:0:12}.tar.gz https://chromium.googlesource.com/chromium/third_party/ffmpeg.git/+archive/$REV.tar.gz
```

After an Electron upgrade `tools/third-party-notices` stops until `electron.md` is about the new version. The revision is
`ffmpeg_revision` in Chromium's `DEPS`, at the `chromium_version` in Electron's `DEPS`. Check it: the version in
`chromium/config/Chrome/linux/x64/libavutil/ffversion.h` there is the one `strings libffmpeg.so | grep 'FFmpeg version'`
prints, and Electron's `patches/ffmpeg` still changes nothing for Linux.

## Platform interface

The files the board reads from the controller-staff platform at run time. Field names only; none of these is in
the package, and a missing file must never break the board.

| file | fields | read by the board today |
|---|---|---|
| `notes/health/board-fd.json` (head workspace; `CSB_BOARD_FD`) | `ts` `limit` `max` `warn` `warn_at` `procs` | yes, `/api/health` |
| `notes/health/stuck-procs.json` (`CSB_STUCK_PROCS`) | `ts` `count` `procs` | yes, `/api/health` |
| `notes/health/guard-integrity.json` | `ts` `baseline_ts` `changed` `items` | not yet |
| `notes/health/claude-backup.json` | `ts` `warn` `restic_age_h` `mirror_age_h` `mirror_commit_age_h` `mirror_run_ok` | not yet |
| `notes/health/beacon-lint.json` | `ts` `elapsed_s` `instances` | not yet |
| `~/.claude/skills/controller-staff/releases/current` (symlink) | the platform version it points to | not yet |
| `board.json` (the app root; written by the collector) | `generated` `workspaces` `errors` | yes, everything |

The `notes/health/` files are read from the directory named by `CSB_HEALTH_DIR` (the head workspace's
`notes/health/`), set in the server's environment, e.g. a systemd drop-in for `csb-server.service`. Unset, nothing is
read and the health rows are simply absent.

## What is in the package

| path | what |
|---|---|
| `/opt/controller-staff-board/electron/` | the Electron runtime, exactly as `npm install electron` delivers it (`chrome-sandbox` 4755) |
| `/opt/controller-staff-board/app-root/` | `board`, `view.sh`, `csb/*.py`, `web/dist/`, `assets/`, `electron/{main.js,preload.js,package.json}` |
| `/opt/controller-staff-board/app-root/skill-bundle/` | the workflow skills the app carries (#160, #164): `install.sh` + `payload/` from `skill/` of one commit or tag of this repository, and `SOURCE` (the board and skill versions) |
| `/opt/controller-staff-board/bin/ttyd` | static ttyd binary |
| `/usr/bin/csb-board` | launcher (below) |
| `/usr/share/applications/controller-staff-board.desktop` + icons | the menu entry: `Exec=csb-board` |
| `/usr/share/doc/controller-staff-board/` | README, PACKAGING, changelog, `copyright` (this project's license), `THIRD-PARTY-NOTICES.md`, Electron license |

The package carries a read-only copy of the workflow skills in `app-root/skill-bundle/`; it reaches `~/.claude`
**only** when the user clicks Install (or an update) on the start page, which runs that `install.sh` after showing its
dry run. The package's own scripts (postinst / prerm / postrm) never touch `~/.claude`; removing the package leaves the
installed skills alone. To remove them too, run `/opt/controller-staff-board/app-root/skill-bundle/install.sh --uninstall`
**before** removing the package: the script goes with it. Afterwards, `skill/install.sh --uninstall` in a clone of this
repository does the same; it goes by the record in `~/.claude/.cs-install/`, not by the copy that did the install.

The copy comes from this repository's `skill/` by `git archive REF:skill` of one ref (`--skill-ref`, default the
newest `skill-v*` tag that `skill/sync.sh` writes at each release, else `HEAD`), never from the work tree. `build.sh`
refuses a ref whose `install.sh` has no `--json` (#160) or would remove the earlier releases on an update (#163),
and a payload without `MANIFEST`, `VERSION` or a current release.

## How it runs when installed

`board`, `csb/server.py` and `csb/collector.py` all take the directory they live in as the app root and write
`board.json` there. `/opt` is read-only, so `csb-board` builds `~/.local/share/controller-staff-board/app/` on every
start: symlinks `board view.sh csb web assets skill-bundle` → `/opt/.../app-root/`, copies of the three `electron/` files
(main.js resolves its root from `__dirname`), and `electron/node_modules/electron/dist/electron` → the packaged
binary, which is the path both `board` and `server.py` expect. Then `cd` there and `board open electron`
(`csb-board <subcommand>` forwards to `board`). `TTYD` is pointed at the packaged binary.

Run-time state stays where the repo version keeps it: `~/.cache/controller-staff-board/` (logs),
`~/.config/controller-staff-board/` (terminal renderer and font), `~/.local/state/controller-staff-board/` (restart jobs, new sessions).
Removing (or purging) the package leaves these three and `~/.local/share/controller-staff-board/` in place; the README's
Uninstall section says how to delete them.
The three services are transient `systemd --user` units, as before; the package adds no timer or daemon.

## Known limits of v1

- On remove / upgrade, `prerm` stops every logged-in user's `csb-*` units (otherwise they keep running from deleted files).
- If the server dies while a window is open, main.js retries the page and, failing that, runs `<root>/board up`
  itself — in the package that root is the per-user one, so this works; but a window started by hand with the raw
  Electron binary (not via `csb-board`) would use `/opt` and fail to write `board.json`.
- The package carries the whole Electron runtime (~280 MB installed, ~95 MB .deb). Upgrading Electron = rebuild.
- Debian 13 and Ubuntu 24.04 package names are both accepted in `Depends` (`…t64 | …` alternatives).

## Testing

1. Container (install / layout / uninstall only, no window):
   `podman run --rm -v ./packaging/dist:/pkg:ro debian:13 bash -c 'apt-get update -qq; apt-get install -y /pkg/*.deb; dpkg -L controller-staff-board | head; csb-board status; apt-get remove -y controller-staff-board'`
2. A desktop VM (Ubuntu or Debian with GNOME): `sudo apt install ./controller-staff-board_<ver>_amd64.deb`, then the
   menu entry "Controller-Staff Board" → the window opens, `board up` starts the three units, the page renders an
   empty board (no Claude sessions there). `csb-board status` shows the units; `csb-board down` stops them.

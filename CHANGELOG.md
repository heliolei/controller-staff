# Changelog

Every user-visible change, newest first.

## v0.1.228 · 2027-01-01

**The README says how to uninstall**

[README.md](README.md#uninstall) has an Uninstall section: remove the skills first, then the app, because the script that removes
the skills goes with the package. It also says what to do if you removed the app first, what stays on your machine, and how to
delete that too. `packaging/README.md` gives the script's full path and the same order.

## v0.1.227 · 2027-01-01

**The third-party notices say where FFmpeg's source is, and list what was missing**

[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) now says that FFmpeg, inside the Electron runtime, is used under the LGPL 2.1
or later, and gives the exact source revision. It also lists GCC's support library and the image decoder libraries inside the
ttyd binary, gives the exact version of its C library, and has the license notices of libuv's BSD and ISC parts. It says, too,
that no lawyer has reviewed it. `packaging/README.md` says how to put FFmpeg's source next to a package you hand out.

## v0.1.226 · 2027-01-01

**Third-party licenses are listed, in the repository and in the package**

[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) names the third-party software the package carries, with versions and license
texts: the npm packages in the page, the KaTeX fonts, ttyd and the libraries in its binary, and where Electron's own license
files are. The package has it, and this project's MIT license, in `/usr/share/doc/controller-staff-board/`.
`tools/third-party-notices` writes the file; `packaging/build.sh` stops when it is out of date.

## v0.1.225 · 2026-12-31

First public version: the board (Electron window, local server, terminals) and the controller-staff workflow skills it can
install. Earlier versions were internal and are not listed.

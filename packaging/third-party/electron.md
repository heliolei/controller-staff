**FFmpeg.** Electron 44.9.3 comes with FFmpeg as a separate shared library, `/opt/controller-staff-board/electron/libffmpeg.so`.
FFmpeg is used under the GNU Lesser General Public License, version 2.1 or later; the library itself reports that license, and
its build has the GPL and non-free parts off. The license text is in the FFmpeg entry of `LICENSES.chromium.html`.

- The file is the one from Electron's own release; controller-staff did not change or rebuild it.
- Its source is Chromium's copy of FFmpeg at revision `2b68d2babae73714846961fb0ee47e3b3d2e39a9` (FFmpeg version string
  `git-2026-07-15-db0156ccfb`), the one named by Chromium 152.0.7977.167, which Electron 44.9.3 is built from:
  <https://chromium.googlesource.com/chromium/third_party/ffmpeg.git/+/2b68d2babae73714846961fb0ee47e3b3d2e39a9>, as an archive
  <https://chromium.googlesource.com/chromium/third_party/ffmpeg.git/+archive/2b68d2babae73714846961fb0ee47e3b3d2e39a9.tar.gz>.
- Electron's one patch to it changes only the macOS build. The patch and the build settings are in Electron's repository:
  <https://github.com/electron/electron/tree/v44.9.3/patches/ffmpeg>,
  <https://github.com/electron/electron/blob/v44.9.3/build/args/release.gn>.
- You may replace the file with your own compatible build. Nothing in controller-staff's license forbids changing the package
  for your own use, or reverse engineering it to debug such changes.

**Other parts under the LGPL.** `LICENSES.chromium.html` also has LGPL texts for other parts, WebKit (Blink) among them. It is
Chromium's list; which of those parts are in the Linux build was not checked one by one. Their source is Chromium's, at
<https://chromium.googlesource.com/chromium/src/+/refs/tags/152.0.7977.167>, with the changes in Electron's `patches` directory.

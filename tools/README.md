# tools/

## term-latency.mjs (#106)

Measures how long a keystroke and a burst of output take to show in a board terminal, per xterm.js renderer
(`canvas`, `webgl`, `dom`), in headless Chromium and/or in the Electron host under Xvfb (`electron/test/run.sh`).
It runs on its own stack only: tmux on `-L t106` with scratch sessions, a ttyd on a test port (default 17781) started
with the board's own arguments (same `ttyd-index.*.html`, same `view.sh`), and a stand-in board origin on port − 1
serving a page of terminal iframes laid out as the board does. The main tmux server, ttyd :7681 and the user's
windows are not touched; everything is torn down at exit.

```
node tools/term-latency.mjs                                   # 3 renderers, headless Chromium, 30 samples
node tools/term-latency.mjs --host chromium,electron --tabs 6 --busy --out /tmp/tl
```

- `--renderer canvas,webgl,dom` · `--host chromium,electron` · `--samples 30` · `--flood 400` (lines, 0 = skip)
- `--tabs N`: N terminal iframes, only the first measured; `--busy`: the hidden ones print a clock 20×/s
- Columns: **echo** = `term.input()` → text in `term.buffer`; **render-after-parse** = buffer → next `term.onRender`;
  **input→frame** = input → two `requestAnimationFrame`s later (≈ shown; ~25 ms at 60 Hz is the floor);
  **flood** = time for 400 full-width coloured lines to be printed and shown, xterm render calls, worst rAF gap, long tasks.
- Needs `playwright-core` (resolved from node_modules, `PLAYWRIGHT_CORE`, or the npx cache) and `/usr/bin/google-chrome`
  (`CHROME=`) for the Chromium host; `Xvfb` and `electron/node_modules` for the Electron host.
- Xvfb has no GPU (Electron reports `gpu_compositing: disabled_software`): it cannot reproduce Wayland / GPU
  compositing effects, only the renderer's own cost.

## third-party-notices

Writes `THIRD-PARTY-NOTICES.md`, the licenses of the third-party software in the package. Run it after a change to
`web/package-lock.json`, `electron/package-lock.json` or `packaging/third-party/`; `--check` only tells whether the file is
up to date (`packaging/build.sh` runs that). Needs `npm --prefix web ci` first.

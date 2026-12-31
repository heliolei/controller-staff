# The board app — details

What the README leaves out: what each screen shows, internals, commands, security model, file layout.

A local web board for the controller-staff workflow: every workspace, every Claude Code session in it, and a live terminal or a rendered transcript for each, in one window. Built only on what is already on the machine (`_beacons/` files, the tmux tree, `claude agents --json`, local transcripts). Binds to `127.0.0.1` only; nothing leaves the machine.

## What it shows

- **Home:** one card per workspace with its sessions, role, task, status and last activity. A workspace is a folder with a `_beacons/` directory; the board finds it in two ways: a Claude Code session is running in or under it, or it is in the skill's workspace registry (written when a folder is made a workspace), so a workspace with nothing running still has its card. Lines with no session running are listed as asleep, with a Wake button.
- **Workspace page:** a sidebar of sessions and tabs. *Overview* has the sessions table, the decisions waiting for you and the latest handoff's "next session" lines. One tab per session with two views: *Terminal* (the tmux window through ttyd, you type into the real session) and *Chat* (the transcript rendered from `~/.claude/projects/**/<sid>.jsonl`, with a send box).
- **Needs attention** (a session's state, not the decisions list): red = a dialog is open in the session; accent "waiting Nm" = it replied and you have not looked since. Shown on cards, sidebar, tabs and the window title. The decisions waiting for you are a separate list: the sidebar panel labelled *Waiting for you* and the Overview section labelled *Pending rulings*.
- **Window:** the Electron window (`electron/`, frameless, the board draws its own buttons and drag strips); it is the board's only window host. A browser tab on `http://127.0.0.1:7680/app.html` shows the board too, but cannot open folder dialogs, so it cannot create workspaces. Five colour themes; right-click opens the board's menu, Shift+right-click Chromium's.

## Internals

```
claude agents --json ─┐
tmux list-panes       ├─► csb/collector.py ─► board.json ─► web/ (browser)
_beacons/*.md|json    ┘        every 30 s              ▲          │
                                                       │          ├─ iframe ──► ttyd :7681 ─► view.sh ─► tmux attach
~/.claude/projects/**/*.jsonl ─► csb/server.py :7680 ──┘          └─ /api/chat, /api/send, /api/flow, /api/restart …
```

Three transient systemd user units, started by `board up` with `systemd-run --user --collect`: `csb-refresh` (collector every 30 s), `csb-server` (:7680) and `csb-ttyd` (:7681). They outlive the shell and the tmux server; `systemctl --user status 'csb-*'` and `journalctl --user -u csb-server` work as usual. Logs also go to `~/.cache/controller-staff-board/`.

## Requirements

Linux with tmux 3.x (sessions must run inside tmux to get a Terminal view) · Python ≥ 3.10, standard library only · Claude Code with `claude agents --json` · [ttyd](https://github.com/tsl0922/ttyd) 1.7.x: `$TTYD`, else `~/.local/bin/ttyd`, else `ttyd` on `PATH` · Node.js + npm for the Electron window and for rebuilding `web/` (`web/dist/` is committed, so not needed just to run) · optional: the GNOME extension [window-calls](https://github.com/ickyicky/window-calls) for cross-window raise.

## Usage

```bash
./board up              # start the three units; prints http://127.0.0.1:7680/app.html
./board open            # open a board window (Electron); runs `board up` first if the board is not running
./board open 'http://127.0.0.1:7680/app.html#ws=<key>&t=<target>'   # outside link: the open window goes there and comes to the front
./board host electron   # add a GNOME launcher for the board window (app grid and dock)
./board status          # units, ports, /api/health; warns if a port is reachable beyond 127.0.0.1 or held by another program
./board ttyd            # restart only ttyd, e.g. after `echo dom > ~/.config/controller-staff-board/ttyd-renderer`
./board down            # stop the three units and the board's viewer tmux sessions
```

Electron, first time: `cd electron && npm install && node node_modules/electron/install.js`; without it `board open` says so and exits 1. `board open electron …`, as older launchers and notification links write it, still works.

ttyd on Debian/Ubuntu: `sudo apt install ttyd` also enables the package's own `ttyd.service` on 127.0.0.1:7681, the board's terminal port. Stop it with `sudo systemctl disable --now ttyd`; until then `board up` refuses to start (exit 1, naming the port) and `board status` warns. A missing ttyd also makes `board up` exit 1 before anything is stopped or started.

Terminal renderer: `dom` avoids the short freezes the canvas renderer can show on bursts of CJK output; the file is read when the ttyd unit is created. Terminal font: a CJK-capable monospace face by default; `~/.config/controller-staff-board/ttyd-font` (a CSS font-family line) overrides it, applied by `board ttyd`.

## Security model

Both ports bind to `127.0.0.1`. `POST /api/send`, `/api/focus`, `/api/window` accept only the board's own `Origin` and only targets present in the current `board.json`. Every POST route refuses a request without that `Origin`. `POST /api/act` (workflow actions: creating a workspace, starting a controller, a new session, sleep, wake) also wants the token the server writes at each start into `$XDG_RUNTIME_DIR/controller-staff-board/act-token-<port>` (0600); the Electron host reads it for its own page. ttyd runs writable (`-W`) because typing is the point; anyone with a shell here already has that. Transcripts are read in place and never copied.


## Repository layout

```
board                   process manager (bash): up · down · status · open · host · ttyd
view.sh                 ttyd entry point, one grouped tmux session per viewer
csb/                    Python back end, run from the repo root
  collector.py          → board.json (one round per run; importable, main() does the round)
  server.py             HTTP server and APIs
  flow.py               message flow between sessions (/api/flow)
  restart.py            restart a session onto the installed Claude Code build (/api/restart)
  tmuxsock.py           the main tmux server's socket
  actions.py            workflow actions the board may start: it calls the workspace's own scripts
  limits.py             plan usage per AI provider, for the status-bar strip
web/                    front end (React + Vite); web/dist/ is built, committed, served at /app.html
electron/               Electron window host (main.js, preload.js); Xvfb tests in electron/test/
assets/                 favicon, logo, ttyd-menu.js (right-click bridge injected into ttyd's page)
test/collector/         mapping contract tests: python3 -m unittest discover -s test/collector
packaging/              builds the .deb: the app, its Electron runtime, ttyd and the workflow skills it can install
tools/                  term-latency.mjs, terminal latency probe per xterm.js renderer
HOST.md                 the page ↔ window-host contract · CLAUDE.md  instructions for Claude Code sessions
docs/                   README companions: philosophy, how it works, architecture, roadmap, this page
CHANGELOG.md            what changed, newest first · board.json  generated, ignored
skill/                  the workflow itself: Claude Code skills, protocol, templates, scripts, guard hooks
  payload/              export of the canonical copy (skill/export.sh); do not edit by hand
  install.sh            install into ~/.claude (--dry-run, --uninstall)
```

## Known limitations

A tmux window has one size: when the browser and a local terminal show the same window, the one you last used sets it. The Chat view renders a minimal Markdown subset. Right-click in the drag strips opens the window manager's menu, not the board's.

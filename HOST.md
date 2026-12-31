# HOST.md: the board page and the window that hosts it

The board page (`web/`, served at `/app.html`) runs in one window host: the Electron shell (`electron/`, from #88 on).
The Chrome app window it started in was removed in #233; the WebKitGTK host (#66) and the single-file page were
retired in #115, and the per-member file:line columns that pointed into them are gone with them. A plain browser tab
on the same URL still shows the board, with no host at all. This file is the contract between the page and its host. The page learns what
its host can do **only** through `window.boardShell` (plus one user-agent token for the terminal frames, §3); nothing
else in the page may depend on which host it is in. A host that implements none of it is a browser, and the page must
still work there: that is the browser path (Chromium's behaviour, which Electron shares), and it is the fallback for
every item below.

Status: design (#88 stage 1). Line numbers are those of `electron-host` at 6aa5f0d.

## 1. The object

The host defines `window.boardShell` in every top frame **before any page script runs** (Electron: built in the main
world from the preload, `electron/preload.js`). The terminal frames
(ttyd, :7681, cross-origin) get no bridge; they talk to the board page by `postMessage` (§3).

The page detects the host with `SHELL = !!(window.boardShell && window.boardShell.host)` (`web/src/lib/shell.ts`) and each
capability by the presence of its member (`window.boardShell.poke`, `.readText`, …). Rule for both sides:
**every member is optional; absent means "do what a browser does".**

### 1.1 Identity

| member | type | contract |
|---|---|---|
| `host` | string | `'electron'` (`'webkitgtk'` was the retired host, #115). Truthy = "a board shell": the page adds `html.shell` (own drag strip and window buttons), counts itself as an app window for the title, and tells the server `host:'electron'` when it asks for a new window (`server.py` `open_window`). |
| `version` | number | bridge version, `1`. Bumped on an incompatible change of any member below. Not read by the page today. |
| `maximized` | boolean | the window's maximized state, kept current by the host through `_state`. |

### 1.2 Window (page → host, fire and forget)

| member | args | when the page calls it | host must | absent ⇒ |
|---|---|---|---|---|
| `move(e)` | the `mousedown` event (`screenX/Y` used) | primary press on the drag strip (`#drag`, `#tabs`, `.sbhd`, not on a control) | start a compositor move (Wayland: only way to move an undecorated window) | no strip; the page has no drag region |
| `resize(edge, e)` | `'NORTH'`…`'SOUTH_EAST'`, the event | press on an edge strip, where a host injects them (Electron: native resize borders, not used) | start a compositor resize; ignore while maximized | no edges |
| `close()` | — | window button ×; the host's own error page | close this window | button hidden with `html.shell` gone |
| `minimize()` | — | window button – | iconify | as above |
| `maximize()` | — | window button □, double press on the strip | **toggle** maximized | as above |
| `open(url)` | string | — (unused: the page uses `window.open`, which the host must handle anyway, §2) | open a board URL in a new window of this host | `window.open` |
| `lock(ws)` | workspace key or `null` | the window is locked to / unlocked from a workspace (`setLock`) | remember it with the window, so a restore after reboot reopens the window locked (#78) | lock lives in `sessionStorage` only, lost on reboot |
| `pick()` | — → `Promise<{pick, path} \| {refused, path} \| {canceled} \| {error}>` | "Choose a folder" of the start page and of "+ New workspace" (#159) | open the system's folder dialog in the host's own process, hand the chosen path to the server itself (`POST /api/pick` with the host token from `$XDG_RUNTIME_DIR/controller-staff-board/host-token-<port>`), give the page the ticket | member absent: the page offers no folder choice and says so; a page can never name a folder itself |

### 1.3 Clipboard and drag (page → host, async)

These exist because WebKitGTK 2.54 cannot do what Chromium does (webkit.org/b/324466, /b/271957, /b/325114). A host
whose engine can should **not** define them; the page then takes the browser path.

| member | returns | when | host must | absent ⇒ |
|---|---|---|---|---|
| `readText()` | `Promise<string>`, `''` when nothing to read | menu Paste; a terminal paste whose text the engine blanked (#83) | read CLIPBOARD text natively, never crash on an ownerless clipboard (#74) | `navigator.clipboard.readText()` |
| `readURIs()` | `Promise<string[]>` of `file://` URIs, `[]` when none | a paste with no Files and no text (#77): file copied in the file manager, screenshot | read the clipboard's `text/uri-list` natively | `navigator.clipboard.read()` image blobs only |
| `dragURIs` | `string[]`, set by the host | read once at a drop whose `dataTransfer` carried no files (#72), then cleared by the page | set it to the `file://` URIs of the drag over the window, before the drop | `dataTransfer.files` / `getData('text/uri-list')` only |

### 1.4 Focus (page → host)

| member | args | when | host must | absent ⇒ |
|---|---|---|---|---|
| `poke(x, y)` | CSS px of the top frame | once per load of a shown terminal iframe (#86) | deliver one synthetic left press + release at (x, y), so the cross-origin frame has a user gesture and `focus()` works there | nothing: the engine honours `focus()` (Chromium) |

### 1.5 Host → page

| member / event | contract |
|---|---|
| `_state(st)` | host calls it on maximize change and after every load with `{maximized}`; sets `maximized`, toggles `html.bs-max`, dispatches `boardshell`. The Electron host also sends `focused` (on focus change too) and toggles `html.bs-blur` when it is `false`, which dims the window buttons (#91); a host without it leaves them undimmed. It also sends `zoom` (on zoom change too), set as `--zf` on `html`: the window buttons divide their sizes by it to keep their screen size (#93); absent ⇒ 1 |
| event `boardshell` | `CustomEvent` on `window`, `detail = st`; page updates the □ button title |
| `_text(id, text, err)` | resolves (or rejects with `err`) the pending `readText` / `readURIs` promise `id` |
| `_drag(uris)` | sets `dragURIs` |
| `_ime()` | page answers the focused frame's content origin `{x,y}` (JSON) so the host can correct the IME caret rect (#68) |
| `_n`, `_p` | private promise bookkeeping of the bridge |

Private (`_`) members are the bridge's own plumbing: an Electron preload implements the same visible behaviour with
`ipcRenderer.invoke` instead and need not expose them.

## 2. Host duties outside the bridge

What the host does around the page that the page never asks for (inherited from the retired WebKitGTK host, #66);
the Electron host covers each one, natively or by code; the matrix of stage 2 checked them.

| duty | Chromium / Electron expectation |
|---|---|
| UA token `BoardShell/1` (ttyd frame workarounds, §3) | **must not** be sent: those workarounds are WebKit-only |
| one process, second launch hands URL over | `app.requestSingleInstanceLock` + `second-instance` |
| "New Window" in dock | `.desktop` `Actions=new-window` → second-instance |
| app id / WM_CLASS `controller-staff-board` | `app.setName` + `--class` / desktop name |
| `document.title` → toplevel title (server's `/api/raise` finds windows by title) | default in Electron |
| restore open windows + locks after reboot (`shell.json`) | same file format, own path |
| server not up ⇒ `board up`, retrying error page | same |
| page process crash ⇒ error page + reload | `render-process-gone` |
| `window.open` / `target=_blank`: board URL → new window, else browser; no-URL `open()` (xterm links) | `setWindowOpenHandler` |
| navigation never leaves the board; links → `xdg-open` | `will-navigate` + `shell.openExternal` |
| permissions: clipboard + notifications for the board origin only | `setPermissionRequestHandler` |
| page draws its own menu; Shift+right-click = engine menu (Inspect) | `context-menu` event |
| keys after the page: Ctrl+R / F5 reload, Ctrl+Shift+R, Ctrl+Shift+I, zoom; a terminal keeps them | `before-input-event` is **before** the page; needs the same "only if the page left it" order |
| touchpad pinch never scales the page for good | `setVisualZoomLevelLimits(1,1)` |
| paste key on an ownerless clipboard swallowed | not needed (Chromium bug-free) — verify |
| IME caret rect corrected for iframes (fcitx candidates at the cursor) | not needed if Chromium's IME is right — verify with fcitx |
| closing a window frees its web process | default — verify |
| window size remembered (free-floating only) | `getNormalBounds` |

Outside open (#134): `board open electron <URL>` hands a board URL to the running host. A URL with `#ws=<k>[&t=<target>]` (no `&lock=1`) goes to an open window — one locked to `<k>`, else an unlocked one showing `<k>`, else the last focused unlocked one — by setting `location.hash` (no reload; the page's `hashchange` route opens the workspace and the session tab, then reduces the hash to `#ws=<k>`), and raises it through window-calls (show + focus without it). A window locked to another workspace is never used; with no usable window, or no URL, a new window opens.

## 3. The terminal frames

ttyd's page (:7681) gets `assets/ttyd-menu.js` appended by `board up` (`board:15-33`). It has no bridge and talks to
the board page by `postMessage` (`cs: ctx | focusin | images | paste | paths | open` up, `paste | focus | paths` down).
It decides its WebKit workarounds by the UA token `BoardShell/` (`ttyd-menu.js:28`, `:55`, `:58`):

- paste routing to the board when the engine blanked the clipboard (#77 / #83);
- swallowing the `poke` press on the 3 px corner (#86);
- synthetic `compositionstart` before a composition-less IME commit (#69).

Contract: the token means **"WebKit quirks needed"**, not "a shell". The Electron host sends no token, so the frame
behaves as in a browser. If a future quirk is Chromium-only, it gets its own token; quirks never key off `host`.

`/api/window` (a new window for one workspace): `server.py` `open_window` always starts an Electron window, from a
board window or a browser tab alike; the page no longer sends a `host` field, and one sent by an older page is
ignored (#233).

## 4. Platform contract

What lies **under** the shell and does not port with it. Electron makes the window cross-platform; these stay as they
are until someone needs another OS.

| item | today (Linux, this machine) | where | macOS | Windows |
|---|---|---|---|---|
| **tmux** | every line's session; one server by socket (#53); view sessions per tab (`view.sh`) | `tmuxsock.py`, `view.sh`, `server.py`, `restart.py` | Homebrew tmux, same code | none native ⇒ WSL2 only (board + tmux + ttyd inside WSL, window on Windows pointing at `127.0.0.1`) |
| **ttyd** | `$TTYD`, else `~/.local/bin/ttyd`, else `ttyd` on `PATH`; on :7681, `-W`, index with `ttyd-menu.js` | `board:6`, `:15-33`, `:49` | Homebrew ttyd, same | WSL2 (same as tmux); native ttyd exists but has no tmux to attach to |
| **systemd** user units | `csb-server`, `csb-refresh`, `csb-ttyd`, `csb-electron-*` via `systemd-run --user` (#55) | `board:10-14`, `:39-90`, `server.py:326` | launchd agents (`launchctl bootstrap gui/$UID`), or the Electron main process supervising its children | WSL2 with systemd enabled (`/etc/wsl.conf`), or the Electron main supervising them |
| **xdg-open** | open file in default app (#71) | `server.py` | `open` | `start` / `explorer.exe` (from WSL: `wslview`); in the shell itself `shell.openExternal` covers all three |
| **fcitx** (input method) | fcitx5 through Chromium's own IME support | `electron/main.js` | system IME, Chromium native | system IME, Chromium native |
| window-calls (GNOME extension) | `/api/raise` lists / activates windows across desktops (#57) | `server.py:295-314` | none; Electron `win.focus()` from main via IPC instead | same as macOS |
| `.desktop` launcher, app id | `board host electron` writes it; dock icon, alt-tab grouping | `board` | `.app` bundle | Start-menu shortcut / AppUserModelID |
| XDG dirs | config `~/.config/controller-staff-board`, data, cache, `$XDG_RUNTIME_DIR` | `electron/main.js`, `server.py` | `app.getPath()` | `app.getPath()` |

Direction (to be ruled on, not decided here): keep server + tmux + ttyd Unix-only, make the window host portable,
and treat "Windows" as "Electron on Windows, everything else in WSL2".

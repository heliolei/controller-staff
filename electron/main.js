// Controller-Staff Board, Electron host (#88): the board page in a frameless Chromium window.
//
//     npm start [-- URL ...]          # default URL: http://127.0.0.1:7680/app.html
//
// The window side of HOST.md: the page learns about this host only through window.boardShell (preload.js); every
// duty of HOST.md §2 is here. The server, the collector, ttyd and tmux are not touched: closing the last window
// leaves them running, and a start that finds no server only runs `board up` (#79), as the retired WebKitGTK shell did.
//
// One process per user (requestSingleInstanceLock): a second start hands its URLs over and exits, so every window
// shares one Chromium profile (localStorage, BroadcastChannel), as the windows of one Chrome profile do. The open
// windows (URL + workspace lock) are kept in electron.json (#78): a start with no URL
// reopens them. Tests run their own instance by giving it its own XDG_CONFIG_HOME / XDG_DATA_HOME and CSB_PORT.
//
// The top-bar icon (#127, tray.js): with it, closing the last window leaves the app in the top bar, and its menu's Quit
// ends it. CSB_ELECTRON_TRAY=0 turns it off (the last window closed then quits, as before); it is off under
// CSB_ELECTRON_TEST unless CSB_ELECTRON_TRAY=1.
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require('electron');
const fs = require('fs'), http = require('http'), net = require('net'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');

const PRG = 'controller-staff-board';               // X11 WM_CLASS / Wayland app_id, the launcher's StartupWMClass
const PORT = +process.env.CSB_PORT || 7680;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const TTYD = `http://127.0.0.1:${PORT + 1}`;          // the terminals' origin (board: ttyd on the next port)
const HOME_URL = `${ORIGIN}/app.html`;
const TITLE = 'Controller-Staff Board';
const DEBUG = process.env.CSB_ELECTRON_DEBUG === '1';  // page console to stdout, extra log lines
const xdg = (v, d) => process.env[v] || path.join(os.homedir(), d);
const CFG = path.join(xdg('XDG_CONFIG_HOME', '.config'), PRG);                // electron.json: size + open windows
const DATA = path.join(xdg('XDG_DATA_HOME', '.local/share'), PRG, 'electron'); // the Chromium profile
const ROOT = path.resolve(__dirname, '..');
const UP = (process.env.CSB_ELECTRON_UP || '').split(/\s+/).filter(Boolean);    // starts the server (#79); tests override it
if (!UP.length) UP.push(path.join(ROOT, 'board'), 'up');
// B302: what a person types to start the board: an installed .deb has only `csb-board` on PATH, which links `board` in here
const BOARD_CMD = (() => { try { return fs.lstatSync(path.join(ROOT, 'board')).isSymbolicLink() ? 'csb-board' : 'board'; } catch (e) { return 'board'; } })();
const SERVER_UNIT = process.env.CSB_ELECTRON_UNIT || 'csb-server.service';   // tests name a unit that does not exist
const RESTART = (process.env.CSB_ELECTRON_RESTART || '').split(/\s+/).filter(Boolean);   // the tray's Restart csb-server (#127)
if (!RESTART.length) RESTART.push(path.join(ROOT, 'board'), 'server');

const log = (...a) => { if (DEBUG) console.log('[electron]', ...a); };
const note = (...a) => console.log('[electron]', ...a);  // always logged: rare events worth a line
// #139: stdout / stderr are a pipe into the unit's awk (electron.log). A stop of the unit kills awk too; the next line
// written would fail with EPIPE, an uncaught exception, which Electron shows as a modal error box that blocks the main
// process for good. Lines written after awk is gone are dropped instead.
for (const s of [process.stdout, process.stderr]) s.on('error', () => {});
// an .html file shown as a page (csb/server.py, preview_csp): on the board's port but not the board, so it gets no window,
// token, picker or permission; only a frame may load it, and that frame goes nowhere else
const isPreview = u => u.startsWith(ORIGIN + '/api/preview/');
const isBoard = u => u === ORIGIN || (u.startsWith(ORIGIN + '/') && !isPreview(u));
const isTtyd = u => u === TTYD || u.startsWith(TTYD + '/');
const isWeb = u => /^https?:\/\//.test(u);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const argUrls = argv => argv.slice(1).filter(a => isWeb(a));

app.setName(PRG);
app.setDesktopName(PRG + '.desktop');                 // Wayland app_id: the .desktop file `board host` writes
app.setPath('userData', DATA);
// Input method (#68 #69 #87): by default Chromium's own Wayland setup (no IME switches).
// CSB_ELECTRON_IME=wayland asks for text-input-v3 explicitly; =x11 runs the window under XWayland, where fcitx comes
// in through GTK's IM module as in an X11 app. For the live fcitx check, not for everyday use.
const IME = process.env.CSB_ELECTRON_IME || '';
if (IME === 'wayland') { app.commandLine.appendSwitch('enable-wayland-ime'); app.commandLine.appendSwitch('wayland-text-input-version', '3'); }
else if (IME === 'x11') app.commandLine.appendSwitch('ozone-platform', 'x11');

const TRAY = process.env.CSB_ELECTRON_TRAY ? process.env.CSB_ELECTRON_TRAY !== '0' : !process.env.CSB_ELECTRON_TEST;
let size = null, saved = [], quitting = false, tray = null;

// ---- the unit this process was started in (#139)
// `board open electron` starts the app as a csb-electron-*.service user unit. Once the window appears, GNOME Shell
// moves this (main) process into an app-controller-staff-board-<pid>.scope of its own, so a stop of the unit (the
// package's prerm, `systemctl --user stop 'csb-*'`) kills only the children: the main process lives on with no
// renderer, still holding the single-instance lock (the next start hands its URLs to it and exits) and a stale tray
// icon. So the unit is read here, before any window exists, and when a child process dies the unit is asked once
// whether it is still active; if not, the app quits. No poll: one `systemctl is-active` per child death.
const UNIT = (() => {
  try { const m = fs.readFileSync('/proc/self/cgroup', 'utf8').match(/\/(csb-electron-[^/\s]+\.service)\s*$/m); return m ? m[1] : null; }
  catch (e) { return null; }
})();
function unitGone(why) {
  if (!UNIT || quitting) return false;
  const r = spawnSync('systemctl', ['--user', 'is-active', '--quiet', UNIT], { timeout: 3000 });
  if (r.error || r.status === null || r.status === 0) return false;
  note(new Date().toISOString(), `${why}, and ${UNIT} is no longer active: quitting (#139)`);
  app.quit();
  setTimeout(() => app.exit(0), 3000).unref();        // a quit that hangs on the dead children still ends
  return true;
}
const wins = new Set();                               // the board windows; window.open() helpers are not in it

// ---- electron.json (#78)
function loadCfg() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(path.join(CFG, 'electron.json'), 'utf8')); } catch (e) { /* first start */ }
  size = Array.isArray(c.size) ? c.size : null;
  saved = (c.windows || []).filter(w => w && typeof w.url === 'string');
}
function saveCfg(windows = saved) {
  saved = windows;
  try {
    fs.mkdirSync(CFG, { recursive: true }); const p = path.join(CFG, 'electron.json');
    fs.writeFileSync(p + '.tmp', JSON.stringify({ size, windows })); fs.renameSync(p + '.tmp', p);
  } catch (e) { log('electron.json not saved:', e.message); }
}
// a logout / reboot ends the app (SIGTERM, a lost display) with every window still open; the list is then kept for
// the next start and only a close the user makes rewrites it
function saveWindows(exclude) {
  if (quitting) return;
  saveCfg([...wins].filter(w => w !== exclude && !w.isDestroyed())
    .map(w => ({ url: w.csb.lock ? w.csb.url.split('#')[0] : w.csb.url, lock: w.csb.lock })));
}
// the URL that reopens this window as it is: `#ws=<k>&lock=1` for a locked window (the page takes the lock from that
// hash, #57, and strips it again, so the current URL never carries it)
function urlOf(win) {
  const u = win.csb.url || HOME_URL;
  return win.csb.lock ? u.split('#')[0] + '#ws=' + encodeURIComponent(win.csb.lock) + '&lock=1' : u;
}

// ---- server (#79)
function serverUp() {
  return new Promise(ok => {
    const s = net.connect({ host: '127.0.0.1', port: PORT }), done = v => { s.destroy(); ok(v); };
    s.setTimeout(500, () => done(false)); s.once('connect', () => done(true)); s.once('error', () => done(false));
  });
}
// `board up`, unless the server's unit is already active (coming up, or `board up` running elsewhere: a second one
// would restart it). Detached: it runs for seconds, and it must outlive this app.
function startServer() {
  if (spawnSync('systemctl', ['--user', 'is-active', '--quiet', SERVER_UNIT], { timeout: 5000 }).status === 0) {
    log('server unit active, not starting it'); return;
  }
  const p = spawn(UP[0], UP.slice(1), { cwd: ROOT, detached: true, stdio: 'ignore' });
  p.on('error', e => note('server not started:', e.message)); p.unref();
  note('server not reachable, started:', UP.join(' '));
}
async function restore() {
  if (!(await serverUp())) startServer();
  const ws = saved.length ? saved : [{ url: HOME_URL }];
  log(`restoring ${ws.length} window(s)`);
  for (const w of ws) openWindow(w.url, w.lock);
}
function command(urls) {
  if (urls.length) urls.forEach(u => goTo(u) || openWindow(u));
  else if (wins.size) openWindow(HOME_URL);            // "New Window" on a running app
  else restore();
}
// An outside link to one workspace (#134: a notification click runs `board open electron <app.html#ws=<k>&t=<target>>`)
// goes to a window already open, not a new one: a window locked to that workspace, else one showing it, else the last
// focused unlocked one. Only the hash changes (the page's hashchange route opens the workspace and the session tab, no
// reload), then the window is raised. A URL with &lock=1, or no workspace, keeps opening a new window; a window locked to
// another workspace is never used. Returns false when no window can take it.
let lastFocused = null;
function goTo(url) {
  if (!isBoard(url)) return false;
  const [base, hash = ''] = url.split('#'), m = hash.match(/^ws=([^&]+)/);
  if (!m || hash.includes('&lock=1')) return false;
  const ws = decodeURIComponent(m[1]);
  const live = [...wins].filter(w => !w.isDestroyed() && !w.csb.error && w.csb.url && w.csb.url.split('#')[0] === base);
  const shows = w => { const h = (w.webContents.getURL().split('#')[1] || '').match(/^ws=([^&]+)/); return !!h && decodeURIComponent(h[1]) === ws; };
  const free = live.filter(w => !w.csb.lock);
  const win = live.find(w => w.csb.lock === ws) || free.find(shows) || (free.includes(lastFocused) ? lastFocused : free[free.length - 1]);
  if (!win) return false;
  note('outside link to', '#' + hash, '-> window', urlOf(win));
  win.webContents.executeJavaScript(`location.hash = ${JSON.stringify('#' + hash)}`).catch(e => note('hash not set:', e.message));
  raise(win);
  return true;
}
// Wayland does not let an app take the focus: GNOME only says the window "is ready". The window-calls extension (#57)
// activates it, switching to its desktop; without it, show + focus is all there is. Used by the tray (#127) and goTo.
const WC = ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/Shell/Extensions/Windows', '--method'];
function raise(win) {
  if (win.isMinimized()) win.restore();
  const title = win.getTitle();
  try {
    const r = spawnSync('gdbus', [...WC, 'org.gnome.Shell.Extensions.Windows.List'], { encoding: 'utf8', timeout: 3000 });
    const m = r.status === 0 && r.stdout.match(/^\('(.*)',\)\s*$/s);
    const list = m ? JSON.parse(m[1].replace(/\\(.)/gs, '$1')) : [];
    const w = list.find(x => x.pid === process.pid && x.title === title && x.window_type === 0) || list.find(x => x.wm_class === PRG && x.title === title);
    if (w && spawnSync('gdbus', [...WC, 'org.gnome.Shell.Extensions.Windows.Activate', String(w.id)], { timeout: 3000 }).status === 0) return;
  } catch (e) { log('window-calls:', e.message); }
  win.show(); win.focus();
}

// ---- windows
function openWindow(url, lock) {
  if (!isBoard(url)) { log('not a board URL, to the browser:', url); if (isWeb(url)) shell.openExternal(url); return null; }
  if (lock == null) {                                  // a window opened for one workspace (#57) carries its lock in the hash
    const h = url.split('#')[1] || '';
    if (h.startsWith('ws=') && h.includes('&lock=1')) lock = decodeURIComponent(h.slice(3).split('&')[0]);
  }
  if (lock) url = url.split('#')[0] + '#ws=' + encodeURIComponent(lock) + '&lock=1' + (url.includes('&t=') ? '&t=' + url.split('&t=')[1] : '');
  const [w, h] = size || [1400, 900];
  const win = new BrowserWindow({
    width: w, height: h, title: TITLE, frame: false, backgroundColor: '#121211',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.csb = { url, lock: lock || null, retry: null, backoff: 0, crashed: null, error: false };
  win.setMenuBarVisibility(false);
  wins.add(win);
  const wc = win.webContents;
  wc.setWindowOpenHandler(onOpen);
  wc.on('did-create-window', popup);
  wc.on('will-frame-navigate', onNavigate);
  wc.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument && !d.url.startsWith('data:')) win.csb.error = false; });
  wc.on('did-navigate', (_e, u) => onUri(win, u));
  wc.on('did-navigate-in-page', (_e, u, main) => { if (main) onUri(win, u); });
  wc.on('did-fail-load', (_e, code, desc, u, main) => { if (main) onLoadFailed(win, code, desc, u); });
  wc.on('did-finish-load', () => onLoaded(win));
  wc.on('render-process-gone', (_e, d) => onGone(win, d));
  // #95: a renderer that is alive but stuck (Chromium's hang timeout, ~30 s without input handled) is crashed on purpose,
  // so onGone reloads the window as for any other death, with its 60 s guard against a loop
  wc.on('unresponsive', () => {
    note(new Date().toISOString(), 'renderer unresponsive, crashing it to reload:', urlOf(win));
    if (!win.isDestroyed()) wc.forcefullyCrashRenderer();
  });
  wc.on('responsive', () => note(new Date().toISOString(), 'renderer responsive again:', urlOf(win)));
  // a beforeunload handler that objects (ttyd's leave alert, if it is ever on: `board` runs ttyd with
  // disableLeaveAlert=true) would make Electron drop a close, a reload or a navigation without a word; the board never
  // asks, so the unload goes ahead
  wc.on('will-prevent-unload', e => { note('beforeunload objection overridden', wc.getURL()); e.preventDefault(); });
  wc.on('context-menu', (_e, p) => onContextMenu(win, p));
  if (DEBUG) wc.on('console-message', e => log('console:', e.message));
  for (const ev of ['maximize', 'unmaximize', 'focus', 'blur']) win.on(ev, () => sendState(win));   // focus: the buttons dim when unfocused (#91)
  win.on('focus', () => { lastFocused = win; if (tray) tray.focused(win); });   // the window the tray's Raise brings back (#127)
  win.on('resize', () => { if (!win.isMaximized() && !win.isFullScreen()) { const b = win.getNormalBounds(); size = [b.width, b.height]; } });
  win.on('close', () => { if (quitting) saveCfg(); else saveWindows(win); });   // the user closed it: not reopened next time
  win.on('closed', () => { clearTimeout(win.csb.retry); wins.delete(win); if (tray) tray.refresh(); });
  win.loadURL(url);
  log('window', url, 'lock', lock);
  saveWindows();
  return win;
}

function sendState(win) {
  if (!win.isDestroyed()) win.webContents.send('csb-state', { maximized: win.isMaximized(), focused: win.isFocused(), zoom: win.webContents.getZoomFactor() });
}
function onUri(win, u) {
  if (isBoard(u) && u !== win.csb.url) { win.csb.url = u; saveWindows(); }
}

// window.open / target=_blank: a board URL gets another window, a web URL the default browser. No URL at all (#76):
// xterm.js opens links as `w = window.open(); w.location.href = url`, so the target is only known at the helper's
// first navigation; it gets a hidden window that hands that URL to the browser and is then destroyed.
function onOpen({ url }) {
  if (url && url !== 'about:blank') {
    if (isBoard(url)) openWindow(url); else if (isWeb(url)) shell.openExternal(url); else note('window.open() refused:', url);
    return { action: 'deny' };
  }
  return { action: 'allow', overrideBrowserWindowOptions: { show: false } };
}
function popup(child) {
  const drop = why => { if (!child.isDestroyed()) { log('window.open() helper dropped:', why); child.destroy(); } };
  child.webContents.on('will-navigate', e => {
    e.preventDefault();
    if (isWeb(e.url)) { log('window.open() ->', e.url, '-> browser'); shell.openExternal(e.url); } else note('window.open() refused:', e.url);
    setImmediate(drop, 'navigated');
  });
  setTimeout(drop, 30000, 'no navigation');           // window.open() with no href ever set
}
// the window never leaves the board: the board and its terminals (ttyd iframes) navigate freely; a web URL goes to the
// browser; anything else (a file dropped where the page did not take it, #72) is refused and logged
function onNavigate(e) {
  const u = e.url;
  if (!e.isMainFrame && isPreview(u)) return;
  if (!e.isMainFrame && e.frame && isPreview(e.frame.url)) { e.preventDefault(); note('preview navigation refused:', u); return; }
  if (isBoard(u) || isTtyd(u) || u.startsWith('about:')) return;
  e.preventDefault();
  if (isWeb(u)) { log('link to', u, '-> browser'); shell.openExternal(u); } else note('navigation refused:', u);
}

// the host's own page in the window (#79 / #80): the window's frame and buttons are page DOM, so it carries its own
// Close link; `error` marks it, so a load that ends on it is not taken for the board
function errorPage(win, head, detail, action = '') {
  win.csb.error = true;
  const html = `<!doctype html><html><meta charset=utf-8><title>${TITLE}</title><body style="margin:0;height:100vh;display:grid;place-items:center;`
    + `background:#121211;color:#e8e6e1;font:15px system-ui;-webkit-app-region:drag"><div style="text-align:center;max-width:36em"><p>${head}</p>`
    + `<p style="color:#8e8b85">${detail}</p><p style="-webkit-app-region:no-drag">${action}<span style="cursor:pointer;color:#d97757" onclick="window.boardShell.close()">Close window</span></p></div>`;
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}
// "not reachable": retried by itself, 2, 4, 8 s, then every 10 s, until a load gets through (onLoaded)
function onLoadFailed(win, code, desc, u) {
  if (code === -3 || !isBoard(u) || win.isDestroyed()) return;   // -3: aborted by a newer navigation
  log('load failed', u, code, desc); win.csb.error = true; if (tray) tray.refresh();   // Chromium's own error page finishes loading next: not the board
  win.csb.backoff = Math.min(10, (win.csb.backoff || 1) * 2); const wait = win.csb.backoff;
  clearTimeout(win.csb.retry);
  win.csb.retry = setTimeout(() => { win.csb.retry = null; if (!win.isDestroyed()) { log('retry', urlOf(win)); win.loadURL(urlOf(win)); } }, wait * 1000);
  errorPage(win, `The board is not reachable at <code>${esc(u)}</code>.`,
    `Retrying in ${wait} s. If it does not come back, start it with <code>${BOARD_CMD} up</code>. ${esc(desc)} (${code})`);
}
function onLoaded(win) {
  if (win.isDestroyed()) return;
  const wc = win.webContents;
  wc.setVisualZoomLevelLimits(1, 1);                  // #81: a touchpad pinch never magnifies the board
  sendState(win); if (tray) tray.refresh();
  if (win.csb.error) return;                          // the error page, or Chromium's for a load that failed
  if (win.csb.retry !== null) { clearTimeout(win.csb.retry); win.csb.retry = null; win.csb.backoff = 0; log('board reached, retry ended'); }
}
// #80: the page's renderer died. Shown: an error page naming the reason, and the board loaded again after 2 s; a
// second death within 60 s stays on the page, with a Reload link, so a page that dies on load does not loop.
function onGone(win, d) {
  if (quitting || win.isDestroyed()) return;
  if (d.reason !== 'clean-exit' && unitGone(`renderer ${d.reason}`)) return;   // #139: the unit was stopped
  const now = Date.now(), again = win.csb.crashed !== null && now - win.csb.crashed < 60000; win.csb.crashed = now;
  const u = urlOf(win);
  note('renderer gone:', d.reason, d.exitCode, u, again ? '(second time within 60 s: not reloaded by itself)' : '(reloading in 2 s)');
  clearTimeout(win.csb.retry); win.csb.retry = null;
  if (!again) win.csb.retry = setTimeout(() => { win.csb.retry = null; if (!win.isDestroyed()) win.loadURL(u); }, 2000);
  errorPage(win, `The board page stopped: its renderer ${esc(d.reason)}.`,
    again ? 'It stopped twice within a minute, so it is not reloaded again by itself.' : 'Reloading in 2 s.',
    `<a href="${esc(u)}" style="color:#d97757">Reload</a> &nbsp; `);
}
// the page draws its own menu and prevents the default, so this is reached only where it does not: text fields and
// selections get the edit items, everything gets Inspect Element
function onContextMenu(win, p) {
  const t = [];
  if (p.isEditable) t.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy },
    { role: 'paste', enabled: p.editFlags.canPaste }, { role: 'selectAll' }, { type: 'separator' });
  else if (p.selectionText) t.push({ role: 'copy' }, { type: 'separator' });
  t.push({ label: 'Inspect Element', click: () => win.webContents.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(t).popup({ window: win });
}

// ---- keys (#75): menu accelerators, which Chromium tries only for a key the page did not take (no preventDefault),
// unlike before-input-event. So with the focus in a terminal, Ctrl+R is bash's reverse search and F5 / Ctrl+0/-/=
// reach the TUI, as in a browser tab; on the board page itself the same keys reload / zoom the window.
function reload(win, hard) {
  if (!win) return;
  if (win.csb && win.csb.error) win.loadURL(urlOf(win));
  else if (hard) win.webContents.reloadIgnoringCache(); else win.webContents.reload();
}
function zoom(win, d) {
  if (!win) return; const wc = win.webContents;
  wc.setZoomFactor(d === 0 ? 1 : Math.min(3, Math.max(0.5, Math.round((wc.getZoomFactor() + d) * 10) / 10)));
  sendState(win);   // the page sizes its window buttons by the zoom (#93)
}
function keys() {
  const k = (accelerator, click) => ({ label: accelerator, accelerator, click: (_m, w) => click(w), visible: false });
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Board', submenu: [
    k('CmdOrCtrl+R', w => reload(w)), k('F5', w => reload(w)), k('CmdOrCtrl+Shift+R', w => reload(w, true)),
    k('CmdOrCtrl+Shift+I', w => w && w.webContents.toggleDevTools()),
    k('CmdOrCtrl+=', w => zoom(w, 0.1)), k('CmdOrCtrl+Plus', w => zoom(w, 0.1)), k('CmdOrCtrl+numadd', w => zoom(w, 0.1)),
    k('CmdOrCtrl+-', w => zoom(w, -0.1)), k('CmdOrCtrl+numsub', w => zoom(w, -0.1)),
    k('CmdOrCtrl+0', w => zoom(w, 0)), k('CmdOrCtrl+num0', w => zoom(w, 0)),
  ] }]));
}

// ---- page -> host (preload.js)
function onMessage(e, m) {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || !wins.has(win) || !m || e.senderFrame !== e.sender.mainFrame) return;
  switch (m.op) {
    case 'close': win.close(); break;
    case 'minimize': win.minimize(); break;
    case 'maximize': win.isMaximized() ? win.unmaximize() : win.maximize(); break;
    case 'open': openWindow(String(m.url || '')); break;
    case 'lock': win.csb.lock = m.ws ? String(m.ws) : null; saveWindows(); log('lock', win.csb.lock); break;   // #78
    default: log('unknown message', m);
  }
}

// #157: the token the board server wants on /api/act. The server writes it at each start into the user's runtime
// directory (0600); it is read again on every ask, so a restarted server needs no restarted window. Only the board's
// own page gets it: the top frame of one of our windows, on the board's origin (never a terminal frame or a link).
const TOKEN = path.join(process.env.XDG_RUNTIME_DIR || `/tmp/csb-${os.userInfo().uid}`, PRG, `act-token-${PORT}`);
function actToken(e) {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || !wins.has(win) || e.senderFrame !== e.sender.mainFrame || !isBoard(e.senderFrame.url)) return '';
  try { return fs.readFileSync(TOKEN, 'utf8').trim(); } catch (err) { log('no action token:', err.code || err.message); return ''; }
}

// #159: the folder for a new workspace. The user chooses it in the system's own folder dialog, opened here; the path
// goes from this process straight to the server (/api/pick, with the host's own token, which no page is given) and
// the page gets back a ticket and the path to show. The page has no way to name a folder itself.
const HOST_TOKEN = path.join(path.dirname(TOKEN), `host-token-${PORT}`);
async function pickFolder(e, o) {   // #175: o = {kind: 'session', dir} titles the dialog for a new session and opens it in dir
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || !wins.has(win) || e.senderFrame !== e.sender.mainFrame || !isBoard(e.senderFrame.url)) return { error: 'not a board window' };
  let dir = process.env.CSB_ELECTRON_TEST ? process.env.CSB_TEST_PICK : null;   // tests only: no native dialog under Xvfb
  if (!dir) {
    const ses = !!o && o.kind === 'session', at = ses && typeof o.dir === 'string' && path.isAbsolute(o.dir) ? o.dir : os.homedir();   // #238: a workspace's folder starts at Home (GTK's own default was Downloads)
    const r = await dialog.showOpenDialog(win, { title: ses ? 'Choose a folder for the new session' : 'Choose a folder for the workspace', buttonLabel: 'Choose folder', defaultPath: at, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    dir = r.filePaths[0];
  }
  let tok; try { tok = fs.readFileSync(HOST_TOKEN, 'utf8').trim(); } catch (err) { log('no host token:', err.code || err.message); return { error: 'the board server is older than this window; restart it' }; }
  const body = JSON.stringify({ path: dir });
  return new Promise(done => {
    const q = http.request({ host: '127.0.0.1', port: PORT, path: '/api/pick', method: 'POST', timeout: 10000,
      headers: { Origin: ORIGIN, 'X-CSB-Host-Token': tok, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, r => {
      let t = ''; r.setEncoding('utf8'); r.on('data', d => { t += d; });
      r.on('end', () => { try { const j = JSON.parse(t); done(r.statusCode === 200 ? j : { error: j.error || 'HTTP ' + r.statusCode }); } catch { done({ error: 'HTTP ' + r.statusCode }); } });
    });
    q.on('timeout', () => q.destroy(new Error('timeout'))); q.on('error', err => done({ error: 'the board server did not answer (' + err.message + ')' }));
    q.end(body);
  });
}

// clipboard and notifications, for the board and its terminals; nothing else (camera, microphone, location ...)
const PERMS = new Set(['clipboard-read', 'clipboard-sanitized-write', 'notifications']);
function permissions(ses) {
  ses.setPermissionRequestHandler((wc, perm, cb, d) => {
    const u = d.requestingUrl || '', ok = PERMS.has(perm) && (isBoard(u) || isTtyd(u)) && isBoard(wc.getURL());
    log('permission', perm, u, ok ? 'allowed' : 'denied'); cb(ok);
  });
  ses.setPermissionCheckHandler((_wc, perm, origin) => PERMS.has(perm) && (origin === ORIGIN || origin === TTYD));
}

// #193: GNOME Shell asks systemd for an app-controller-staff-board-<pid>.scope for the second start's PID, which has
// already exited by then (~0.4 s), so the scope fails ('resources') and stays listed among the failed units. The second
// start sends its PID along; a few seconds later the running instance resets that one scope, by its exact name.
const scopeOf = pid => `app-controller\\x2dstaff\\x2dboard-${pid}.scope`;
function forgetScope(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return;
  setTimeout(() => spawn('systemctl', ['--user', 'reset-failed', scopeOf(pid)], { stdio: 'ignore' }).on('error', () => {}), 5000).unref();
}
if (!app.requestSingleInstanceLock({ urls: argUrls(process.argv), pid: process.pid })) {
  app.quit();                                         // the running instance got the URLs (second-instance)
} else {
  loadCfg();
  app.on('second-instance', (_e, argv, _cwd, data) => { const u = (data && data.urls) || argUrls(argv); log('second start:', u); command(u); forgetScope(data && data.pid); });
  app.on('before-quit', () => { quitting = true; });
  app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') unitGone(`${d.type} process ${d.reason}`); });   // #139, also with no window open   // SIGTERM, logout, the last window closed: keep the list as is
  app.on('window-all-closed', () => { if (!tray) app.quit(); });   // the server, ttyd and tmux go on running; with the tray the app stays (#127)
  ipcMain.on('csb', onMessage);
  ipcMain.handle('csb-token', actToken);
  ipcMain.handle('csb-pick', pickFolder);
  app.whenReady().then(() => {
    permissions(session.defaultSession); keys();
    if (TRAY) try {
      tray = require('./tray')({ ORIGIN, HOME_URL, ROOT, RESTART, TITLE, wins, openWindow, raise, quit: () => app.quit(), note, log });
    } catch (e) { note('no top-bar icon:', e.message); tray = null; }
    command(argUrls(process.argv));
    if (process.env.CSB_ELECTRON_TEST) require(path.resolve(process.env.CSB_ELECTRON_TEST))({ app, wins, openWindow, command, ORIGIN, CFG, note });
  });
}

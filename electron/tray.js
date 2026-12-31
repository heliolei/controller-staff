// Controller-Staff Board, Electron host: the top-bar (tray) icon (#127).
//
// GNOME shows it through the AppIndicator extension (ubuntu-appindicators); nothing else is needed on this side.
// Electron registers the icon with org.kde.StatusNotifierWatcher once, when the Tray is made, and never again: an app
// started while no watcher is on the bus (screen locked, the extension not loaded yet at login) has no icon for good
// (#137). So `gdbus monitor` is asked once who owns the watcher; if nobody does, it waits (no poll, no CPU) and the
// Tray is made again the moment the watcher appears, then gdbus exits. A later lock / unlock is not a problem: the
// extension keeps its items across it.
// Three icons: quiet (server up, no line busy) · busy (a line is busy or waits on a dialog) · down (csb-server not
// answering, or the main tmux server gone). The menu: open / raise the board, the open windows, a new window, restart
// csb-server, quit. It has no row per workspace (#173): those made it grow with every workspace; a workspace is opened
// from the home page of a new window.
//
// No poll loop (user rule: a fix adds no system load). The state is recomputed when board.json changes (the collector
// rewrites it every 30 s, tmp + rename, so the repo directory is watched, not the file), when a board window loads or
// fails to load, and once after a restart. Each recompute reads board.json and asks /api/health once.
'use strict';
const { Tray, Menu, nativeImage } = require('electron');
const fs = require('fs'), http = require('http'), path = require('path');
const { spawn } = require('child_process');
const { safe, downWhy } = require('./tray-labels');


module.exports = function tray(h) {
  // h: { ORIGIN, HOME_URL, ROOT, RESTART, TITLE, wins, openWindow, quit, note, log }
  const icons = {};
  for (const s of ['quiet', 'busy', 'down']) icons[s] = nativeImage.createFromPath(path.join(h.ROOT, 'assets', 'tray', s + '.png'));
  let t = new Tray(icons.down);
  t.setToolTip(h.TITLE);
  let last = null, timer = null, running = false, again = false, lastWin = null;

  // ---- state
  function board() {
    try { return JSON.parse(fs.readFileSync(path.join(h.ROOT, 'board.json'), 'utf8')); } catch (e) { h.log('tray: board.json', e.message); return null; }
  }
  function health() {
    return new Promise(ok => {
      const r = http.get(h.ORIGIN + '/api/health', { timeout: 4000 }, res => {
        let b = ''; res.setEncoding('utf8'); res.on('data', c => { b += c; });
        res.on('end', () => { try { ok(res.statusCode === 200 ? JSON.parse(b) : null); } catch (e) { ok(null); } });
        res.on('error', () => ok(null));
      });
      r.on('timeout', () => r.destroy()); r.on('error', () => ok(null));
    });
  }
  async function compute() {
    if (running) { again = true; return; }
    running = true;
    try {
      const [b, hl] = [board(), await health()];
      const lines = [];
      for (const [ws, w] of Object.entries((b && b.workspaces) || {})) for (const l of (w && w.lines) || []) lines.push({ ws, ...l });
      const n = st => lines.filter(l => l.status === st).length;
      const busy = n('busy'), waiting = n('waiting');
      const why = downWhy(hl);
      const state = why ? 'down' : busy + waiting ? 'busy' : 'quiet';
      const tip = why ? `${h.TITLE}: ${why}` : `${h.TITLE}: ${lines.length} lines · ${busy} busy · ${waiting} waiting`;
      const key = JSON.stringify([state, tip, [...h.wins].map(w => w.isDestroyed() ? '' : w.getTitle())]);
      if (key !== last) {
        last = key;
        t.setImage(icons[state]); t.setToolTip(tip);
        t.setContextMenu(menu(tip));
        h.log('tray:', state, tip);
      }
    } finally {
      running = false;
      if (again) { again = false; compute(); }
    }
  }
  // board.json comes every 30 s, and a burst of events with each rename: one recompute 300 ms after the last
  function soon(ms = 300) { clearTimeout(timer); timer = setTimeout(compute, ms); }

  // ---- actions
  function current() {
    const live = [...h.wins].filter(w => !w.isDestroyed());
    return (lastWin && live.includes(lastWin)) ? lastWin : live[live.length - 1] || null;
  }
  // raising (window-calls, else show + focus) lives in main.js, shared with an external `board open electron <URL>` (#134)
  function raise(win) {
    if (!win) { h.openWindow(h.HOME_URL); return; }   // not restore(): that may run `board up`, which cuts every terminal
    h.raise(win);
  }
  // `board server`, not `systemctl --user restart`: the unit is transient, so a server that was stopped or died has no
  // unit left to restart; and not `board up`, which also restarts ttyd and cuts every terminal
  function restartServer() {
    h.note('tray: restarting csb-server:', h.RESTART.join(' '));
    const p = spawn(h.RESTART[0], h.RESTART.slice(1), { cwd: h.ROOT, stdio: 'ignore' });
    p.on('error', e => h.note('tray: restart failed:', e.message));
    p.on('exit', code => { if (code) h.note('tray: restart exited', code); soon(1500); });
  }

  // ---- menu
  function menu(tip) {
    const live = [...h.wins].filter(w => !w.isDestroyed());
    const items = [
      { label: tip, enabled: false },
      { type: 'separator' },
      { label: live.length ? 'Raise board' : 'Open board', click: () => raise(current()) },
    ];
    if (live.length > 1) items.push({ label: 'Windows', submenu: live.map(w => ({ label: safe(w.getTitle() || h.TITLE), click: () => raise(w) })) });
    if (live.length) items.push({ label: 'New window', click: () => h.openWindow(h.HOME_URL) });
    items.push({ type: 'separator' },
      { label: 'Restart csb-server', click: restartServer },
      { label: 'Quit', click: () => h.quit() });
    return Menu.buildFromTemplate(items);
  }

  // ---- the watcher not there yet (#137)
  let mon = null;
  function waitWatcher() {
    if (process.platform !== 'linux') return;
    try { mon = spawn('gdbus', ['monitor', '--session', '--dest', 'org.kde.StatusNotifierWatcher'], { stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch (e) { h.note('tray: gdbus:', e.message); return; }
    let buf = '', absent = false;
    const stop = () => { if (mon) { mon.kill(); mon = null; } };
    mon.on('error', e => { h.note('tray: cannot watch the StatusNotifierWatcher (gdbus):', e.message); mon = null; });
    mon.stdout.on('data', d => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        const l = buf.slice(0, i);
        if (/^The name \S+ does not have an owner/.test(l)) { absent = true; h.note('tray: no StatusNotifierWatcher on the bus yet; the icon comes when it does'); }
        else if (/^The name \S+ is owned by/.test(l)) {
          stop();
          if (absent) {
            t.destroy(); t = new Tray(icons.down); t.setToolTip(h.TITLE); last = null; compute();
            h.note('tray: StatusNotifierWatcher appeared, icon registered');
          }
          return;
        }
      }
    });
  }
  waitWatcher();

  // ---- triggers
  let watcher = null;
  try { watcher = fs.watch(h.ROOT, { persistent: false }, (_ev, f) => { if (f === 'board.json') soon(); }); }
  catch (e) { h.note('tray: cannot watch board.json:', e.message); }
  compute();
  return {
    refresh: () => soon(),                                  // a window loaded / failed / opened / closed
    focused: win => { lastWin = win; },
    destroy: () => { if (watcher) watcher.close(); if (mon) mon.kill(); clearTimeout(timer); t.destroy(); },
  };
};

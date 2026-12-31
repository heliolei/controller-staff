// CSB_ELECTRON_TEST module for the #67–#87 matrix (notes/electron-matrix.md): each check replays an issue's repro
// against the stand-in board (test/www/app.html on CSB_PORT) and a real ttyd running a bare bash on CSB_PORT+1, and
// appends one JSON line to $OUT/matrix.jsonl. Started by test/matrix.sh; never against the user's board or tmux.
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { clipboard, ClipboardItem, shell, BrowserWindow } = require('electron');

module.exports = ({ app, wins, openWindow, ORIGIN, note }) => {
  const png = () => new Blob([fs.readFileSync(path.join(__dirname, 'red.png'))], { type: 'image/png' });
  const OUT = process.env.OUT, PNG = path.join(__dirname, 'red.png'), TTYD = ORIGIN.replace(/\d+$/, p => +p + 1);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await wait(150); } };
  const rec = (issue, verdict, evidence) => { note(`#${issue} ${verdict}`, JSON.stringify(evidence)); fs.appendFileSync(path.join(OUT, 'matrix.jsonl'), JSON.stringify({ issue, verdict, evidence }) + '\n'); };
  const external = []; shell.openExternal = async u => { external.push(u); };   // the default browser, recorded instead
  const ttyd = wc => wc.mainFrame.frames.find(f => f.url.startsWith(TTYD));
  const inT = (wc, js, gesture = false) => ttyd(wc).executeJavaScript(js, gesture);
  const top = (wc, js, gesture = false) => wc.executeJavaScript(js, gesture);
  const lines = wc => inT(wc, `(() => { const b = term.buffer.active, o = []; for (let i = 0; i < b.length; i++) o.push(b.getLine(i).translateToString(true)); return o.join('\\n'); })()`);
  const ready = wc => until(async () => ttyd(wc) && (await inT(wc, 'typeof term === "object" && term.buffer.active.getLine(0).translateToString(true).length > 0')), 15000);
  const ev = (wc, e) => wc.sendInputEvent(e);
  async function key(wc, k, mods = []) {
    const ch = { Enter: '\r', Tab: '\t' }[k] || (k.length === 1 ? k : null);
    ev(wc, { type: 'keyDown', keyCode: k, modifiers: mods });
    if (ch && !mods.includes('control')) ev(wc, { type: 'char', keyCode: ch, modifiers: mods });
    ev(wc, { type: 'keyUp', keyCode: k, modifiers: mods }); await wait(80);
  }
  const type = async (wc, s) => { for (const c of s) await key(wc, c === '\n' ? 'Enter' : c); };
  async function click(wc, x, y) {
    ev(wc, { type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); ev(wc, { type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await wait(150);
  }
  const alive = async win => !win.isDestroyed() && !win.webContents.isCrashed() && (await top(win.webContents, '1+1').catch(() => 0)) === 2;
  const shot = async (win, name) => fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG());
  // a window of its own, focused: menu accelerators act on the focused window, and Xvfb has no window manager to focus a new one
  const opened = async (url) => { const w = openWindow(url); await until(async () => !w.webContents.isLoading()); w.focus(); await wait(200); return w; };
  const frameBox = { x: 600, y: 300 };                  // a point inside the terminal frame of test/www/app.html
  const chatBox = { x: 100, y: 100 };

  const checks = {
    // a terminal on a fresh load takes keys with no click first; ttyd focuses it on connect (#86)
    async 86(win) {
      const wc = win.webContents; await ready(wc); await wait(800);
      const act = await inT(wc, 'document.activeElement && document.activeElement.className');
      await type(wc, 'echo F86-$((40+46))\n'); await wait(800);
      const ok = /^f86-86$/im.test(await lines(wc));
      rec(86, ok ? 'pass' : 'fail', { activeElementInFrame: act, typedWithoutClickReachedBash: ok, ...(ok ? {} : { buffer: (await lines(wc)).trim().split('\n').slice(-4) }) });
    },
    // Ctrl+R / F5 in a terminal reach bash; on the page they reload; zoom keys on the page (#75). A window of its own.
    async 75() {
      const w = await opened(ORIGIN + '/app.html'), wc = w.webContents; await ready(wc); await wait(800);
      const loads = []; wc.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) loads.push(d.url); });
      const reloaded = async (k, mods) => { const n = loads.length; await key(wc, k, mods); const r = await until(async () => loads.length > n, 3000); if (r) { await ready(wc); await wait(500); } return !!r; };
      await click(wc, frameBox.x, frameBox.y);
      const rT = await reloaded('r', ['control']); const search = (await lines(wc)).includes('reverse-i-search'); await key(wc, 'g', ['control']);
      const f5T = await reloaded('F5');
      await click(wc, chatBox.x, chatBox.y); const rP = await reloaded('r', ['control']);
      await click(wc, chatBox.x, chatBox.y); const f5P = await reloaded('F5');
      await click(wc, chatBox.x, chatBox.y);
      await key(wc, '=', ['control']); await wait(300); const z1 = wc.getZoomFactor();
      await key(wc, '0', ['control']); await wait(300); const z0 = wc.getZoomFactor();
      w.close();
      const ok = !rT && search && !f5T && rP && f5P && Math.abs(z1 - 1.1) < 1e-6 && z0 === 1;
      rec(75, ok ? 'pass' : 'fail', { focused: BrowserWindow.getFocusedWindow() === w, terminal_ctrlR_reloads: rT, terminal_ctrlR_reverseSearch: search, terminal_F5_reloads: f5T, page_ctrlR_reloads: rP, page_F5_reloads: f5P, page_ctrlEq_zoom: z1, page_ctrl0_zoom: z0 });
    },
    // empty clipboard: Ctrl+V in Chat, Ctrl+Shift+V in a terminal, readText from the page: nothing dies (#74)
    async 74(win) {
      const wc = win.webContents; clipboard.clear();
      await click(wc, chatBox.x, chatBox.y); await key(wc, 'v', ['control']);
      const rt = await top(wc, 'navigator.clipboard.readText().then(t => "ok:" + JSON.stringify(t), e => "err:" + e.name)', true);
      await click(wc, frameBox.x, frameBox.y); await key(wc, 'v', ['control', 'shift']); await wait(500);
      const ok = await alive(win);
      rec(74, ok ? 'pass' : 'fail', { appAndPageAlive: ok, readTextOnEmpty: rt });
    },
    // an image on the clipboard pasted into Chat and into a terminal arrives as a File (#77)
    async 77(win) {
      const wc = win.webContents; await clipboard.write([new ClipboardItem({ 'image/png': png() })]);
      await top(wc, 'R.length = 0; document.getElementById("chat").value = ""');
      await click(wc, chatBox.x, chatBox.y); await key(wc, 'v', ['control']); await wait(400);
      const chat = await top(wc, 'R.filter(r => r.ev === "paste")');
      await inT(wc, 'window.P = []; document.addEventListener("paste", e => P.push({ files: [...e.clipboardData.files].map(f => f.type + ":" + f.size), types: [...e.clipboardData.types] }), true)');
      await click(wc, frameBox.x, frameBox.y); await key(wc, 'v', ['control', 'shift']); await wait(400);
      const termCtrlShiftV = await inT(wc, 'P.splice(0)'); await key(wc, 'v', ['control']); await wait(400);
      const termCtrlV = await inT(wc, 'P.splice(0)');
      // the board's own path for a terminal paste the frame got nothing for (app.html shellClip / the menu's Paste): the
      // async clipboard from the page
      const pageRead = await top(wc, 'navigator.clipboard.read().then(a => a.map(i => i.types.join(",")), e => "err:" + e.name)', true);
      const img = l => l.some(p => p.files.some(f => f.startsWith('image/png')));
      const ok = chat.length && img(chat) && (img(termCtrlShiftV) || img(termCtrlV) || String(pageRead).includes('image/png'));
      rec(77, ok ? 'pass' : 'fail', { chatPaste: chat, terminalCtrlShiftV: termCtrlShiftV, terminalCtrlV: termCtrlV, pageClipboardRead: pageRead });
    },
    // copied table cells (text + html + image on one clipboard) paste their text into a terminal and Chat (#83)
    async 83(win) {
      const wc = win.webContents, text = 'A1\tB1\nA2\tB2';
      await clipboard.write([new ClipboardItem({ 'text/plain': text, 'text/html': '<table><tr><td>A1</td><td>B1</td></tr><tr><td>A2</td><td>B2</td></tr></table>', 'image/png': png() })]);
      await inT(wc, 'window.P = []; document.addEventListener("paste", e => P.push({ text: e.clipboardData.getData("text/plain"), types: [...e.clipboardData.types] }), true)');
      await click(wc, frameBox.x, frameBox.y); await key(wc, 'v', ['control', 'shift']); await wait(400);
      const term = await inT(wc, 'P'); await key(wc, 'c', ['control']);
      await top(wc, 'R.length = 0'); await click(wc, chatBox.x, chatBox.y); await key(wc, 'v', ['control']); await wait(300);
      const chat = await top(wc, 'R.filter(r => r.ev === "paste")');
      const ok = term.length && term[term.length - 1].text === text && chat.length && chat[0].text === text;
      rec(83, ok ? 'pass' : 'fail', { terminalPaste: term, chatPaste: chat });
    },
    // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y in Chat (#84)
    async 84(win) {
      const wc = win.webContents, v = () => top(wc, 'document.getElementById("chat").value');
      await top(wc, 'document.getElementById("chat").value = ""'); await click(wc, chatBox.x, chatBox.y);
      await type(wc, 'a long draft'); await key(wc, 'a', ['control']); await key(wc, 'Backspace');
      const cleared = await v(); await key(wc, 'z', ['control']); const undone = await v();
      await key(wc, 'z', ['control', 'shift']); const redone = await v(); await key(wc, 'z', ['control']); await key(wc, 'y', ['control']); const redoneY = await v();
      const ok = cleared === '' && undone === 'a long draft' && redone === '' && redoneY === '';
      rec(84, ok ? 'pass' : 'fail', { afterCtrlA_Backspace: cleared, afterCtrlZ: undone, afterCtrlShiftZ: redone, afterCtrlY: redoneY });
    },
    // links: xterm's window.open() + location.href, target=_blank, a same-window web link, a board link (#76)
    async 76() {
      const win = await opened(ORIGIN + '/app.html'), wc = win.webContents; await ready(wc); external.length = 0; const n0 = BrowserWindow.getAllWindows().length;
      const navs = []; const onNav = e => navs.push(e.url + (e.isMainFrame ? ' main' : ' sub')); wc.on('will-frame-navigate', onNav);
      await inT(wc, 'const w = window.open(); w.opener = null; w.location.href = "https://example.com/xterm-link"', true);
      await until(async () => external.length >= 1, 4000);
      await top(wc, 'document.getElementById("self").click()', true); await wait(800);
      await top(wc, 'document.getElementById("ext").click()', true); await wait(500);
      const stayed = wc.getURL().startsWith(ORIGIN);
      const before = wins.size; await top(wc, 'document.getElementById("board").click()', true);
      const boardWin = await until(async () => wins.size > before && [...wins].pop(), 4000); await wait(1500);
      const leftover = BrowserWindow.getAllWindows().filter(w => !wins.has(w)).length;
      if (boardWin) boardWin.close(); win.close();
      const ok = external.includes('https://example.com/xterm-link') && external.includes('https://example.com/link-blank') && external.includes('https://example.com/link-self') && stayed && !!boardWin && leftover === 0;
      wc.off('will-frame-navigate', onNav);
      rec(76, ok ? 'pass' : 'fail', { willFrameNavigate: navs, toBrowser: [...external], windowStayedOnBoard: stayed, boardLinkNewWindow: boardWin && boardWin.isDestroyed() ? 'opened (closed again)' : !!boardWin, hiddenHelpersLeft: leftover, windowsBefore: n0 });
    },
    // a file dropped on a terminal reaches the frame as a File and the window stays responsive; a drop where the page
    // takes nothing does not navigate the window away (#72)
    async 72(win) {
      const wc = win.webContents, d = wc.debugger; d.attach('1.3');
      await inT(wc, 'window.D = []; document.addEventListener("dragover", e => e.preventDefault(), true); document.addEventListener("drop", e => D.push([...e.dataTransfer.files].map(f => f.name + ":" + f.size)), true)');
      const drag = async (x, y) => {
        const data = { items: [], files: [PNG], dragOperationsMask: 1 };
        for (const type of ['dragEnter', 'dragOver', 'drop']) await d.sendCommand('Input.dispatchDragEvent', { type, x, y, data });
        await wait(600);
      };
      await drag(frameBox.x, frameBox.y); const got = await inT(wc, 'D');
      const resp = await alive(win);
      await drag(150, 600); await wait(800); const stayed = wc.getURL().startsWith(ORIGIN) && (await alive(win));
      d.detach();
      const ok = got.length && got[0].some(f => f.startsWith('red.png')) && resp && stayed;
      rec(72, ok ? 'pass' : 'fail', { frameDropFiles: got, responsiveAfterDrop: resp, unhandledDropStayedOnBoard: stayed });
    },
    // a touchpad pinch does not magnify the window (#81)
    async 81(win) {
      const wc = win.webContents, d = wc.debugger; d.attach('1.3');
      await d.sendCommand('Input.synthesizePinchGesture', { x: 400, y: 300, scaleFactor: 2, gestureSourceType: 'mouse' }).catch(e => note('pinch', e.message));
      await wait(500); const scale = await top(wc, 'visualViewport.scale'); d.detach();
      rec(81, scale === 1 ? 'pass' : 'fail', { visualViewportScaleAfterPinchX2: scale, zoomFactor: wc.getZoomFactor() });
    },
    // terminal text size A-/A+ (CSS zoom on the frame, app.html applyZoom): xterm refits rows/cols, nothing is cut off (#82)
    async 82() {
      const res = {};
      for (const z of ['1', '1.25', '0.8']) {
        const w = await opened(ORIGIN + '/app.html#z=' + z); await ready(w.webContents); await wait(1200);
        res[z] = await inT(w.webContents, `(() => { const s = document.querySelector('.xterm-screen').getBoundingClientRect();
          return { cols: term.cols, rows: term.rows, iw: innerWidth, ih: innerHeight, screenW: Math.round(s.width), screenH: Math.round(s.height) }; })()`);
        if (z === '1.25') await shot(w, 'f82-z125');
        if (z === '1') {                                // live change, as A+ does on an open tab
          await top(w.webContents, 'document.getElementById("f").style.zoom = "1.25"'); await wait(1500);
          res.live125 = await inT(w.webContents, '({ cols: term.cols, rows: term.rows, iw: innerWidth, ih: innerHeight })');
        }
        w.close(); await wait(300);
      }
      const fits = r => r.screenW <= r.iw + 1 && r.screenH <= r.ih + 1 && r.screenW > r.iw * 0.85 && r.screenH > r.ih * 0.8;
      const ok = fits(res['1']) && fits(res['1.25']) && fits(res['0.8']) && res['1.25'].cols < res['1'].cols && res['0.8'].cols > res['1'].cols && res.live125.cols < res['1'].cols;
      rec(82, ok ? 'pass' : 'fail', res);
    },
    // the renderer crashes: error page, then the board again after 2 s; a second crash within 60 s stays (#80)
    async 80() {
      const w = await opened(ORIGIN + '/app.html#noframe'), wc = w.webContents;
      wc.forcefullyCrashRenderer(); const err = await until(async () => wc.getURL().startsWith('data:'), 3000);
      await shot(w, 'f80-error');
      const back = await until(async () => wc.getURL().startsWith(ORIGIN) && !wc.isLoading(), 6000);
      await wait(500); wc.forcefullyCrashRenderer(); await wait(3500); const stays = wc.getURL().startsWith('data:');
      const ok = err && back && stays; w.close();
      rec(80, ok ? 'pass' : 'fail', { errorPageShown: !!err, boardBackAfter2s: !!back, secondCrashWithin60sStaysOnErrorPage: stays });
    },
    // closing windows frees their renderer processes (#85)
    async 85() {
      const ws = []; for (let i = 0; i < 3; i++) ws.push(await opened(ORIGIN + '/app.html#noframe'));
      const pids = ws.map(w => w.webContents.getOSProcessId());
      ws[0].close(); ws[1].close(); await wait(3000);
      const live = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };
      const after = pids.map(live); ws[2].close();
      const ok = new Set(pids).size === 3 && !after[0] && !after[1] && after[2];
      rec(85, ok ? 'pass' : 'fail', { rendererPids: pids, aliveAfterClosingFirstTwo: after });
    },
    // a second start with no URL (the dock's New Window) opens another window in the running instance and exits (#70)
    async 70() {
      await wait(1500); const before = wins.size;      // after the windows the checks before closed are gone
      const code = await new Promise(r => spawn(process.execPath, [app.getAppPath()], { env: { ...process.env, CSB_ELECTRON_TEST: '' }, stdio: ['ignore', fs.openSync(path.join(OUT, 'second.log'), 'w'), 'inherit'] }).on('exit', r));
      const w = await until(async () => wins.size > before && [...wins].pop(), 4000);
      const ok = code === 0 && !!w && w.webContents.getURL().startsWith(ORIGIN + '/app.html');
      rec(70, ok ? 'pass' : 'fail', { secondStartExit: code, newWindow: w ? w.webContents.getURL() : null });
      if (w) w.close();
    },
    // HOST.md §2 (no issue): a page whose beforeunload objects still reloads and closes, never a silent no-op
    async unload() {
      const w = await opened(ORIGIN + '/app.html#noframe'), wc = w.webContents;
      const arm = () => top(wc, 'addEventListener("beforeunload", e => { e.preventDefault(); e.returnValue = ""; }); 1', true);
      await arm(); await click(wc, chatBox.x, chatBox.y); const id = await top(wc, 'LOADID');
      await key(wc, 'r', ['control']); const re = await until(async () => (await top(wc, 'LOADID')) !== id, 4000);
      await arm(); await click(wc, chatBox.x, chatBox.y); w.close(); const closed = await until(async () => w.isDestroyed(), 4000);
      rec('unload', re && closed ? 'pass' : 'fail', { reloadDespiteBeforeunload: !!re, closeDespiteBeforeunload: !!closed });
    },
  };

  (async () => {
    while (!wins.size) await wait(100);
    const win = [...wins][0]; await until(async () => !win.webContents.isLoading());
    for (const k of (process.env.CHECKS || '86 75 74 77 83 84 76 72 81 82 80 85 70 unload').split(' ')) {
      try { await checks[k](win); } catch (e) { rec(isNaN(k) ? k : +k, 'error', { error: String(e.stack || e) }); }
    }
    await shot(win, 'matrix-last');
    // #78, first half: two windows, one locked, then a SIGTERM; test/restore.js checks what the next start reopens
    if (process.env.LOCK_THEN_TERM) {
      const w2 = await opened(ORIGIN + '/app.html#noframe');
      await top(w2.webContents, 'boardShell.lock("wsA")'); await wait(500);
      note('sigterm with', wins.size, 'windows'); process.kill(process.pid, 'SIGTERM');
    } else app.quit();
  })().catch(e => { note('matrix failed', e.stack); app.exit(1); });
};

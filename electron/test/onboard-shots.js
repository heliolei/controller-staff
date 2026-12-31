// CSB_ELECTRON_TEST module for #159: the first-workspace panel (home-always: on the home page, with the Setup status bar), the folder refusals, the preview, a double click on Create, the
// trust question, the controller's first question, in a window nobody sees (run.sh: its own Xvfb display and XDG
// dirs). The server is a sandbox one (CSB_PORT) with CS_SKILL_ROOT on a copy of the skill and its own tmux socket.
// The native folder dialog is replaced by CSB_TEST_PICK (main.js honours it only under CSB_ELECTRON_TEST).
//   MODE=checks                      only the home page's Setup status bar (a server whose PATH has no claude and no tmux)
//   MODE=full PICKS='{"refused": {"name": "/dir", …}, "good": "/dir"}'
//   OUT=<dir> CSB_PORT=7695 TIMEOUT=420 electron/test/run.sh electron/test/onboard-shots.js <dir>
'use strict';
const fs = require('fs'), path = require('path');
module.exports = ({ app, wins, note }) => {
  const out = process.env.OUT || '.', P = JSON.parse(process.env.PICKS || '{}'), mode = process.env.MODE || 'full';
  const wait = ms => new Promise(r => setTimeout(r, ms));
  (async () => {
    while (!wins.size) await wait(100);
    const win = [...wins][0], res = { mode, refused: {} };
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) note('page', String(msg).slice(0, 300)); });
    const js = c => win.webContents.executeJavaScript(c, true);
    const until = async (c, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await js(c)) return true; await wait(250); } return false; };
    const shot = async f => { await wait(500); fs.writeFileSync(path.join(out, f), (await win.webContents.capturePage()).toPNG()); note('shot', f); };
    const text = sel => js(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
    const click = sel => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true })()`);
    const step = () => js(`document.querySelector('#newws')?.dataset.step || ''`);
    const stepIn = (list, ms) => until(`${JSON.stringify(list)}.includes(document.querySelector('#newws')?.dataset.step)`, ms);
    const cancel = () => js(`[...document.querySelectorAll('#newws button')].find(b => /^(Cancel|Not now|Close)$/.test(b.textContent))?.click(); 1`);
    const done = () => { fs.writeFileSync(path.join(out, `onboard-${mode}.json`), JSON.stringify(res, null, 1)); app.quit(); };

    res.start = await until(mode === 'checks' ? `!!document.querySelector('#setup-status li[data-ok]')` : `!!document.querySelector('#start')`, 30000);
    res.start_text = await text('#home'); res.button_off = await js(`!!document.querySelector('#start-go')?.disabled`);
    res.has_pick = await js(`!!(window.boardShell && window.boardShell.pick)`);
    await shot(mode === 'checks' ? 'checks-fail.png' : '1-start.png');
    if (mode === 'checks') return done();

    for (const [name, dir] of Object.entries(P.refused || {})) {          // folders that must not become a workspace
      process.env.CSB_TEST_PICK = dir; await click('#start-go');
      res.refused[name] = { reached: await stepIn(['refused'], 20000), text: await text('#newws') };
      if (name === Object.keys(P.refused)[0]) await shot('2-refused.png');
      await cancel(); await until(`!document.querySelector('#newws')`);
    }
    process.env.CSB_TEST_PICK = P.good; await click('#start-go');
    res.preview = await stepIn(['preview'], 20000); res.preview_text = await text('#newws'); await shot('3-preview.png');
    await js(`(() => { const b = document.querySelector('#newws-go'); b.click(); b.click(); return 1 })()`);   // the double click
    await stepIn(['trust', 'started', 'waiting', 'nostart', 'failed', 'created'], 90000);
    res.after_create = await step(); res.after_create_text = await text('#newws');
    if (res.after_create === 'trust') { await shot('4-trust.png'); await click('#newws-go'); await wait(500); await stepIn(['started', 'waiting', 'nostart'], 90000); }
    for (let i = 0; i < 4 && await step() === 'waiting'; i++) { await click('#newws-go'); await wait(500); await stepIn(['started', 'waiting', 'nostart'], 90000); }
    res.end = await step(); res.end_text = await text('#newws'); await shot('5-started.png');
    res.opened = await until(`location.hash.startsWith('#ws=')`, 90000); res.hash = await js('location.hash');
    await wait(3000); await shot('6-workspace.png');
    // the controller's first words, from its transcript as the page reads it
    const line = () => js(`fetch('/board.json?' + Date.now()).then(r => r.json()).then(b => { const w = Object.values(b.workspaces)[0], l = w && w.lines[0]; return l ? { sid: l.sid, pid: l.pid, target: l.target } : null })`);
    let l = null, said = '';
    for (let t = 0; t < 240 && !said; t += 5) {
      l = await line();
      if (l && l.sid) said = await js(`fetch('/api/chat?sid=${l.sid}&pid=${l.pid}').then(r => r.json()).then(j => (j.messages || []).filter(m => m.role === 'assistant').map(m => m.text).pop() || '')`);
      if (!said) await wait(5000);
    }
    res.controller_said = said; res.line = l;
    if (l && l.target) {
      await js(`location.hash = ${JSON.stringify(res.hash)} + '&t=' + ${JSON.stringify(encodeURIComponent(l.target))}; 1`); await wait(2500);
      await js(`[...document.querySelectorAll('button, span, div')].find(x => x.children.length === 0 && /^Chat( ›)?$/.test(x.textContent.trim()))?.click(); 1`); await wait(3000);
      await shot('7-controller-asks.png');
    }
    await js(`location.hash = ''; 1`); await until(`!!document.querySelector('#new-ws')`, 10000);
    res.new_ws_button = await js(`!!document.querySelector('#new-ws')`); res.start_page_gone = await js(`!document.querySelector('#start')`);
    await shot('8-home.png');
    done();
  })().catch(e => { note('onboard-shots failed', e.stack); app.exit(1); });
};

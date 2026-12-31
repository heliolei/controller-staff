// CSB_ELECTRON_TEST module for #157: a line's "Check" through the real menu and dialog, and the Overview's "Rule
// violations" block, in a window nobody sees (run.sh: its own Xvfb display and XDG dirs). The server it talks to is
// a sandbox one (CSB_PORT) with a made-up board.json; SHOTS = JSON list of
//   {ws, name, file}            the workspace's Overview, scrolled to the block
//   {ws, name, file, check}     right-click the session `check` in the Overview table, choose Check, wait for the dialog
//   OUT=<dir> CSB_PORT=7693 SHOTS='[…]' electron/test/run.sh electron/test/check-shots.js <dir>
'use strict';
const fs = require('fs'), path = require('path');
module.exports = ({ app, wins, ORIGIN, note }) => {
  const out = process.env.OUT || '.', shots = JSON.parse(process.env.SHOTS || '[]');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  (async () => {
    while (!wins.size) await wait(100);
    const win0 = [...wins][0];
    win0.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) note('page', String(msg).slice(0, 300)); });
    const win = win0, js = c => win.webContents.executeJavaScript(c, true), res = [];
    const until = async (c, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await js(c)) return true; await wait(200); } return false; };
    for (const s of shots) {
      await js(`document.querySelector('#ask button:last-child')?.click(); location.hash = ${JSON.stringify('#ws=' + encodeURIComponent(s.ws))}; 1`);
      const r = { file: s.file, ws: s.ws, block: await until(`!!document.querySelector('#viol')`) };
      r.token = await js(`window.boardShell && window.boardShell.token ? window.boardShell.token().then(t => t.length) : -1`);
      if (s.check) {
        r.menu = await js(`(() => { const row = [...document.querySelectorAll('#dash tr[data-t]')].find(x => x.dataset.t.startsWith(${JSON.stringify(s.check + ':')}));
          if (!row) return 'no row'; const b = row.getBoundingClientRect();
          row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 8 }));
          return new Promise(ok => setTimeout(() => { const it = [...document.querySelectorAll('#cmenu > div')].find(x => x.textContent.startsWith('Check'));
            if (!it) return ok('no item'); it.click(); ok('clicked'); }, 200)); })()`);
        r.dialog = await until(`!!document.querySelector('#ask pre, #ask p')`, 20000);
        r.text = await js(`document.querySelector('#ask')?.innerText || ''`);
      } else {
        await js(`document.querySelector('#viol-h')?.scrollIntoView({ block: 'start' }); 1`);
        r.text = await js(`(document.querySelector('#viol-h')?.innerText || '') + '\\n' + (document.querySelector('#viol')?.innerText || '')`);
      }
      await wait(400);
      fs.writeFileSync(path.join(out, s.file), (await win.webContents.capturePage()).toPNG());
      res.push(r); note('shot', s.file);
    }
    fs.writeFileSync(path.join(out, 'check-shots.json'), JSON.stringify(res, null, 1));
    app.quit();
  })().catch(e => { note('check-shots failed', e.stack); app.exit(1); });
};

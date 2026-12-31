// CSB_ELECTRON_TEST module: the first window's bridge, drag strips and user agent, a screenshot, then quit.
//   OUT=<dir> CSB_ELECTRON_TEST=test/smoke.js npx electron .        (under Xvfb, own XDG dirs: see run.sh)
'use strict';
const fs = require('fs'), path = require('path');
module.exports = ({ app, wins, note }) => {
  const out = process.env.OUT || '.';
  const wait = ms => new Promise(r => setTimeout(r, ms));
  (async () => {
    while (!wins.size) await wait(100);
    const win = [...wins][0]; await wait(+process.env.WAIT || 6000);
    const r = await win.webContents.executeJavaScript(`(() => { const bs = window.boardShell, q = s => document.querySelector(s);
      const reg = s => q(s) && getComputedStyle(q(s)).webkitAppRegion;
      return { host: bs && bs.host, members: bs && Object.keys(bs).sort(), htmlClass: document.documentElement.className,
        ua: navigator.userAgent, title: document.title, dragRegion: { drag: reg('#drag'), tabs: reg('#tabs'), sbhd: reg('.sbhd'), wbtn: reg('#wbtn'), tab: reg('.tab') },
        frozen: bs && Object.isFrozen(bs) }; })()`);
    r.url = win.webContents.getURL(); r.pid = win.webContents.getOSProcessId();
    note('smoke', JSON.stringify(r));
    fs.writeFileSync(path.join(out, 'smoke.json'), JSON.stringify(r, null, 1));
    fs.writeFileSync(path.join(out, 'smoke.png'), (await win.webContents.capturePage()).toPNG());
    app.quit();
  })().catch(e => { note('smoke failed', e.stack); app.exit(1); });
};

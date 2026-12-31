// CSB_ELECTRON_TEST module (#134): an outside board URL with #ws=<k>&t=<target> goes to the open window, not a new one.
//   WS=<key> TGT=<target> [TGT2=<another target there>] test/run.sh test/outside-link.js <outdir>   (real board on 7680)
'use strict';
const fs = require('fs'), path = require('path');
module.exports = ({ app, wins, command, ORIGIN, note }) => {
  const out = process.env.OUT || '.', WS = process.env.WS, T = process.env.TGT;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const state = w => w.webContents.executeJavaScript(`({ hash: location.hash,
    tab: (document.querySelector('.tab.on, .tab.active, .tab[aria-selected="true"]') || {}).textContent || null,
    tabs: [...document.querySelectorAll('.tab')].map(e => e.textContent), loads: performance.getEntriesByType('navigation').length,
    marker: window.__mark || null })`);
  (async () => {
    while (!wins.size) await wait(100);
    const win = [...wins][0]; await wait(5000);
    await win.webContents.executeJavaScript('window.__mark = "same-document"');
    const before = await state(win);
    command([`${ORIGIN}/app.html#ws=${encodeURIComponent(WS)}&t=${encodeURIComponent(T)}`]);
    await wait(3000);
    const after = await state(win);
    // a second link while the workspace is already shown: only the tab changes
    let again = null;
    if (process.env.TGT2) { command([`${ORIGIN}/app.html#ws=${encodeURIComponent(WS)}&t=${encodeURIComponent(process.env.TGT2)}`]); await wait(2500); again = await state(win); }
    const r = { windows: wins.size, before, after, again };
    note('outside-link', JSON.stringify(r));
    fs.writeFileSync(path.join(out, 'outside-link.json'), JSON.stringify(r, null, 1));
    fs.writeFileSync(path.join(out, 'outside-link.png'), (await win.webContents.capturePage()).toPNG());
    app.quit();
  })().catch(e => { note('outside-link failed', e.stack); app.exit(1); });
};

// CSB_ELECTRON_TEST module for tools/term-latency.mjs (#106): the board window, pointed by CSB_PORT at the probe's
// stand-in origin, runs tools/term-latency-page.js in its first terminal iframe; the result goes to OUT/term-latency.json.
'use strict';
const fs = require('fs'), path = require('path');
module.exports = ({ app, wins, note }) => {
  const out = process.env.OUT || '.', wait = ms => new Promise(r => setTimeout(r, ms));
  const src = fs.readFileSync(process.env.TL_PAGE, 'utf8'), opts = process.env.TL_OPTS || '{}';
  (async () => {
    while (!wins.size) await wait(100);
    const win = [...wins][0]; win.setSize(1600, 1050);
    let f; for (let i = 0; i < 150 && !f; i++) { f = win.webContents.mainFrame.framesInSubtree.find(x => x.url.includes('arg=tl0')); if (!f) await wait(100); }
    if (!f) throw new Error('no terminal frame in ' + win.webContents.getURL() + ': ' + win.webContents.mainFrame.framesInSubtree.map(x => x.url).join(' '));
    for (let i = 0; i < 150 && !(await f.executeJavaScript('!!(window.term && window.term.buffer)')); i++) await wait(100);
    const r = await f.executeJavaScript(`(${src})(${opts})`);
    r.gpu = app.getGPUFeatureStatus();
    fs.writeFileSync(path.join(out, 'term-latency.json'), JSON.stringify(r));
    app.quit();
  })().catch(e => { note('term-latency failed', e.stack); app.exit(1); });
};

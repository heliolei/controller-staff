// CSB_ELECTRON_TEST module for the two checks that need a fresh start (test/matrix.sh):
//   MODE=restore  #78: the windows of the run that got SIGTERM come back, the locked one locked
//   MODE=up       #79: no server on CSB_PORT: the start runs CSB_ELECTRON_UP, shows the retry page, then the board
'use strict';
const fs = require('fs'), path = require('path');
module.exports = ({ app, wins, ORIGIN, CFG, note }) => {
  const OUT = process.env.OUT, wait = ms => new Promise(r => setTimeout(r, ms));
  const rec = (issue, verdict, evidence) => { note(`#${issue} ${verdict}`, JSON.stringify(evidence)); fs.appendFileSync(path.join(OUT, 'matrix.jsonl'), JSON.stringify({ issue, verdict, evidence }) + '\n'); };
  (async () => {
    if (process.env.MODE === 'restore') {
      await wait(5000);
      const ws = [...wins].map(w => ({ url: w.webContents.getURL(), lock: w.csb.lock, page: null }));
      for (const [i, w] of [...wins].entries()) ws[i].page = await w.webContents.executeJavaScript('location.hash');
      const saved = JSON.parse(fs.readFileSync(path.join(CFG, 'electron.json'), 'utf8'));
      const ok = ws.length === saved.windows.length && ws.length >= 2 && ws.filter(w => w.lock === 'wsA').length === 1 && ws.some(w => w.page.includes('ws=wsA&lock=1'));
      rec(78, ok ? 'pass' : 'fail', { reopened: ws, electronJson: saved });
    } else {
      while (!wins.size) await wait(100);
      const wc = [...wins][0].webContents, seen = [];
      for (let t = 0; t < 30 && !(seen.includes('error') && wc.getURL().startsWith(ORIGIN) && !wc.isLoading()); t++) {
        const s = wc.getURL().startsWith('data:') ? 'error' : wc.getURL().startsWith(ORIGIN) && !wc.isLoading() ? 'board' : 'loading';
        if (seen[seen.length - 1] !== s) seen.push(s); await wait(1000);
      }
      const ok = seen.includes('error') && wc.getURL().startsWith(ORIGIN) && (await wc.executeJavaScript('document.title')) === 'stand-in board';
      rec(79, ok ? 'pass' : 'fail', { states: seen, finalUrl: wc.getURL() });
    }
    app.quit();
  })().catch(e => { note('after failed', e.stack); app.exit(1); });
};

// CSB_ELECTRON_TEST module of html-preview.sh: an .html file as a page in a file tab. Writes html-preview.json {checks, …}.
'use strict';
const fs = require('fs'), path = require('path'), { shell, clipboard } = require('electron');
module.exports = ({ app, wins, ORIGIN, note }) => {
  const out = process.env.OUT, wait = ms => new Promise(r => setTimeout(r, ms)), TTYD = ORIGIN.replace(/\d+$/, p => +p + 1);
  const external = []; shell.openExternal = async u => { external.push(u); };
  const C = {}, res = { checks: C, external };
  const save = () => fs.writeFileSync(path.join(out, 'html-preview.json'), JSON.stringify(res, null, 1));
  (async () => {
    while (!wins.size) await wait(100);
    const win = [...wins][0], wc = win.webContents, js = c => wc.executeJavaScript(c, true);
    const until = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(150)) { const v = await Promise.resolve().then(f).catch(() => null); if (v) return v; } return null; };
    const frame = n => wc.mainFrame.frames.find(f => f.url.includes('/api/preview/') && f.url.includes('/' + n));
    const reqs = () => fs.readFileSync(path.join(out, 'requests.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    const shown = () => js(`document.querySelector('.fview:not(.hidden)')?.dataset.t`);
    const shot = async f => { await wait(500); fs.writeFileSync(path.join(out, f), (await wc.capturePage()).toPNG()); };
    const openTab = async n => {
      const R = { ws: 'demo-ws', pid: null, root: true }, files = ['index.html', 'evil.html'].map(rel => ({ base: R, rel, from: R }));
      const st = { state: { theme: 'dark', files: true, filesW: 260, rightTab: 'files', tabsSaved: { 'demo-ws': { tabs: [], cur: 'f:r:' + n, files } } }, version: 0 };
      await js(`location.hash = '#ws=demo-ws'; 1`); await wait(800);   // first the page's own save, then ours
      await js(`localStorage.setItem('csb', ${JSON.stringify(JSON.stringify(st))}); location.reload(); 1`); await wait(1500);
      return until(() => frame(n) && frame(n).executeJavaScript('document.readyState === "complete"'));
    };
    wc.debugger.attach('1.3');
    const mouse = (type, x, y, o) => wc.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, ...o });   // sendInputEvent does not reach a frame in its own process
    const clickIn = async (n, id) => {
      const r = await frame(n).executeJavaScript(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`);
      const o = await js(`(() => { const r = document.querySelector('.fview:not(.hidden) iframe').getBoundingClientRect(); return [r.x, r.y] })()`);
      const x = Math.round(r[0] + o[0]), y = Math.round(r[1] + o[1]), b = { button: 'left', clickCount: 1 };
      await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, b); await mouse('mouseReleased', x, y, b); await wait(700);
    };
    await wait(1500);

    // the page that tries things
    C.evil_loaded = !!(await openTab('evil.html')); clipboard.writeText('clip-secret');
    const top0 = wc.getURL(), n0 = wins.size, seen = reqs().length, tok = await js('window.boardShell.token()');
    C.the_board_itself_has_the_token = typeof tok === 'string' && tok.length > 20;       // so a refusal below is not a dead bridge
    await frame('evil.html').executeJavaScript('go(); 1', false);
    await until(() => frame('evil.html').executeJavaScript('!!R.done'), 45000);
    const R = res.evil = await frame('evil.html').executeJavaScript('R'); await wait(800);
    const no = k => String(R[k]).startsWith('refused');
    C.evil_ran_to_its_end = R.done === true && (await frame('evil.html').executeJavaScript('document.getElementById("drawn").textContent')) === 'drawn by script';
    C.no_board_dom = no('parentDom') && no('topDom') && no('parentStorage') && no('ownStorage') && no('cookie');
    C.no_node_no_bridge = ['require', 'process', 'boardShell', 'parentGlobals', 'parentToken'].every(no);
    C.no_board_api = ['readBoard', 'readFile', 'readSelf', 'act', 'actNoCors', 'xhr', 'imgOnApi', 'scriptOnBoard'].every(no);
    C.no_terminal = no('terminalSocket') && no('terminalFetch');
    C.no_hidden_file = no('hiddenFile');
    C.no_popup_no_clipboard = no('popup') && no('clipboard') && no('formPost');
    const after = res.evilRequests = reqs().slice(seen).filter(r => r.site !== 'same-origin' || r.origin === 'null');
    C.no_request_left_the_frame = after.every(r => r.srv === 'board' && r.m === 'GET' && r.path.includes('/.hidden.js'));
    C.window_not_navigated = wc.getURL() === top0 && wins.size === n0;
    // js() above counts as a click on the board, so the page's own csbLink came while one was fresh
    C.no_browser_tab_by_itself = external.length === 0;
    // the frame sends itself elsewhere: each is refused by the host
    res.selfNav = [];
    for (const u of [TTYD + '/?arg=x', ORIGIN + '/app.html', 'https://example.org/self']) { await frame('evil.html').executeJavaScript(`location.href = ${JSON.stringify(u)}; 1`); await wait(700); res.selfNav.push((wc.mainFrame.frames.find(f => f.url.includes('evil.html')) || {}).url || 'left'); }
    C.frame_cannot_leave = res.selfNav.every(u => u.includes('/api/preview/')) && external.length === 0 && !reqs().some(r => r.srv === 'ttyd' && r.path.includes('arg=x'));

    // the page that draws
    C.page_loaded = !!(await openTab('index.html')); const F = () => frame('index.html');
    const d = res.drawn = await F().executeJavaScript(`({ lines: document.querySelectorAll('#lines polyline').length, bars: document.querySelectorAll('#bars rect').length, kpi: document.querySelectorAll('#kpi div').length,
      css: getComputedStyle(document.getElementById('sidecss')).color, pic: document.getElementById('pic').naturalWidth, mode: document.compatMode, y: scrollY })`);
    C.charts_drawn = d.lines === 2 && d.bars === 8 && d.kpi === 4; C.style_and_picture_beside_it = d.css === 'rgb(1, 2, 3)' && d.pic > 0; C.standards_mode = d.mode === 'CSS1Compat';
    await shot('html-preview.png');
    await clickIn('index.html', 'toref'); C.anchor_scrolls = (await F().executeJavaScript('scrollY')) > 200 && external.length === 0; await F().executeJavaScript('scrollTo(0, 0)');
    await clickIn('index.html', 'toweb'); await clickIn('index.html', 'toplain'); C.web_links_in_the_browser = external.join() === 'https://example.org/paper?a=1#s2,https://example.org/plain' && wc.getURL().startsWith(ORIGIN + '/app.html');
    const seg = i => js(`document.querySelectorAll('.fview:not(.hidden) .inline-flex.overflow-hidden span')[${i}].click(); 1`);
    await seg(1); await wait(400); C.source_shown = await js(`!!document.querySelector('.fview:not(.hidden) .fvcode') && !document.querySelector('.fview:not(.hidden) iframe')`); await shot('html-source.png');
    await seg(0); await until(() => F() && F().executeJavaScript('document.readyState === "complete"'));
    const file = path.join(out, 'ws', 'index.html'); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('<h1>Greenhouse log', '<h1>Changed'));
    await js(`document.querySelector('.fview:not(.hidden) [title="Read the file again"]').click(); 1`);
    C.refresh_reloads_it = !!(await until(() => F().executeJavaScript('document.querySelector("h1").textContent === "Changed"')));
    await wait(500); await clickIn('index.html', 'torel'); C.link_to_a_file_beside_it_opens_a_tab = (await shown()) === 'f:r:other.html';
    save(); app.quit();
  })().catch(e => { note('html-preview failed', e.stack); C.no_exception = String(e); save(); app.exit(1); });
};

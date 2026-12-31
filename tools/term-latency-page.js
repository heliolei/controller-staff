// In-page half of tools/term-latency.mjs (#106): one async function expression, evaluated inside a ttyd page as
// `(<this file>)(opts)` by Playwright (Chromium) or by electron/test/term-latency.js (Electron). Uses ttyd's window.term.
//   echo:   term.input(token) -> token in term.buffer (onWriteParsed) -> next term.onRender -> two rAFs (frame shown)
//   flood:  one command printing `lines` full-width coloured lines; time to the end marker, render count, worst rAF gap
async function measure({ samples = 30, flood = 400, cols = 0, rounds = 1, cjk = false, palette = 256, glyphs = 20895 }) {
  const term = window.term, now = () => performance.now(), wait = ms => new Promise(r => setTimeout(r, ms));
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(now()))));
  const line = () => { const b = term.buffer.active; return b.getLine(b.cursorY + b.viewportY)?.translateToString(true) || '' };
  const screen = () => { const b = term.buffer.active, s = []; for (let i = 0; i < term.rows; i++) s.push(b.getLine(b.viewportY + i)?.translateToString(true) || ''); return s.join('\n') };
  const until = (test, ms = 5000) => new Promise((ok, no) => {
    if (test()) return ok(now());
    const d = term.onWriteParsed(() => { if (test()) { d.dispose(); clearTimeout(t); ok(now()) } });
    const t = setTimeout(() => { d.dispose(); no(new Error('timeout')) }, ms);
  });
  const nextRender = () => new Promise(r => { const d = term.onRender(() => { d.dispose(); r(now()) }) });
  const stats = a => { const s = [...a].sort((x, y) => x - y), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return { n: s.length, median: +q(0.5).toFixed(1), p90: +q(0.9).toFixed(1), max: +s[s.length - 1].toFixed(1) } };
  const longs = []; try { new PerformanceObserver(l => l.getEntries().forEach(e => longs.push(e.duration))).observe({ type: 'longtask', buffered: false }) } catch (e) { /* not in every host */ }

  for (let i = 0; i < 50 && !(term && /\$ *$/.test(line())); i++) await wait(100);   // the scratch shell's prompt
  term.input('\x15', false); await wait(300);
  const echo = [], render = [], shown = [];
  for (let i = 0; i < samples; i++) {
    const tok = 'q' + String(1000 + i), t0 = now(), r = nextRender();
    term.input(tok, true);
    const tb = await until(() => line().includes(tok));
    const tr = await Promise.race([r, wait(1000).then(() => NaN)]), tf = await frame();
    echo.push(tb - t0); if (tr >= tb) render.push(tr - tb); shown.push(tf - t0);
    term.input('\x15', true); await until(() => !line().includes(tok)); await wait(40);
  }
  // flood: `rounds` bursts; with cjk, each round prints new random CJK glyphs in random 256 colours (the canvas
  // renderer rasterises every glyph x colour pair into its texture atlas, so this is what fills it over a long uptime)
  const fl = [];
  for (let k = 0; flood && k < rounds; k++) {
    const n0 = longs.length, id = 'D' + Math.floor(Math.random() * 1e6), w = Math.max(20, (cols || term.cols) - 6);
    let renders = 0, gap = 0, last = now(), on = true;
    const d = term.onRender(() => renders++);
    (function tick() { requestAnimationFrame(() => { const t = now(); gap = Math.max(gap, t - last); last = t; if (on) tick() }) })();
    const t0 = now();
    term.input(cjk ? `python3 -c "import random as r;r.seed(${k});print('\\n'.join(''.join('\\033[38;5;%dm%s'%(r.randrange(${palette}),chr(0x4e00+r.randrange(${glyphs}))) for _ in range(${Math.floor(w / 2)}))+'\\033[0m' for _ in range(${flood})))"; echo ${id}O''K\r`
      : `for i in $(seq ${flood}); do printf '\\033[3%dm%0${w}d\\033[0m\\n' $((i%7+1)) $i; done; echo ${id}O''K\r`, true);
    const te = await until(() => screen().includes(id + 'OK'), 60000); const tf = await frame(); on = false; d.dispose();
    fl.push({ round: k, lines: flood, cjk, ms: +(tf - t0).toFixed(0), parsedMs: +(te - t0).toFixed(0), renders, worstFrameGapMs: +gap.toFixed(0),
      longTasks: longs.length - n0, longTaskMs: +longs.slice(n0).reduce((a, b) => a + b, 0).toFixed(0) });
    term.input('clear\r', true); await wait(300);
  }
  // after the floods: echo again, as typing feels once the atlas is full
  const echo2 = [], shown2 = [];
  for (let i = 0; rounds > 1 && i < samples; i++) {
    const tok = 'z' + String(1000 + i), t0 = now();
    term.input(tok, true); const tb = await until(() => line().includes(tok)); const tf = await frame();
    echo2.push(tb - t0); shown2.push(tf - t0);
    term.input('\x15', true); await until(() => !line().includes(tok)); await wait(40);
  }
  return { canvases: document.querySelectorAll('.xterm-screen canvas').length, domRows: document.querySelectorAll('.xterm-rows > div').length,
    cols: term.cols, rows: term.rows, ua: navigator.userAgent, echoMs: stats(echo), renderAfterParseMs: render.length ? stats(render) : null,
    inputToFrameMs: stats(shown), flood: rounds > 1 ? fl : fl[0] || null,
    after: echo2.length ? { echoMs: stats(echo2), inputToFrameMs: stats(shown2) } : undefined };
}

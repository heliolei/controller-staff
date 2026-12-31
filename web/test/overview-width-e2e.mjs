// #119 in the real page: node test/overview-width-e2e.mjs [outdir]. Not part of `npm test` (needs google-chrome).
// Serves a built front end (CSB_DIST, default web/dist) on 127.0.0.1:7695 with a made-up board.json and stub /api/*
// (no tmux, no ttyd, no real session; nothing of the real board is read or written), opens the Overview in headless
// Chrome at a 1000 px wide window and asserts that every column of the Sessions table can be seen: each header cell
// either fits the card or the card scrolls sideways. With [outdir] it also saves the card at its left and right end.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = process.env.CSB_DIST || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7695, CDP = 7694
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : null; if (OUT) fs.mkdirSync(OUT, { recursive: true })
const TAG = process.env.SHOT_TAG || 'after', W = +(process.env.OV_WIDTH || 1000)
const line = (name, role, title, state, cwd) => ({ name, role, parent: null, status: 'idle', pid: 1000 + name.length, cwd, target: 'ov:' + role + '.%1', terminal: true,
  registered: true, since: '12-10 20:00', last: '12-10 23:38', title, state, sid: 's-' + role, card: null })
const lines = [line('hub', 'controller', '', 'active', '.'), line('background-survey', 'research', 'B190-5 · what the app is worth, seen from its GitHub page', 'delivered 2026-12-10 (report and two figures in references/)', '_lines/research'),
  line('fix1-standby', 'fix1', 'the five open issues of the show repo, #184 first', 'dispatched', '_lines/fix1'), line('monitor-standby', 'monitor', 'fleet check 12-07', 'delivered', '_lines/monitor')]
const board = { generated: '', errors: {}, workspaces: { head: { root: '/w/head', tmux: 'ov', shell: 'ov', project: null, pending: [], waiting: [], handoff: null, can_sleep: true, lines, branches: [], asleep: [] } } }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json({ ...board, generated: new Date().toISOString() })
  if (u === '/api/health') return json({ up: true, sessions: 4, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json({ checks: [], registered: 1 })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    if (u === '/') b = Buffer.from(String(b).replace('<head>', `<head><script>localStorage.setItem('csb', JSON.stringify({ state: { theme: 'light' }, version: 0 }))</script>`))
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const sleep = ms => new Promise(r => setTimeout(r, ms))
srv.listen(PORT, '127.0.0.1', async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'csb-119-'))
  const chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--user-data-dir=' + prof,
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + CDP, 'about:blank'], { stdio: 'ignore' })
  let rc = 1
  try {
    let t; for (let i = 0; i < 50 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: 'PUT' })).json() } catch { await sleep(200) } }
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
    let id = 0; const pend = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } }
    const call = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
    const ev = async expr => (await call('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value
    await call('Emulation.setDeviceMetricsOverride', { width: W, height: 760, deviceScaleFactor: 1, mobile: false })
    await call('Page.navigate', { url: `http://127.0.0.1:${PORT}/#ws=head` })
    for (let i = 0; i < 40 && !(await ev(`!!document.querySelector('table thead')`)); i++) await sleep(250)
    await sleep(500)
    const m = await ev(`(() => { const tb = document.querySelector('table'), card = tb.parentElement, c = card.getBoundingClientRect(), ox = getComputedStyle(card).overflowX
      return { ox, card: Math.round(c.width), table: Math.round(tb.getBoundingClientRect().width),
        cols: [...tb.querySelectorAll('thead th')].map(th => ({ name: th.textContent, right: Math.round(th.getBoundingClientRect().right - c.left), width: Math.round(th.getBoundingClientRect().width) })) } })()`)
    const scrolls = m.ox === 'auto' || m.ox === 'scroll'
    const hidden = m.cols.filter(c => c.right > m.card + 1 && !scrolls)
    console.log(`window ${W} px: card ${m.card} px, table ${m.table} px, card overflow-x ${m.ox}`)
    for (const c of m.cols) console.log(`  ${c.right > m.card + 1 ? (scrolls ? 'scroll' : 'CUT  ') : 'fits  '} ${c.name.padEnd(14)} right edge ${c.right} px`)
    if (OUT) {
      const shot = async name => { const s = await call('Page.captureScreenshot', { format: 'png' }); const f = path.join(OUT, `119-overview-${W}px-${name}-${TAG}.png`); fs.writeFileSync(f, Buffer.from(s.result.data, 'base64')); console.log('  saved ' + f) }
      await shot('left'); if (scrolls) { await ev(`(() => { const c = document.querySelector('table').parentElement; c.scrollLeft = c.scrollWidth })()`); await sleep(200); await shot('scrolled-right') }
    }
    rc = hidden.length ? 1 : 0
    console.log(rc ? `FAIL ${hidden.map(c => c.name).join(', ')} cut off and the card does not scroll` : 'PASS every column of the Sessions table can be seen')
    ws.close()
  } catch (e) { console.log('FAIL ' + (e?.stack || e)) }
  chrome.kill(); await new Promise(r => chrome.once('exit', r)); fs.rmSync(prof, { recursive: true, force: true }); srv.close(); process.exit(rc)
})

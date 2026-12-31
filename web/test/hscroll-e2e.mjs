// #226 regression: the page never scrolls sideways, whatever the window and right sidebar widths.
// node test/hscroll-e2e.mjs. Not part of `npm test` (needs google-chrome). Serves a built front end (CSB_DIST, default
// web/dist) on 127.0.0.1:7698 with a made-up board.json and stub /api/* (no tmux, no ttyd, nothing of the real board read
// or written), drives headless Chrome over CDP, and for windows 856 / 1288 / 1920 x right sidebar 160 / 200 / 240 / 320,
// in a browser and as the desktop app (window.boardShell stubbed), with the narrow-window overlay opened where the sidebar
// folds, asserts document.documentElement.scrollWidth <= clientWidth. Fails with the elements sticking out past the window.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = process.env.CSB_DIST || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7698, DBG = 9338
const line = (name, role, status = 'idle') => ({ name, role, parent: null, status, pid: 2000 + name.length, cwd: role === 'controller' ? '.' : '_lines/' + role,
  target: 'hs:' + role + '.%1', terminal: true, registered: true, since: '12-11 00:00', last: '12-11 00:30', title: 'work of ' + role, state: 'assigned', sid: 's-' + role, card: null })
const ws = root => ({ root, tmux: 'hs', shell: 'hs', project: null, pending: [], waiting: [], handoff: null, can_sleep: true, branches: [], asleep: [],
  lines: [line(path.basename(root), 'controller', 'busy'), line('fix1-standby', 'fix1'), line('monitor-standby', 'monitor')] })
const names = ['hub', 'datapipeline_ingest_algorithm', 'web_app_booking_widgets_v2', 'paper-draft-release', 'home-monitor', '2_side_project']
const board = { generated: '', errors: {}, head: 'hub', workspaces: Object.fromEntries(names.map(n => [n, ws('/w/' + n)])) }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json({ ...board, generated: new Date().toISOString() })
  if (u === '/api/health') return json({ up: true, sessions: 18, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json({ checks: [], registered: 1 })
  if (u === '/api/chat') return json({ sig: 's1', found: true, messages: [], usage: {}, history: [], working: null })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
await new Promise(ok => srv.listen(PORT, '127.0.0.1', ok))
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'csb-hs-'))
const chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--remote-debugging-port=' + DBG, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' })
const wait = ms => new Promise(r => setTimeout(r, ms))
let ver; for (let i = 0; i < 50 && !ver; i++) { await wait(200); try { ver = await (await fetch(`http://127.0.0.1:${DBG}/json/version`)).json() } catch { /* not up yet */ } }
const sock = new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r => sock.onopen = r)
let seq = 0; const pend = new Map()
sock.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const [a, b] = pend.get(m.id); pend.delete(m.id); m.error ? b(new Error(m.error.message)) : a(m.result) } }
const cdp = (method, params = {}, sessionId) => { const id = ++seq; sock.send(JSON.stringify({ id, method, params, sessionId })); return new Promise((a, b) => pend.set(id, [a, b])) }
const ev = async (s, expr) => { const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }, s); return r.result.value }
const until = async (s, expr, ms = 8000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await ev(s, 'return !!(' + expr + ')')) return true; await wait(50) } return false }

let bad = 0
try {
  for (const app of [false, true]) for (const W of [856, 1288, 1920]) for (const fw of [160, 200, 240, 320]) {
    const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' }), { sessionId: s } = await cdp('Target.attachToTarget', { targetId, flatten: true })
    await cdp('Page.enable', {}, s); await cdp('Runtime.enable', {}, s)
    await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile: false }, s)
    const prefs = JSON.stringify({ state: { filesW: fw, files: true, layout: 'sessions', rightTab: 'workspaces' }, version: 3 })
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('csb', ${JSON.stringify(prefs)});` +
      (app ? "window.boardShell = { host: 'electron', maximized: true, minimize(){}, maximize(){}, close(){}, move(){}, lock(){} };" : '') }, s)
    await cdp('Page.navigate', { url: `http://127.0.0.1:${PORT}/#ws=hub` }, s)
    await until(s, 'document.querySelector("#tabs")'); await wait(1000)
    const peek = await ev(s, `const b = document.getElementById('wsbtn'); if (b) { b.click(); return 1 } return 0`); if (peek) await wait(400)
    const d = await ev(s, `const de = document.documentElement; return { sw: de.scrollWidth, cw: de.clientWidth, right: document.getElementById('files')?.offsetWidth || 0,
      out: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 0.5 && e.getBoundingClientRect().width > 0).slice(0, 4).map(e => e.tagName + '.' + String(e.className.baseVal ?? e.className).slice(0, 50)) }`)
    const ok = d.sw <= d.cw; if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + `${app ? 'app    ' : 'browser'} window ${W} sidebar ${fw}${peek ? ' (overlay)' : ''}: scrollWidth ${d.sw} clientWidth ${d.cw} sidebar ${d.right}` + (ok ? '' : ' · ' + d.out.join(' | ')))
    await cdp('Target.closeTarget', { targetId })
  }
} finally { sock.close(); chrome.kill(); srv.close(); setTimeout(() => fs.rmSync(prof, { recursive: true, force: true }), 500) }
setTimeout(() => process.exit(bad ? 1 : 0), 700)

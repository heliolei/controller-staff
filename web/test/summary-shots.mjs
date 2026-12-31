// #196 in the real page: node test/summary-shots.mjs <outdir> [board.json]. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7697 with the given board.json (default: the repo's live one, read once) and stub /api/*,
// and takes one headless Chrome screenshot (no window, 1920x1080) per case: the home page Detailed and Summary, with the
// board as it is and with it grown to 100 workspaces (copies of the real ones under new names, every
// other copy with nothing waiting on the user, so the Summary view's quiet group shows too).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url)), DIST = path.join(HERE, '..', 'dist'), PORT = 7697
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const real = JSON.parse(fs.readFileSync(process.argv[3] || path.join(HERE, '..', '..', 'board.json'), 'utf8'))
const grown = n => { const W = { ...real.workspaces }, src = Object.keys(real.workspaces).filter(k => k !== real.head && k !== 'other' && !real.workspaces[k].background)
  for (let i = 0; Object.keys(W).length < n; i++) { const k = src[i % src.length], c = structuredClone(real.workspaces[k]); c.shell = (c.shell || k) + '-' + (i + 1)
    if (i % 2) { c.waiting = []; c.pending = []; c.lines = c.lines.map(l => ({ ...l, card: null, state: '', status: l.status === 'waiting' ? 'idle' : l.status })) }   // half the copies: nothing waits
    W[k + '-' + (i + 1)] = c }
  return { ...real, workspaces: W } }
let board = real, view = 'detail'
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board)
  if (u === '/api/health') return json({ up: true, sessions: 4, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json({ checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    // the view is a stored pref: set it before the app reads localStorage
    if (ct === 'text/html') b = String(b).replace('<head>', `<head><script>localStorage.setItem('csb',JSON.stringify({state:{theme:'sepia',homeDensity:'compact',homeView:'${view}'},version:0}))</script>`)
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const shots = [['live-detail', real, 'detail'], ['live-summary', real, 'summary'], ['100-detail', grown(100), 'detail'], ['100-summary', grown(100), 'summary']]
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, b, v] of shots) {
    board = b; view = v
    const png = path.join(OUT, 'board-summary-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const code = await new Promise(done => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1920,1080', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/`], { stdio: 'ignore' })
      const t = setTimeout(() => c.kill(), 40000); c.on('exit', x => { clearTimeout(t); done(x) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = code === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

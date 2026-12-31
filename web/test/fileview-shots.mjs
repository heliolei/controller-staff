// #206 in the real page: node test/fileview-shots.mjs <outdir>. Not part of `npm test` (needs google-chrome).
// A made-up workspace in a temp folder (a Markdown note with a formula, a table, a relative link and a relative image;
// a Python file; an SVG that carries a <script>; a PDF-like binary) is served by the real server code (csb/server.py's
// handler in a child python, board.json patched to the made-up workspace, logs in a temp folder), behind a small proxy
// that serves web/dist and that board.json. Headless Chrome (no window, 1600x900), one screenshot per case, each
// starting from saved tabs: two session tabs (controller, fix1) and file tabs, one of them for a file that is gone.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.join(HERE, '..', '..'), DIST = path.join(HERE, '..', 'dist')
const PORT = 7693, API = 7692
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'csb-fileview-')), ROOT = path.join(TMP, 'demo-ws')
const put = (p, b) => { fs.mkdirSync(path.dirname(path.join(ROOT, p)), { recursive: true }); fs.writeFileSync(path.join(ROOT, p), b) }
put('notes/log.md', `# fix1 log · 2026-12-09

Work order **#206**: read a file without leaving the board. See the [plan](../plans/plan.md) and the [server code](../csb/limits.py).

## What changed

| step | what | state |
|---|---|---|
| 1 | issue opened | done |
| 2 | \`GET /api/file\` + tests | done |
| 3 | file tabs in the page | done |

The stress in a grain follows $\\sigma_{ij} = C_{ijkl}\\,(\\varepsilon_{kl} - \\varepsilon^p_{kl})$, and the slip rate

$$\\dot\\gamma^\\alpha = \\dot\\gamma_0 \\left|\\frac{\\tau^\\alpha}{g^\\alpha}\\right|^{n} \\operatorname{sign}\\tau^\\alpha$$

- relative links open here, as a new tab
- links outside this folder go to their default app
- see https://example.org for the outside world

![chart](../img/chart.svg)
`)
put('plans/plan.md', '# Plan\n\nRead only. No editor.\n')
put('img/chart.svg', `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="420" height="180" viewBox="0 0 420 180">
  <script>document.title='ran'</script>
  <rect width="420" height="180" fill="#fdf6ec"/>
  <polyline points="20,160 80,120 140,130 200,70 260,90 320,40 400,30" fill="none" stroke="#d97757" stroke-width="4"/>
  <text x="20" y="28" font-family="sans-serif" font-size="16" fill="#333">tasks done per day (SVG, its script does not run)</text>
</svg>`)
fs.mkdirSync(path.join(ROOT, 'csb'), { recursive: true }); fs.copyFileSync(path.join(REPO, 'csb', 'limits.py'), path.join(ROOT, 'csb', 'limits.py'))
put('notes/report.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from([0, 1, 2, 3, 0, 255, 0]), Buffer.alloc(40000, 7)]))
fs.mkdirSync(path.join(ROOT, '_lines', 'fix1'), { recursive: true })
put('_lines/fix1/beacon.md', '# fix1\n')

// two made-up sessions, shaped like the live board.json's lines (every field the page reads), so Overview and the tabs draw
const live = JSON.parse(fs.readFileSync(path.join(REPO, 'board.json'), 'utf8'))
const proto = Object.values(live.workspaces).flatMap(w => w.lines).find(l => l.target && l.pid) || {}
const mk = (o) => ({ ...proto, sid: '', waiting: [], branches: [], ...o })
const lines = [mk({ role: 'controller', name: 'controller', pid: 101, target: 'demo:1.%901', cwd: '.' }), mk({ role: 'fix1', name: 'fix1', pid: 102, target: 'demo:2.%902', cwd: '_lines/fix1' })]
const board = { ...live, workspaces: { 'demo-ws': { ...Object.values(live.workspaces).find(w => w.root), root: ROOT, tmux: 'demo-ws', shell: 'demo-ws', project: null, lines, pending: [], waiting: [], branches: [], handoff: {}, background: null } } }
fs.writeFileSync(path.join(TMP, 'board.json'), JSON.stringify(board))

// the real handler, its board patched, on API
const py = spawn('python3', ['-c', `
import sys, json, os, tempfile
os.environ["CSB_LOG_DIR"] = tempfile.mkdtemp(prefix="csb-shot-log-"); os.environ["CSB_STARS"] = os.path.join(os.environ["CSB_LOG_DIR"], "stars.json")
sys.path[:0] = [${JSON.stringify(REPO)}, ${JSON.stringify(path.join(REPO, 'csb'))}]
import csb.server as s
b = json.load(open(${JSON.stringify(path.join(TMP, 'board.json'))}))
s.board = lambda: b; s.PORT = ${PORT}
s.ThreadingHTTPServer(("127.0.0.1", ${API}), s.H).serve_forever()
`], { stdio: ['ignore', 'inherit', 'inherit'] })

let cur = {}
const srv = http.createServer((q, r) => {
  const url = new URL(q.url, 'http://x'), u = url.pathname, json = (o, c = 200) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board)
  if (u === '/api/file' || u === '/api/ls') {   // to the real handler, as the page's own same-origin GET
    const p = http.request({ host: '127.0.0.1', port: API, path: q.url, method: 'GET', headers: { Host: '127.0.0.1:' + API, 'Sec-Fetch-Site': q.headers['sec-fetch-site'] || '' } },
      a => { r.writeHead(a.statusCode, a.headers); a.pipe(r) })
    p.on('error', e => json({ error: String(e) }, 502)); return p.end()
  }
  if (u === '/api/limits') return json({ providers: [], refreshing: false })
  if (u === '/api/setup') return json({ checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 })
  if (u === '/api/health') return json({ up: true, sessions: 2, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  if (u.startsWith('/ttyd')) { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<body style="background:#1e1e1e"></body>') }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.woff': 'font/woff' }[path.extname(f)] || 'application/octet-stream'
    if (ct === 'text/html') b = String(b).replace('<head>', `<head><script>
      localStorage.setItem('csb',JSON.stringify({state:{theme:'${cur.theme}',files:true,filesW:300,rightTab:'files',tabsSaved:${JSON.stringify({ 'demo-ws': cur.saved })}},version:0}));location.hash='#ws=demo-ws'
      ${cur.click ? `setInterval(()=>{const e=document.querySelector(${JSON.stringify(cur.click)});if(e&&!e.dataset.done){e.dataset.done=1;e.click()}},300)` : ''}</script>`)
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const R = { ws: 'demo-ws', pid: null, root: true }, F1 = { ws: 'demo-ws', pid: 102, root: false }
const ft = (rel, from = F1) => ({ base: R, rel, from })
const sess = [{ t: 'demo:1.%901', name: 'controller', mode: 'term', pid: 101 }, { t: 'demo:2.%902', name: 'fix1', mode: 'term', pid: 102 }]
const files = [ft('notes/log.md'), ft('csb/limits.py', R), ft('img/chart.svg'), ft('notes/report.pdf'), ft('notes/old-draft.md')]
const shots = [
  ['md', { theme: 'dark', saved: { tabs: sess, cur: 'f:r:notes/log.md', files } }],
  ['md-source', { theme: 'dark', saved: { tabs: sess, cur: 'f:r:notes/log.md', files }, click: '.fview:not(.hidden) .inline-flex.overflow-hidden span:nth-child(2)' }],
  ['code', { theme: 'light', saved: { tabs: sess, cur: 'f:r:csb/limits.py', files } }],
  ['image', { theme: 'dark', saved: { tabs: sess, cur: 'f:r:img/chart.svg', files } }],
  ['unsupported', { theme: 'dark', saved: { tabs: sess, cur: 'f:r:notes/report.pdf', files } }],
  ['gone', { theme: 'dark', saved: { tabs: sess, cur: 'f:r:notes/old-draft.md', files } }],
  ['beside-sessions', { theme: 'dark', saved: { tabs: sess, cur: 'demo:2.%902', files } }],
]
await new Promise(ok => setTimeout(ok, 800))   // the python server's start
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, c] of shots) {
    cur = c
    const png = path.join(OUT, 'fileview-' + name + '.png'), prof = fs.mkdtempSync(path.join(TMP, '.profile-'))
    const code = await new Promise(done => { const ch = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1600,900', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/`], { stdio: 'ignore' })
      const t = setTimeout(() => ch.kill(), 40000); ch.on('exit', x => { clearTimeout(t); done(x) }) })
    const ok = code === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); py.kill(); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(bad ? 1 : 0)
})

// #175 in the real page: node test/newsession-shots.mjs <outdir>. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7696 with a made-up board.json (one Other session) and a stub desktop host
// (window.boardShell with a token and a folder dialog), opens the New session dialog, and takes one headless Chrome
// screenshot (no window) of it with its defaults: quick-HHMM and the folder /api/new-session answers.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7696
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const line = (name, i, cwd) => ({ name, status: 'idle', pid: 1000 + i, cwd, role: 'other', target: name + ':1.%' + i, terminal: true, registered: true,
  since: '11-22 09:00', last: '11-22 10:00', title: '', state: '', sid: 'sid-' + name, fresh: false })
const board = () => ({ generated: new Date().toISOString(), errors: { swallowed: {}, skipped: {}, last_error: null }, workspaces: {
  other: { root: '', tmux: '', shell: 'Other sessions', project: null, other: true, handoff: null, pending: [], waiting: [], lines: [line('ideas-misc', 1, '/Users/u/notes/ideas')] } } })
const STUB = `<script>window.boardShell={token:()=>Promise.resolve('t'),pick:()=>Promise.resolve({canceled:true})};
addEventListener('load',()=>{const go=()=>{const b=document.getElementById('new-sess');b?b.click():setTimeout(go,100)};go()})</script>`
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board())
  if (u === '/api/health') return json({ up: true, sessions: 1, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/new-session') return json({ dir: '/Users/u/notes/questions', home: '/Users/u' })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ext = path.extname(f), ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[ext] || 'application/octet-stream'
    if (ext === '.html') b = Buffer.from(String(b).replace('<head>', '<head>' + STUB))
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
srv.listen(PORT, '127.0.0.1', async () => {
  const png = path.join(OUT, 'b229-new-session-dialog.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
  const rc = await new Promise(done => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
    '--user-data-dir=' + prof, '--window-size=1100,620', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/`], { stdio: 'ignore' })
    const k = setTimeout(() => c.kill(), 40000); c.on('exit', code => { clearTimeout(k); done(code) }) })
  fs.rmSync(prof, { recursive: true, force: true })
  const ok = rc === 0 && fs.existsSync(png); console.log((ok ? '  ok   ' : '  FAIL ') + png); srv.close(); process.exit(ok ? 0 : 1)
})

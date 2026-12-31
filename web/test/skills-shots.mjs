// #167 in the real page: node test/skills-shots.mjs <outdir>. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7697 with a made-up board.json and stub /api/* (no tmux, no ttyd, no real session) and
// takes one headless Chrome screenshot (no window) of the home page per state of the summary line's end: no newer
// skills carried (dark and light theme: quiet "· skills v4.61") and a newer version carried (#163's badge).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7697
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const line = (name, role, i) => ({ name, status: 'idle', pid: 1000 + i, cwd: role === 'controller' ? '.' : role, role, target: 'W1:' + i + '.%' + i, terminal: true, registered: true,
  since: '11-17 09:00', last: '11-17 18:00', title: '', state: '', sid: 'sid-' + name, fresh: false })
const board = () => ({ generated: new Date().toISOString(), errors: { swallowed: {}, skipped: {}, last_error: null }, workspaces: {
  W1: { root: '/Users/u/work/controller-staff', tmux: 'W1', shell: 'controller-staff', project: null, handoff: null, pending: [], waiting: [],
    lines: [line('controller-staff', 'controller', 1), line('fix1-standby', 'fix1', 2), line('fix2-standby', 'fix2', 3)] } } })
const UPD = {
  none: { offer: null, why: 'this copy of the app carries no skills', installed: 'v4.61' },
  offer: { offer: { available: 'v4.62', installed: 'v4.61', notes: [{ version: 'v4.62', date: '2026-11-18', items: ['a thing'] }] }, why: null, installed: 'v4.61' },
}
let mode = 'none', theme = 'dark'
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board())
  if (u === '/api/health') return json({ up: true, sessions: 3, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json({ update: UPD[mode] })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ext = path.extname(f), ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[ext] || 'application/octet-stream'
    // the theme lives in localStorage 'csb' (main.tsx reads it before the first paint): set it ahead of the bundle
    if (ext === '.html') b = Buffer.from(String(b).replace('<head>', `<head><script>localStorage.setItem('csb',JSON.stringify({state:{theme:'${theme}'},version:0}))</script>`))
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const shots = [['none-dark', 'none', 'dark'], ['none-light', 'none', 'light'], ['offer-dark', 'offer', 'dark']]
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, m, t] of shots) {
    mode = m; theme = t
    const png = path.join(OUT, 'board-b199-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const rc = await new Promise(done => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1280,520', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/`], { stdio: 'ignore' })
      const k = setTimeout(() => c.kill(), 40000); c.on('exit', code => { clearTimeout(k); done(code) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = rc === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

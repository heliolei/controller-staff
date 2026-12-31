// #225 in the real page: node test/overview-shots.mjs <outdir>. Not part of `npm test` (needs google-chrome).
// Serves a built front end (CSB_DIST, default web/dist) on 127.0.0.1:7699 with a made-up board.json and stub /api/*
// (no tmux, no ttyd, no real session; nothing of the real board is read or written) and takes headless Chrome
// screenshots of the Overview: the Sessions table of a workspace with two branches of
// research, the same with research asleep, and the Flow view with messages between the parent and its branches.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = process.env.CSB_DIST || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7699
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const TAG = process.env.SHOT_TAG || 'after'
const line = (name, role, parent = null, status = 'idle', title = 'work of ' + role, state = 'assigned') => ({ name, role, parent, status, pid: 1000 + name.length,
  cwd: role === 'controller' ? '.' : '_lines/' + role, target: 'ov:' + role + '.%1', terminal: true, registered: true, since: '12-10 20:00', last: '12-10 23:38', title, state, sid: 's-' + role, card: null })
const lines = () => [line('hub', 'controller', null, 'busy', ''), line('api-reference-pass', 'oss', null, 'idle', 'open-source kick-off: the skill and the board app'),
  line('background-survey', 'research', null, 'idle', 'B190-5 · what the app is worth, seen from its GitHub page', 'delivered'),
  line('csb-standby', 'csb', null, 'idle', 'sync 9 · the packaged board is behind main', 'delivered'), line('fix1-standby', 'fix1', null, 'busy', 'one window, many workspaces'),
  line('fix2-standby', 'fix2', null, 'idle', 'file paths in replies cannot be clicked', 'delivered'), line('monitor-standby', 'monitor', null, 'idle', 'fleet check 12-07', 'delivered'),
  line('figure-4-colors-from-research', 'research-figure-4-colors', 'research', 'idle', 'figure-4-colors'),
  line('reader-notes-from-research', 'research-reader-notes', 'research', 'idle', 'reader-notes'), line('pipeline-intake', 'intake', null, 'idle', 'videos from the phone', 'delivered')]
const branches = [{ parent: 'research', role: 'research-figure-4-colors', date: '2026-12-02', stopped: 'the A B C question', closed: null, result: null },
  { parent: 'research', role: 'research-reader-notes', date: '2026-11-17', stopped: 'intro page waits for a choice', closed: '2026-11-21', result: null }]
const base = (root, ls, asleep = []) => ({ root, tmux: 'ov', shell: 'ov', project: null, pending: [], waiting: [], handoff: null, can_sleep: true, lines: ls, branches, asleep })
const sleeping = lines().filter(l => l.role !== 'research')
const board = { generated: '', errors: {}, workspaces: { head: base('/w/head', lines()),
  slept: base('/w/slept', sleeping, [{ role: 'research', name: 'background-survey', parent: null, cwd: '_lines/research', last: null, days: 0, sid: 's-research', title: '', state: 'delivered', slept: null, by: 'auto', keep_awake: false }]) } }
const node = l => ({ id: 'n-' + l.role, name: l.name, ws: 'head', cwd: '/w/head' + (l.cwd === '.' ? '' : '/' + l.cwd), live: true, status: l.status, sessions: 1, sids: [l.sid] })
const at = m => new Date(Date.now() - m * 60000).toISOString()
const E = (m, a, b, text, state = 'ok') => ({ t: at(m), from: 'n-' + a, to: 'n-' + b, text, state })
const flow = { day: new Date().toISOString().slice(0, 10), nodes: lines().map(node),
  edges: [E(90, 'controller', 'research', 'dispatch', 'dispatch'), E(80, 'research', 'research-figure-4-colors', 'branch: the video'), E(70, 'research-figure-4-colors', 'research', 'frames ready'),
    E(60, 'research', 'research-reader-notes', 'branch: the profile'), E(50, 'research', 'controller', 'delivered'), E(40, 'controller', 'fix2', 'fix #222'), E(30, 'fix2', 'controller', 'done'),
    E(25, 'controller', 'fix1', 'fix #223'), E(20, 'controller', 'oss', 'talk'), E(15, 'controller', 'monitor', 'fleet check'), E(10, 'controller', 'csb', 'sync'), E(5, 'controller', 'intake', 'videos')] }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json({ ...board, generated: new Date().toISOString() })
  if (u === '/api/health') return json({ up: true, sessions: 10, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json({ checks: [], registered: 1 })
  if (u === '/api/flow') return json(flow)
  if (u === '/api/chat') return json({ sig: 's1', found: true, messages: [], usage: {}, history: [], working: null })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const th = /[?&]theme=(\w+)/.exec(q.url), fl = /[?&]flow=1/.test(q.url)
    if (u === '/' && th) b = Buffer.from(String(b).replace('<head>', `<head><script>localStorage.setItem('csb', JSON.stringify({ state: { theme: '${th[1]}' }, version: 0 }))</script>`))
    if (u === '/' && fl) b = Buffer.from(String(b).replace('</body>', `<script>setTimeout(() => [...document.querySelectorAll('span')].find(e => e.textContent === 'Flow')?.click(), 1500)</script></body>`))
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const shots = [['table', '?theme=light', '#ws=head'], ['table-parent-asleep', '?theme=light', '#ws=slept'], ['flow', '?theme=light&flow=1', '#ws=head']]
if (process.env.OV_SERVE) srv.listen(PORT, '127.0.0.1', () => console.log('serving on ' + PORT))
else srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, qs, hash] of shots) {
    const png = path.join(OUT, 'board-225-' + name + '-' + TAG + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const rc = await new Promise(done => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1600,1000', '--virtual-time-budget=8000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/${qs}${hash}`], { stdio: 'ignore' })
      const t = setTimeout(() => c.kill(), 40000); c.on('exit', code => { clearTimeout(t); done(code) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = rc === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

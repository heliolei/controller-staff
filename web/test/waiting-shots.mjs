// #156 in the real page: node test/waiting-shots.mjs <outdir> [controller.md]. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7696 with a made-up board.json and stub /api/* (no tmux, no ttyd, no real session) and
// takes one headless Chrome screenshot (no window) per state of the sidebar's "Waiting for you" list: the controller on
// screen, a staff session on screen, no session on screen, nothing waiting, and the Home page's header. With a
// controller.md as second argument its pending_rulings items are shown instead of the built-in ones.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7696
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const day = n => { const d = new Date(Date.now() - n * 86400000); return String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
let ctl = [day(0) + ' · Delete the old release repo on GitHub? Suggest: delete (a local archive exists)', day(0) + ' · Rename the notes repo to `controller-staff-notes`? Suggest: rename',
  day(2) + ' · Look at the Mac board window (1 workspace, 3 cards) and say so']
if (process.argv[3]) { let on = false; ctl = []
  for (const l of fs.readFileSync(process.argv[3], 'utf8').split('\n')) { if (l.startsWith('## ')) on = l.includes('pending_rulings'); else if (on && l.trimStart().startsWith('- ')) ctl.push(l.trim().slice(2)) } }
const staff = [day(3) + ' · Ship **v0.1.128** with the `waiting` list as it is in the screenshots? Suggest: ship, then tune the wording', day(1) + ' · Keep the About block folded for every workspace?']
const line = (name, role, i, o = {}) => ({ name, status: 'idle', pid: 1000 + i, cwd: role === 'controller' ? '.' : role, role, target: 'W1:' + i + '.%' + i, terminal: true, registered: true,
  since: '11-14 09:00', last: '11-14 18:00', title: '', state: '', sid: 'sid-' + name, fresh: false, ...o })
const board = empty => ({ generated: new Date().toISOString(), errors: { swallowed: {}, skipped: {}, last_error: null }, workspaces: {
  W1: { root: '/Users/u/work/controller-staff', tmux: 'W1', shell: 'controller-staff', project: null, handoff: null, pending: empty ? [] : ctl,
    waiting: empty ? [] : [...ctl.map(text => ({ role: 'controller', text })), ...staff.map(text => ({ role: 'fix2', text }))],
    lines: [line('controller-staff', 'controller', 1), line('fix1-standby', 'fix1', 2, { status: 'busy' }), line('fix2-standby', 'fix2', 3), line('monitor-standby', 'monitor', 4)] } } })
const chat = { sig: 's1', found: true, messages: [{ role: 'user', text: 'what is waiting for me?' }, { role: 'assistant', text: 'See the list on the left.' }], usage: {}, history: [], working: null }

let empty = false
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board(empty))
  if (u === '/api/health') return json({ up: true, sessions: 4, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/chat') return json(chat)
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const T = i => encodeURIComponent('W1:' + i + '.%' + i)
const shots = [['controller', '#ws=W1&t=' + T(1), false], ['staff', '#ws=W1&t=' + T(3), false], ['none', '#ws=W1', false], ['empty', '#ws=W1&t=' + T(1), true], ['home', '', false]]
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, hash, e] of shots) {
    empty = e
    const png = path.join(OUT, 'board-waiting-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    // async spawn would do as well; the server must answer while Chrome runs, so the shot runs in a child node process
    const r = await new Promise(done => import('node:child_process').then(({ spawn }) => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1280,860', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/${hash}`], { stdio: 'ignore' })
      const t = setTimeout(() => c.kill(), 40000); c.on('exit', code => { clearTimeout(t); done(code) }) }))
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = r === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

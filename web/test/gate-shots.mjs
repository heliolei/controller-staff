// gate-new-session in the real page: node test/gate-shots.mjs <outdir> [--dist DIR] [--only a,b]. Not part of `npm test`
// (needs google-chrome). Serves a built front end (default this checkout's web/dist; --dist an older one, to compare two
// builds pixel by pixel) on 127.0.0.1:7693 with a made-up board.json, a stub desktop host (boardShell with a token) and
// stub /api/* answers: no tmux, no ttyd, no claude, nothing of the real board or the real sign-in is read. One headless
// Chrome screenshot (no window, 1280x900, animations off) per case:
//   in-home   signed in: + New session and Start controller as before (the case compared between two builds)
//   out-home  not signed in: + New session greyed with the Start controller sentence under it, Start controller greyed
//   out-dialog the page read "signed in", the user signed out meanwhile: the dialog's Start gets the server's refusal
//   out-wake  not signed in: an asleep line's Wake gets the server's refusal, said under its row
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url)), PORT = 7693
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const DIST = path.resolve(arg('--dist', path.join(HERE, '..', 'dist')))
const only = arg('--only', '') ? arg('--only').split(',') : null
const SENT = b => `Claude Code is not signed in: sign in first (run \`claude\` once in a terminal), then press ${b}.`   // csb/actions.py not_signed_in
const now = Math.floor(Date.now() / 1000), iso = new Date().toISOString()
const check = (id, ok, detail) => ({ id, ok, detail, fix: ok ? null : 'Run `claude` once in a terminal and sign in.' })
const setup = signed => ({ checks: [check('claude', signed, signed ? 'signed in' : 'installed · not signed in'), check('tmux', true, 'installed'), check('skill', true, 'v4.109')], registered: 2 })
const other = { root: '', tmux: '', shell: 'Other sessions', project: null, other: true, handoff: null, pending: [], waiting: [],
  lines: [{ name: 'ideas-misc', status: 'idle', pid: 1001, cwd: '/Users/user/notes', role: 'other', target: 'ideas-misc:1.%1', terminal: true, registered: true,
    since: '12-12 09:00', last: '12-12 10:00', title: '', state: '', sid: 'sid-ideas', fresh: false }] }
const fresh = { root: '/Users/user/projects/demo', tmux: '', shell: 'demo', project: null, lines: [], pending: [], waiting: [], handoff: null, branches: [], closed: [], can_sleep: true,
  asleep: [{ role: 'controller', cwd: '.', last: null, days: null, sid: null, title: '', state: '', keep_awake: false }] }
const ctl = { name: 'thesis', role: 'controller', parent: null, status: 'idle', pid: 2001, cwd: '.', target: 'thesis:1.%2', terminal: true, registered: true,
  since: '12-12 09:00', last: '12-12 10:00', title: '', state: '', sid: 's-ctl', card: null }
const thesis = { root: '/Users/user/thesis', tmux: 'thesis', shell: 'thesis', project: null, pending: [], waiting: [], handoff: null, branches: [], closed: [], can_sleep: true,
  lines: [ctl], asleep: [{ role: 'research', name: 'background-survey', parent: null, cwd: '_lines/research', last: now - 7200, days: 0, sid: 's-res',
    title: 'survey of related work', state: 'delivered', slept: now - 5400, by: 'auto', keep_awake: false }] }
const board = { workspaces: { demo: fresh, thesis, other }, errors: { swallowed: {}, skipped: {}, last_error: null }, head: null }
const SHELL = `window.boardShell={token:async()=>'stub',pick:async()=>({canceled:true})};`
const STILL = `addEventListener('DOMContentLoaded',()=>document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}'})));`
const click = (sel, ms) => `setTimeout(()=>document.querySelector(${JSON.stringify(sel)})?.click(),${ms});`
// [name, signed in per /api/setup, page script, hash]
const cases = [
  ['in-home', true, '', ''],
  ['out-home', false, '', ''],
  ['out-dialog', true, click('#new-sess', 1500) + click('#newsess-go', 2500), ''],
  ['out-wake', false, click('[data-wake="research"]', 2000), '#ws=thesis&t=' + encodeURIComponent('thesis:1.%2')],
]
let cur = cases[0]
const ACT = { 'new-session': () => ({ ran: false, verb: 'new-session', field: null, reason: SENT('+ New session') }),
  wake: b => ({ ran: false, verb: 'wake', role: b.role, reason: SENT('Wake') }) }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json({ ...board, generated: new Date().toISOString() })
  if (u === '/api/health') return json({ up: true, sessions: 2, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json(setup(cur[1]))
  if (u === '/api/new-session') return json({ dir: '/Users/user/notes', home: '/Users/user' })
  if (u === '/api/chat') return json({ sig: 's1', found: true, messages: [], usage: {}, history: [], working: null })
  if (u === '/api/act') { let s = ''; q.on('data', c => s += c); q.on('end', () => { const b = JSON.parse(s || '{}'); json((ACT[b.verb] || (() => ({})))(b)) }); return }
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ext = path.extname(f), ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[ext] || 'application/octet-stream'
    if (ext === '.html') b = Buffer.from(String(b).replace('<head>', '<head><script>' + SHELL + STILL + cur[2] + '</script>'))
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const c of cases) {
    if (only && !only.includes(c[0])) continue
    cur = c
    const png = path.join(OUT, c[0] + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const rc = await new Promise(done => { const p = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1280,900', '--virtual-time-budget=8000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/${c[3]}`], { stdio: 'ignore' })
      const t = setTimeout(() => p.kill(), 40000); p.on('exit', code => { clearTimeout(t); done(code) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = rc === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

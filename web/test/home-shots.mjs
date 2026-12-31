// home-always in the real page: node test/home-shots.mjs <outdir> [--dist DIR] [--board FILE] [--only a,b] [--still]. Not part of
// `npm test` (needs google-chrome). Serves a web/dist (default this checkout's; --dist another one, to compare an older
// build) on 127.0.0.1:7698 with stub /api/* and one headless Chrome screenshot (no window, 1920x1080) per case: the
// home page in each state of the machine's checks (Claude Code missing / not signed in / signed in, tmux, the workflow
// skills) with no workspace, with workspaces (--board: a board.json of a machine in use, default the repo's live one),
// and a workspace whose controller has never run; the New workspace dialog's preview and its end when Claude Code is
// not signed in (clicked by a script in the page, the folder dialog answered by a stand-in boardShell.pick). #237 #238 (w-*):
// the hint above the cards, never-started cards with long folders, the Install dialog's last step, the server going away.
// All names are invented except those in --board.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url)), PORT = 7698
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const DIST = path.resolve(arg('--dist', path.join(HERE, '..', 'dist')))
const used = JSON.parse(fs.readFileSync(arg('--board', path.join(HERE, '..', '..', 'board.json')), 'utf8'))
const only = arg('--only', '') ? arg('--only').split(',') : null
// --still: no animation (the spinner of a busy line turns between two runs), for a pixel comparison of two builds
const STILL = process.argv.includes('--still') ? `document.documentElement.appendChild(Object.assign(document.createElement('style'),{textContent:'*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}'}));` : ''

const now = Math.floor(Date.now() / 1000), iso = new Date().toISOString()
const check = (id, ok, detail, fix, install) => ({ id, ok, detail, fix: ok ? null : fix, ...(install ? { install } : {}) })
const CL = { yes: check('claude', true, 'signed in'), out: check('claude', false, 'installed · not signed in', 'Run `claude` once in a terminal and sign in.'),
  no: check('claude', false, 'not found', 'Install Claude Code and run `claude` once in a terminal to sign in.') }
const TM = { yes: check('tmux', true, 'installed'), no: check('tmux', false, 'not found', 'Install tmux (for example `sudo apt install tmux`).') }
const SK = { yes: check('skill', true, 'v4.109'), no: check('skill', false, 'not found', 'Not installed yet. This app carries the workflow skills and can install them into ~/.claude; you see the full list first.', 'v4.109') }
const setup = (c, t, s, registered) => ({ checks: [CL[c], TM[t], SK[s]], registered })
const empty = { generated: iso, workspaces: {}, head: null }
// a workspace registered a minute ago whose controller has never run (#179 card; asleep controller with no record)
const fresh = { generated: iso, head: null, workspaces: { demo: { root: '/Users/user/projects/demo', tmux: '', shell: 'demo', project: null, lines: [], pending: [], waiting: [], handoff: null, branches: [],
  asleep: [{ role: 'controller', cwd: '.', last: null, days: null, sid: null, title: '', state: '', keep_awake: false }], closed: [], can_sleep: true } } }
// #238: two never-started workspaces in folders too long for a card (the end of each must show), a fresh machine's health
const longWs = (n, root) => ({ root, tmux: '', shell: n, project: null, lines: [], pending: [], waiting: [], handoff: null, branches: [],
  asleep: [{ role: 'controller', cwd: '.', last: null, days: null, sid: null, title: '', state: '', keep_awake: false }], closed: [], can_sleep: true })
const two = { generated: iso, head: null, workspaces: { 'thesis-chapter-3': longWs('thesis-chapter-3', '/Users/someone-with-a-long-name/Documents/university/2026/thesis-chapter-3'),
  'lab-notes': longWs('lab-notes', '/Users/someone-with-a-long-name/Documents/university/2026/lab-notes') } }
const HEALTH = { up: true, sessions: 4, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null }
const FRESH = () => ({ up: false, tmux: 'installed', sessions: 0, outage: null, recent_errors: 0, last_error: null, ever_seen: false, live: null })
// #237: the server answers once (tmux missing / installed), then stops answering ('gone': the connection is dropped)
const thenGone = h => n => n === 0 ? h : 'gone'
const SHELL = `window.boardShell={token:async()=>'stub',pick:async()=>({pick:'stubticket0123456789',path:'/Users/user/projects/demo'})};`
const click = (sel, ms) => `setTimeout(()=>document.querySelector(${JSON.stringify(sel)})?.click(),${ms});`

// [name, board, setup, script run in the page after it loads (desktop window unless noShell), view]
const cases = [
  ['used-detail', used, setup('yes', 'yes', 'yes', 16), '', 'detail'],
  ['used-summary', used, setup('yes', 'yes', 'yes', 16), '', 'summary'],
  ['used-out', used, setup('out', 'yes', 'yes', 16), '', 'detail'],
  ['s1-nothing', empty, setup('no', 'no', 'no', 0), ''],
  ['s2-no-claude', empty, setup('no', 'yes', 'yes', 0), ''],
  ['s3-not-signed-in', empty, setup('out', 'yes', 'yes', 0), ''],
  ['s3-preview', empty, setup('out', 'yes', 'yes', 0), click('#start-go', 1500)],
  ['s3-created', empty, setup('out', 'yes', 'yes', 0), click('#start-go', 1500) + click('#newws-go', 3000)],
  ['s4-no-skills', empty, setup('yes', 'yes', 'no', 0), ''],
  ['s5-no-tmux', empty, setup('yes', 'no', 'yes', 0), ''],
  ['s6-all-ready', empty, setup('yes', 'yes', 'yes', 0), ''],
  ['s6-preview', empty, setup('yes', 'yes', 'yes', 0), click('#start-go', 1500)],
  ['s9-never-started-out', fresh, setup('out', 'yes', 'yes', 1), ''],
  ['s9-never-started-ready', fresh, setup('yes', 'yes', 'yes', 1), ''],
  ['s9-start-clicked', fresh, setup('yes', 'yes', 'yes', 1), click('#first-start-go', 1500)],
  ['s10-browser-tab', empty, setup('out', 'yes', 'yes', 0), '', 'detail', true],
  ['w-hint-one', fresh, setup('out', 'yes', 'yes', 1), '', 'detail', false, FRESH],
  ['w-hint-two-long-paths', two, setup('out', 'yes', 'yes', 2), '', 'detail', false, FRESH],
  ['w-install-done', empty, setup('out', 'yes', 'no', 0), click('#start-install', 1500) + click('#instsk-go', 3000)],
  ['w-server-down', empty, setup('yes', 'yes', 'yes', 0), '', 'detail', false, thenGone({ ...FRESH(), up: true })],
  ['w-server-down-seen', fresh, setup('yes', 'yes', 'yes', 1), '', 'detail', false, thenGone({ ...HEALTH, tmux: 'installed' })],
  ['w-server-down-no-tmux', empty, setup('yes', 'no', 'yes', 0), '', 'detail', false, thenGone({ ...FRESH(), tmux: 'missing' })],
]
let cur = cases[0], hn = 0
const ACT = {
  'create-workspace': b => b.apply ? { ran: true, verb: 'create-workspace', ok: true, apply: true, rc: 0, name: 'demo', root: '/Users/user/projects/demo' }
    : { ran: true, verb: 'create-workspace', ok: true, apply: false, rc: 0, name: 'demo', root: '/Users/user/projects/demo', dirs: ['_beacons', '_beacons/bin'], files: ['CLAUDE.md', '_beacons/controller.md'], links: ['boot-report', 'dispatch'], settings: 'create', kept: [] },
  'install-skills': b => b.apply ? { ran: true, verb: 'install-skills', ok: true, apply: true, rc: 0, target: '/Users/user/.claude' }
    : { ran: true, verb: 'install-skills', ok: true, apply: false, rc: 0, target: '/Users/user/.claude', adds: ['skills/controller-staff/SKILL.md', 'skills/boot/SKILL.md'], hooks: ['PreToolUse[Bash] guard'], settings: 'create' },
  'start-controller': () => ({ ran: true, verb: 'start-controller', name: 'demo', stage: 'started' }),
  wake: () => ({ ran: true, verb: 'wake', role: 'controller', mode: 'fresh', how: 'start-controller', stage: 'started', secs: 6, sent: true }),
}
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(cur[1])
  if (u === '/api/health') { const h = cur[6] ? cur[6](hn++) : HEALTH; if (h === 'gone') { q.socket.destroy(); return } return json(h) }
  if (u === '/api/setup') return json(cur[2])
  if (u === '/api/act') { let s = ''; q.on('data', d => s += d); q.on('end', () => { const b = JSON.parse(s || '{}'); json((ACT[b.verb] || (() => ({ ran: false, verb: b.verb, reason: 'stub' })))(b)) }); return }
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    if (ct === 'text/html') b = String(b).replace('<head>', `<head><script>localStorage.setItem('csb',JSON.stringify({state:{theme:'sepia',homeDensity:'auto',homeView:'${cur[4] || 'detail'}'},version:0}));${cur[5] ? '' : SHELL}addEventListener('load',()=>{${STILL}${cur[3]}})</script>`)
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const c of cases) {
    if (only && !only.includes(c[0])) continue
    cur = c; hn = 0
    const png = path.join(OUT, c[0] + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const code = await new Promise(done => { const p = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1920,1080', '--virtual-time-budget=' + (c[0].startsWith('w-server-down') ? 16000 : 8000) /* two missed 5 s polls */, '--screenshot=' + png, `http://127.0.0.1:${PORT}/`], { stdio: 'ignore' })
      const t = setTimeout(() => p.kill(), 40000); p.on('exit', x => { clearTimeout(t); done(x) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = code === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

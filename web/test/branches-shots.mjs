// #161 in the real page: node test/branches-shots.mjs <board.json> <outdir> [name-prefix: only those shots]. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7697 with the given board.json and stub /api/* (no tmux, no ttyd, no real session) and
// takes headless Chrome screenshots (no window) of the sidebar: a parent session with running and closed branches, a
// branch on screen, a workspace with folded closed branches and a branch of a branch, and the Home page (unchanged).
// The board.json: two workspaces, "thesis-notes" and "solver-dev", as head's fix2/smoke-b194/gen-board.py writes them.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7697, PERSIST = 0
const board0 = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), ONLY = process.argv[4] || ''
let board = board0
const OUT = path.resolve(process.argv[3] || '.'); fs.mkdirSync(OUT, { recursive: true })
const chat = { sig: 's1', found: true, messages: [{ role: 'user', text: 'a new topic: which licence for the open-source release?' }, { role: 'assistant', text: 'This is a new topic. A: branch a line for it (recommended). B: I note it in one sentence for later.' }], usage: {}, history: [], working: null }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json({ ...board, generated: new Date().toISOString() })
  if (u === '/api/health') return json({ up: true, sessions: 13, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/chat') return json(chat)
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    // ?theme=light: the page finds that theme in its store, as if the user had picked it
    // ?store=<json>: the page finds that in its store (a theme, folded sessions), as if the user had chosen it
    const th = /[?&]theme=(\w+)/.exec(q.url), st = /[?&]store=([^&#]+)/.exec(q.url)
    const state = st ? decodeURIComponent(st[1]) : th ? JSON.stringify({ theme: th[1] }) : ''
    if (u === '/' && state) b = Buffer.from(String(b).replace('<head>', `<head><script>localStorage.setItem('csb', JSON.stringify({ state: ${state}, version: ${PERSIST} }))</script>`))
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const T = (k, role) => { const l = board.workspaces[k].lines.find(x => x.role === role); return '#ws=' + k + '&t=' + encodeURIComponent(l.target) }
// B194 (the tree's connectors): a parent with running and closed branches, a branch of a branch on screen, folded closed
// branches, and the first one in the light theme
const shots = [['tree-1-open', T('thesis-notes', 'research')], ['tree-2-nested', T('solver-dev', 'fix1-flaky-test-tmux-version')],
  ['tree-3-folded', T('solver-dev', 'fix1')], ['tree-4-light', T('thesis-notes', 'research'), 'light'],
  // the fold (a shot: name, hash, theme, folded sessions, a change to the board): a folded session with two branches, one
  // running; the same with a branch that waits for the user; a workspace with one session folded, one open, a folded branch of a branch
  ['fold-1-collapsed', T('thesis-notes', 'controller'), '', ['thesis-notes/research'], b => { L(b, 'thesis-notes', 'research-oss-license').status = 'busy' }],
  ['fold-2-collapsed-waiting', T('thesis-notes', 'controller'), '', ['thesis-notes/research'], b => { L(b, 'thesis-notes', 'research-oss-license').status = 'busy'; L(b, 'thesis-notes', 'research-mac-vm').state = 'delivered 2026-11-17 12:40' }],
  ['fold-3-mixed', T('solver-dev', 'fix1'), '', ['solver-dev/controller', 'solver-dev/fix1-flaky-test'], b => { L(b, 'solver-dev', 'ctl-pricing').state = 'delivered 2026-11-17 12:40' }],
].filter(s => s[0].startsWith(ONLY))
const L = (b, k, role) => b.workspaces[k].lines.find(x => x.role === role)
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, hash, theme, folds, change] of shots) {
    board = structuredClone(board0); change?.(board)
    const qs = folds ? '?store=' + encodeURIComponent(JSON.stringify({ folds: Object.fromEntries(folds.map(f => [f, true])) })) : theme ? '?theme=' + theme : ''
    const png = path.join(OUT, 'board-b194-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const r = await new Promise(done => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1280,860', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/${qs}${hash}`], { stdio: 'ignore' })
      const t = setTimeout(() => c.kill(), 40000); c.on('exit', code => { clearTimeout(t); done(code) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = r === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

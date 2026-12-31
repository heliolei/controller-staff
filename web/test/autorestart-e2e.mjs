// #197 in the real page: node test/autorestart-e2e.mjs [outdir]. Not part of `npm test` (needs google-chrome, ~40 s).
// Serves web/dist on 127.0.0.1 (a port of its own) with a made-up board.json and a stub /api/restart, so no tmux, no ttyd and no real
// session is touched; opens one session tab in headless Chrome (no window). The stub plays the server's automatic
// restart (restart.py auto_sweep): "can restart, auto in N s" for 15 s, then "being restarted" (moving) while its job
// runs for 6 s, then the job is done and the session is on the new build. Expected: while behind, the bar warns
// ("Running X · installed Y" with "Restart on Y") and shows "auto in m:ss"; the page never posts a restart of its own;
// the cover shows while the job runs; the bar confirms "Restarted on <new build>", and once that passes it is empty:
// the session runs the installed build, so no tag, no button, no count (#147; before #147 it read "Claude <new build>").
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = +(process.env.PORT || 20000 + process.pid % 6000 * 2)   // B304: of its own, so these can run side by side; PORT + 1 (ttyd's) has no listener
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'csb-autorestart-e2e-'))
const T = 'W1:2.%2'
const line = (name, role, i) => ({ name, status: 'idle', pid: 1000 + i, cwd: '/w/W1/' + role, role, target: 'W1:' + i + '.%' + i, terminal: true, registered: true,
  since: '', last: '', title: '', state: '', sid: 'sid-' + name, fresh: false })
const board = { generated: new Date().toISOString(), errors: { swallowed: {}, skipped: {}, last_error: null }, workspaces: {
  W1: { root: '/w/W1', tmux: 'W1', shell: 'W1', project: null, pending: [], handoff: null, lines: [line('W1', 'controller', 1), line('fix-a', 'fix1', 2)] } } }

const driver = `(${async function () {
  const wait = ms => new Promise(r => setTimeout(r, ms)), q = s => document.querySelector(s)
  const send = o => fetch('/__sample', { method: 'POST', body: JSON.stringify(o) }).then(r => r.body?.cancel())
  for (let i = 0; i < 160 && !q('[data-sessions] [data-i="1"]'); i++) await wait(50)
  if (!q('[data-sessions] [data-i="1"]')) { send({ err: 'no sidebar row' }); return }
  q('[data-sessions] [data-i="1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  for (;;) { await wait(1000); const rs = q('#rs'); send({ rs: rs ? rs.textContent : null, veil: document.body.innerText.includes('Restarting fix-a') }) }
}})()`

const t0 = Date.now(), sec = () => (Date.now() - t0) / 1000
let posts = [], samples = [], phase = 'count', movedAt = null
const check = () => {
  if (phase === 'count' && sec() > 15) { phase = 'moving'; movedAt = sec() }
  if (phase === 'moving') return { ok: false, reason: 'being restarted', moving: '1002-1' }
  if (phase === 'done') return { version: '2.1.337', latest: '2.1.337', ok: false, reason: 'already on 2.1.337', scope: true }
  return { version: '2.1.335', latest: '2.1.337', ok: true, reason: '', scope: true, auto: Math.max(0, Math.round(120 - sec())) }
}
const job = () => { const done = movedAt != null && sec() - movedAt > 6; if (done) phase = 'done'
  return { done, log: ['typed /exit'], ...(done ? { result: { ok: true, version: '2.1.337', newpid: 2002, backup: '/x' }, newpid: 2002 } : {}) } }
const srv = http.createServer((q, r) => {
  const [u, qs] = q.url.split('?'), json = (o, c = 200) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/__sample') { let b = ''; q.on('data', d => b += d); q.on('end', () => { samples.push({ t: Math.round(sec()), phase, ...JSON.parse(b) }); json({}) }); return }
  if (u === '/board.json') return json(phase === 'done' ? { ...board, workspaces: { W1: { ...board.workspaces.W1, lines: [board.workspaces.W1.lines[0], { ...board.workspaces.W1.lines[1], pid: 2002 }] } } } : board)
  if (u === '/api/health') return json({ up: true, sessions: 2, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/restart' && q.method === 'POST') { q.resume(); posts.push(sec()); return json({ error: 'the page must not post' }, 409) }
  if (u === '/api/restart' && qs?.startsWith('job=')) return json(job())
  if (u === '/api/restart' && qs?.includes('target=' + encodeURIComponent(T))) return json(check())
  if (u === '/api/ready') return json({ ready: true })
  if (u === '/api/setup') return json({ checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 })   // #159: else the page shows setup
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(f.endsWith('index.html') ? String(b).replace('</body>', '<script>' + driver + '</script></body>') : b) })
})
srv.listen(PORT, '127.0.0.1', () => {
  const chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--user-data-dir=' + path.join(OUT, 'profile'), '--window-size=1400,900', `http://127.0.0.1:${PORT}/#ws=W1`], { stdio: 'ignore' })
  setTimeout(() => {
    chrome.kill(); srv.close()
    const last = samples.slice(-5)
    const res = [
      ["the bar showed \"auto in m:ss\" while counting", samples.some(s => s.phase === "count" && /auto in [12]:\d\d/.test(s.rs || ''))],
      ['while behind, the bar warned "Running 2.1.335 · installed 2.1.337" with "Restart on 2.1.337"', samples.some(s => s.phase === 'count' && /Running 2\.1\.335 · installed 2\.1\.337/.test(s.rs || '') && /Restart on 2\.1\.337/.test(s.rs || ''))],
      ['the page never posted a restart', posts.length === 0],
      ['the cover showed while the server\'s job ran', samples.some(s => s.phase === 'moving' && s.veil)],
      ['after the job the bar confirmed "Restarted on 2.1.337"', samples.some(s => s.phase === 'done' && /Restarted on 2\.1\.337/.test(s.rs || ''))],
      ['the cover is gone and, on the installed build, the bar has no tag, no button, no count (#147)', last.length > 0 && last.every(s => !s.veil && s.rs !== null && !/2\.1\.33|Claude|Restart|auto in|Running/.test(s.rs || ''))],
    ]
    let bad = 0; for (const [n, ok] of res) { if (!ok) bad++; console.log((ok ? '  ok   ' : '  FAIL ') + n) }
    fs.writeFileSync(path.join(OUT, 'samples.json'), JSON.stringify({ posts, samples }, null, 1))
    console.log(bad ? bad + ' check(s) failed' : 'all checks passed', '· details', path.join(OUT, 'samples.json'))
    process.exit(bad ? 1 : 0)
  }, +(process.env.E2E_MS || 45e3))
})

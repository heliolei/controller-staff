// #200 in the real page: node test/usage-shots.mjs <outdir> [board.json]. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7696 with the given board.json (default: the repo's live one, read once), a stub
// /api/limits per case, and takes one headless Chrome screenshot (no window, 1600x900) per case: the strip at the right
// end of a workspace's status bar (Overview and a session tab; Home has none), with the card opened by a pointer resting on the strip, in the states it can
// be in (fresh numbers, a provider rate limited with old numbers kept, sign-in expired, still loading, light theme).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url)), DIST = path.join(HERE, '..', 'dist'), PORT = 7696
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const board = JSON.parse(fs.readFileSync(process.argv[3] || path.join(HERE, '..', '..', 'board.json'), 'utf8'))
const ws = Object.keys(board.workspaces).find(k => k !== 'other') || ''
const tgt = (board.workspaces[ws]?.lines || []).find(l => l.target)?.target || ''   // a session tab: the bar under a terminal
const now = Math.floor(Date.now() / 1000), H = 3600
const w = (key, label, pct, resets) => ({ key, label, pct, resets_at: resets ? now + resets : null, severity: pct >= 90 ? 'over' : pct >= 80 ? 'warn' : 'ok' })
const claude = { id: 'claude', name: 'Claude', plan: 'Max 20x', windows: [w('wk', 'wk', 62.4, 13 * H + 52 * 60 + 30), w('wk:fable', 'Fable', 99.9, 13 * H + 53 * 60)], updated: now - 180, error: null, stale: false, source: 'api' }
const codex = { id: 'codex', name: 'Codex', plan: 'Free', windows: [w('30d', '30d', 0, 29 * 24 * H + 23 * H + 30 * 60)], updated: now - 180, error: null, stale: false, source: 'api' }
const LIMITS = {
  fresh: { providers: [claude, codex], refreshing: false },
  limited: { providers: [{ ...claude, windows: [w('wk', 'wk', 84, 13 * H), claude.windows[1]], updated: now - 40 * 60, error: 'rate limited, waiting', stale: true }, codex], refreshing: false },
  expired: { providers: [{ ...claude, windows: [w('wk', 'wk', 62, 13 * H)], error: 'sign-in expired: open Claude Code once', stale: false, updated: null, source: 'statusline' }], refreshing: false },
  loading: { providers: [{ ...claude, windows: [w('wk', 'wk', 62, 13 * H)], updated: null, source: 'statusline' }, { ...codex, windows: [], updated: null }], refreshing: true },
}
let cur = { limits: 'fresh', hash: '', theme: 'dark', hover: true }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board)
  if (u === '/api/limits') return json(LIMITS[cur.limits])
  if (u === '/api/health') return json({ up: true, sessions: 4, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json({ checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    // theme and route before the app starts; then a pointer resting on the strip (React's mouseenter comes from mouseover)
    if (ct === 'text/html') b = String(b).replace('<head>', `<head><script>localStorage.setItem('csb',JSON.stringify({state:{theme:'${cur.theme}'},version:0}));location.hash=${JSON.stringify(cur.hash)}
      ${cur.hover ? "setInterval(()=>{const s=document.getElementById('usage');if(s&&!document.getElementById('usage-card'))s.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))},300)" : ''}</script>`)
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const shots = [
  ['home-none', { limits: 'fresh', hash: '', theme: 'dark', hover: false }],
  ['workspace-strip', { limits: 'fresh', hash: '#ws=' + encodeURIComponent(ws), theme: 'dark', hover: false }],
  ['workspace-card', { limits: 'fresh', hash: '#ws=' + encodeURIComponent(ws), theme: 'dark', hover: true }],
  ['session-card', { limits: 'fresh', hash: '#ws=' + encodeURIComponent(ws) + '&t=' + encodeURIComponent(tgt), theme: 'light', hover: true }],
  ['limited-card', { limits: 'limited', hash: '#ws=' + encodeURIComponent(ws), theme: 'dark', hover: true }],
  ['expired-card', { limits: 'expired', hash: '#ws=' + encodeURIComponent(ws), theme: 'dark', hover: true }],
  ['loading-card', { limits: 'loading', hash: '#ws=' + encodeURIComponent(ws), theme: 'dark', hover: true }],
  ['light-card', { limits: 'fresh', hash: '#ws=' + encodeURIComponent(ws), theme: 'light', hover: true }],
]
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, c] of shots) {
    cur = c
    const png = path.join(OUT, 'usage-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const code = await new Promise(done => { const ch = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1600,900', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/`], { stdio: 'ignore' })
      const t = setTimeout(() => ch.kill(), 40000); ch.on('exit', x => { clearTimeout(t); done(x) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = code === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

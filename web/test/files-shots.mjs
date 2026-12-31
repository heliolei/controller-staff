// #204 in the real page: node test/files-shots.mjs <outdir> [board.json]. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7695 with the given board.json (default: the repo's live one, read once) and a stand-in
// /api/ls that lists the real directories one level, hidden entries left out (read only, like the server's), and takes
// one headless Chrome screenshot (no window, 1600x900) per case: the Files panel open on Overview (workspace root, a
// folder opened), on a session tab sorted newest first, under the Electron host's window buttons, and closed (the open
// button at the right end of the tab row).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url)), DIST = path.join(HERE, '..', 'dist'), PORT = 7695
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const board = JSON.parse(fs.readFileSync(process.argv[3] || path.join(HERE, '..', '..', 'board.json'), 'utf8'))
const ws = process.env.WS || Object.keys(board.workspaces).find(k => k !== 'other' && board.workspaces[k].lines.some(l => l.cwd !== '.' && l.target)) || ''
const W = board.workspaces[ws], staff = W.lines.find(l => l.cwd !== '.' && l.target)
function ls(q) {
  const base = q.get('root') === '1' ? W.root : path.join(W.root, W.lines.find(l => String(l.pid) === q.get('pid'))?.cwd || '.')
  const dir = path.join(base, q.get('path') || '')
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter(e => !e.name.startsWith('.')).slice(0, 1000).map(e => {
    let st; try { st = fs.statSync(path.join(dir, e.name)) } catch { st = fs.lstatSync(path.join(dir, e.name)) }
    return { n: e.name, d: st.isDirectory(), s: st.isDirectory() ? 0 : st.size, m: Math.floor(st.mtimeMs / 1000), l: e.isSymbolicLink() } })
  return { dir, entries, truncated: false, max: 1000 }
}
let cur = {}
const srv = http.createServer((q, r) => {
  const url = new URL(q.url, 'http://x'), u = url.pathname, json = (o, c = 200) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board)
  if (u === '/api/ls') { try { return json(ls(url.searchParams)) } catch (e) { return json({ error: 'gone' }, 404) } }
  if (u === '/api/limits') return json({ providers: [], refreshing: false })
  if (u === '/api/setup') return json({ checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 })
  if (u === '/api/health') return json({ up: true, sessions: 4, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    if (ct === 'text/html') b = String(b).replace('<head>', `<head><script>
      ${cur.shell ? "window.boardShell={host:'electron',maximized:false,move(){},maximize(){},minimize(){},close(){}};" : ''}
      localStorage.setItem('csb',JSON.stringify({state:{theme:'${cur.theme}',files:${cur.files},filesSort:'${cur.sort || 'name'}'},version:0}));location.hash=${JSON.stringify(cur.hash)}
      ${cur.open ? `setInterval(()=>{const r=document.querySelector('#files .fr[data-rel="${cur.open}"]');if(r&&!r.dataset.done){r.dataset.done=1;r.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))}},300)` : ''}</script>`)
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const H = '#ws=' + encodeURIComponent(ws)
const shots = [
  ['overview-root', { theme: 'dark', files: true, hash: H, open: fs.existsSync(path.join(W.root, 'notes')) ? 'notes' : '' }],
  ['session-newest', { theme: 'light', files: true, sort: 'mtime', hash: H + '&t=' + encodeURIComponent(staff?.target || '') }],
  ['electron-buttons', { theme: 'dark', files: true, shell: true, hash: H }],
  ['closed', { theme: 'dark', files: false, shell: true, hash: H }],
]
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, c] of shots) {
    cur = c
    const png = path.join(OUT, 'files-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const code = await new Promise(done => { const ch = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1600,900', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/`], { stdio: 'ignore' })
      const t = setTimeout(() => ch.kill(), 40000); ch.on('exit', x => { clearTimeout(t); done(x) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = code === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

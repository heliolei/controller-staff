// #221 in the real page: node test/family-shots.mjs <outdir>. Not part of `npm test` (needs google-chrome).
// Serves a built front end (CSB_DIST, default web/dist) on 127.0.0.1:7698 with a made-up board.json and stub /api/*
// (no tmux, no ttyd, no real session; nothing of the real board is read or written) and takes headless Chrome
// screenshots of the sidebar: a family whose parent is asleep and its branches awake (a research line with two
// branches), parent and branches asleep, parent awake with its branches asleep, and an asleep line with no family.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = process.env.CSB_DIST || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = 7698
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const now = Math.floor(Date.now() / 1000)
const line = (name, role, parent = null, status = 'idle') => ({ name, role, parent, status, pid: 1000 + name.length, cwd: '_lines/' + role, target: 'fam:' + role + '.%1', terminal: true,
  registered: true, since: '12-09 20:00', last: '12-09 22:00', title: 'work of ' + role, state: 'assigned', sid: 's-' + role, card: null })
const zz = (role, name, parent = null, by = 'auto', state = 'delivered') => ({ role, name, parent, cwd: '_lines/' + role, last: now - 7200, days: 0, sid: 's-' + role,
  title: 'last order of ' + role, state, slept: now - 5400, by, keep_awake: false })
const ws = { root: '/w/fam', tmux: 'fam', shell: 'fam', project: null, pending: [], waiting: [], handoff: null, can_sleep: true,
  lines: [line('fam', 'controller'), line('fix1-standby', 'fix1'), line('figure-4-colors-from-research', 'research-figure-4-colors', 'research'),
    line('reader-notes-from-research', 'research-reader-notes', 'research'), line('fam-parent', 'line1'), line('pipeline-intake', 'intake')],
  branches: [{ parent: 'research', role: 'research-figure-4-colors', date: '2026-12-02', stopped: 'the A B C question to the user', closed: null, result: null },
    { parent: 'research', role: 'research-reader-notes', date: '2026-11-17', stopped: 'intro page waits for a choice', closed: null, result: null }],
  asleep: [zz('research', 'background-survey'), zz('line1-a', 'a-from-line1', 'line1', 'manual'), zz('line1-b', 'b-from-line1', 'line1', 'manual'),
    zz('line9', 'nine-parent', null, 'manual'), zz('line9-x', 'x-from-line9', 'line9', 'manual', 'assigned'), zz('oss', 'api-reference-pass')] }
const board = { generated: '', workspaces: { fam: ws }, errors: {} }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json({ ...board, generated: new Date().toISOString() })
  if (u === '/api/health') return json({ up: true, sessions: 6, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/setup') return json({ checks: [], registered: 1 })
  if (u === '/api/chat') return json({ sig: 's1', found: true, messages: [], usage: {}, history: [], working: null })
  if (u === '/api/act' && process.env.FAM_SERVE) {   // the family Sleep dialogs, by hand: line-sleep v4.99's answers for a parent with two awake branches
    let body = ''; q.on('data', c => body += c); q.on('end', () => { const a = JSON.parse(body || '{}'), kin = [['line1-a', 'a-from-line1'], ['line1-b', 'b-from-line1']]
      const row = (role, name, result, extra = {}) => ({ role, name, pid: 1, result, reason: '', why: '', code: 0, warnings: [], warn_codes: [], ...extra })
      if (a.step === 'preview') return json({ ran: true, verb: 'sleep', role: a.role, step: a.step, rc: 20, ok: false, dry_run: true, results: [
        row(a.role, 'fam-parent', 'confirm', { why: 'branches-awake', code: 20, reason: '要确认:连同 2 条附属线一起睡:line1-a(a-from-line1)、line1-b(b-from-line1)',
          warnings: ['连同 2 条附属线一起睡:line1-a(a-from-line1)、line1-b(b-from-line1)(附属线先睡,line1 最后)', 'line1-a:工单未交付(state=assigned:fam-smoke a),总控在等它回报'], warn_codes: ['branches-awake', 'order-open'] }),
        ...kin.map(([r, n]) => row(r, n, 'would-sleep'))] })
      return json({ ran: true, verb: 'sleep', role: a.role, step: a.step, rc: 22, ok: false, dry_run: false, results: [
        row(a.role, 'fam-parent', 'refused', { why: 'family-blocked', code: 22, reason: '一家子里有睡不了的,整组都不睡(line1-b:输入框有没发出的草稿)' }),
        row('line1-a', 'a-from-line1', 'skipped', { why: 'family-blocked', code: 22, reason: '一家子里有睡不了的,随整组不睡' }),
        row('line1-b', 'b-from-line1', 'refused', { why: 'draft', code: 9, reason: '输入框有没发出的草稿(或画面里没有输入框):❯ 草稿没发' })] }) }); return }
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const th = /[?&]theme=(\w+)/.exec(q.url)
    if (u === '/' && th) b = Buffer.from(String(b).replace('<head>', `<head><script>localStorage.setItem('csb', JSON.stringify({ state: { theme: '${th[1]}' }, version: 0 }))</script>`))
    if (u === '/' && process.env.FAM_SERVE) b = Buffer.from(String(b).replace('<head>', '<head><script>window.boardShell = { token: async () => "t" }</script>'))   // the desktop shell's token, so Sleep asks the stub
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
const shots = [['family-dark', '#ws=fam&t=' + encodeURIComponent('fam:fix1.%1'), ''], ['family-light', '#ws=fam&t=' + encodeURIComponent('fam:fix1.%1'), 'light']]
if (process.env.FAM_SERVE) srv.listen(PORT, '127.0.0.1', () => console.log('serving on ' + PORT))   // look at it by hand / with a debugger
else srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, hash, theme] of shots) {
    const png = path.join(OUT, 'board-221-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const rc = await new Promise(done => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=1280,900', '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/${theme ? '?theme=' + theme : ''}${hash}`], { stdio: 'ignore' })
      const t = setTimeout(() => c.kill(), 40000); c.on('exit', code => { clearTimeout(t); done(code) }) })
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = rc === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

// #168 in the real page: node test/exited-e2e.mjs [outdir]. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1 (a port of its own) with a made-up board.json and stub /api/* (no tmux, no ttyd: PORT + 1 has no listener,
// no real session is touched), in headless Chrome (no window). /api/health starts naming a line's pid in `exited`, as
// the server does once that claude process ends; /__round then writes a collector round that no longer lists the line
// and lists its role closed (#214), and moves /api/health's `live.at` on so the page fetches it (#212).
// What the page must do, as of #212 / #215 / #216:
//   1 the shown role session ends         -> its sidebar row goes at once (#168); its tab stays, on screen, unmarked (#215)
//   2 one board round lists it closed     -> still unmarked: one round is not enough (#216)
//   3 a second round lists it closed      -> the tab says "… session ended at …" with Start it again and Close tab (#212, #214)
//   4 a hidden role session ends          -> its tab stays, the tab on screen stays on screen
//   5 a hidden session with no role ends  -> its tab closes (#50), the tab on screen stays on screen
// (Before #212 a role session's tab closed at once, and steps 1 and 4 asserted that.) Exit 0 = every step passed.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = +(process.env.PORT || 20000 + process.pid % 6000 * 2)   // B304: of its own, so these can run side by side; PORT + 1 (ttyd's) has no listener
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'csb-exited-e2e-'))
const line = (name, role, i) => ({ name, status: 'busy', pid: 1000 + i, cwd: '/w/W1/' + (role || 'scratch'), role, target: 'W1:' + i + '.%' + i, terminal: true, registered: true,
  since: '', last: '', title: '', state: '', sid: 'sid-' + name, fresh: false })
// /api/setup as the server answers it on a ready machine: three checks passed, a workspace registered (#159)
const setup = { checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 }
const lines = [line('W1', 'controller', 1), line('tencent-ai-article', 'research', 2), line('reader-notes', 'research2', 3), line('scratch', null, 4)]
const board = { generated: new Date().toISOString(), errors: { swallowed: {}, skipped: {}, last_error: null }, workspaces: {
  W1: { root: '/w/W1', tmux: 'W1', shell: 'W1', project: null, pending: [], handoff: null, lines: [...lines], closed: [] } } }
const exited = new Set()
let liveAt = 1, boardGets = 0, round = 0

const driver = `(${async function () {
  const wait = ms => new Promise(r => setTimeout(r, ms)), q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)]
  const T = { ctl: 'W1:1.%1', a: 'W1:2.%2', b: 'W1:3.%3', c: 'W1:4.%4' }
  const tabs = () => qa('#tabs [data-t]').map(x => x.dataset.t).filter(Boolean), on = () => q('#tabs .tab.on')?.dataset.t
  const side = name => qa('[data-sessions] *').some(x => x.children.length === 0 && x.textContent.trim() === name)
  const until = async (f, ms = 4000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await f()) return true; await wait(50) } return false }
  const row = t => { const r = q('[data-sessions] [data-i="' + Object.values(T).indexOf(t) + '"]'); if (!r) throw 'no sidebar row ' + t; return r }
  const click = (el, o = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...o }))
  const ended = () => q('[data-ended="research"]'), endedText = () => ended()?.textContent || ''
  const gets = async () => (await (await fetch('/__gets')).json()).gets
  // one collector round on the stub server, then wait until the page has fetched board.json after it
  const nextRound = async () => { const n = (await (await fetch('/__round')).json()).gets; return until(async () => await gets() > n, 12000) }
  const out = []
  try {
    if (!await until(() => q('[data-sessions] [data-i="3"]'), 8000)) throw 'page did not come up'
    click(row(T.ctl)); await wait(300)
    for (const t of [T.a, T.b, T.c]) { click(row(t), { ctrlKey: true }); await wait(300) }
    click(q('#tabs [data-t="' + T.a + '"]')); await wait(300)
    out.push({ name: 'setup: four tabs, tencent-ai-article on screen', ok: tabs().length === 4 && on() === T.a, tabs: tabs(), on: on() })
    await fetch('/__exit?pid=1002'); const t0 = Date.now()
    const rowGone = await until(() => !side('tencent-ai-article'), 12000); await wait(500)
    out.push({ name: '1 the shown role session ends: sidebar row gone, its tab kept on screen, not yet marked ended',
      ok: rowGone && tabs().includes(T.a) && on() === T.a && !ended() && side('reader-notes'),
      secs: (Date.now() - t0) / 1000, tabs: tabs(), on: on(), sidebar: side('tencent-ai-article'), ended: !!ended() })
    const r1 = await nextRound(); await wait(500)
    out.push({ name: '2 one board round lists it closed: the tab is still not marked ended', ok: r1 && tabs().includes(T.a) && on() === T.a && !ended(),
      fetched: r1, tabs: tabs(), on: on(), ended: !!ended() })
    const r2 = await nextRound(); const t2 = Date.now(), marked = await until(() => ended(), 4000)
    out.push({ name: '3 a second round lists it closed: the tab says the session ended, with Start it again and Close tab, still on screen',
      ok: r2 && marked && on() === T.a && /session ended at/.test(endedText()) && !!q('[data-ended-wake="research"][data-ended-kind="closed"]') && !!q('[data-ended-close]'),
      fetched: r2, secs: (Date.now() - t2) / 1000, on: on(), text: endedText() })
    click(q('#tabs [data-t="' + T.ctl + '"]')); await wait(300)
    await fetch('/__exit?pid=1003'); const t3 = Date.now()
    const row3 = await until(() => !side('reader-notes'), 12000); await wait(500)
    out.push({ name: '4 a hidden role session ends: its tab kept, the controller stays on screen', ok: row3 && tabs().includes(T.b) && on() === T.ctl,
      secs: (Date.now() - t3) / 1000, tabs: tabs(), on: on() })
    await fetch('/__exit?pid=1004'); const t4 = Date.now()
    const gone = await until(() => !tabs().includes(T.c), 12000)
    out.push({ name: '5 a hidden session with no role ends: its tab closed, the controller stays on screen', ok: gone && on() === T.ctl && !side('scratch'),
      secs: (Date.now() - t4) / 1000, tabs: tabs(), on: on() })
  } catch (e) { out.push({ name: 'driver', ok: false, err: String(e) }) }
  fetch('/__result', { method: 'POST', body: JSON.stringify(out) })
}})()`

let chrome
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/__result') { let b = ''; q.on('data', d => b += d); q.on('end', () => { json({}); finish(JSON.parse(b || '[]')) }); return }
  if (u === '/__exit') { exited.add(+new URL(q.url, 'http://x').searchParams.get('pid')); return json({}) }
  if (u === '/__round') {   // a collector round: the ended research line is no longer listed, its role is closed (order done)
    round++; const w = board.workspaces.W1; w.lines = lines.filter(l => l.pid !== 1002)
    w.closed = [{ role: 'research', cwd: '/w/W1/research', last: null, title: 'tencent-ai-article', state: 'delivered 2026-12-12' }]
    board.generated = new Date(Date.now() + round * 1000).toISOString(); liveAt++; return json({ gets: boardGets })
  }
  if (u === '/__gets') return json({ gets: boardGets })
  if (u === '/board.json') { boardGets++; return json(board) }
  if (u === '/api/setup') return json(setup)   // #159: the start page needs its checks, as the server always sends them
  if (u === '/api/health') return json({ up: true, sessions: 4, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: { at: liveAt, lines: {} }, exited: [...exited] })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(f.endsWith('index.html') ? String(b).replace('</body>', '<script>' + driver + '</script></body>') : b) })
})
function finish(steps) {
  const bad = steps.filter(s => !s.ok).length
  for (const s of steps) console.log((s.ok ? '  ok   ' : '  FAIL ') + s.name + (s.secs != null ? ' (' + s.secs + ' s)' : '') + (s.ok ? '' : '  ' + JSON.stringify(s)))
  fs.writeFileSync(path.join(OUT, 'steps.json'), JSON.stringify(steps, null, 1))
  console.log(bad ? bad + ' step(s) failed' : 'all steps passed', '· details', path.join(OUT, 'steps.json'))
  chrome?.kill(); srv.close(); setTimeout(() => process.exit(bad ? 1 : 0), 200)
}
srv.listen(PORT, '127.0.0.1', () => {
  chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--user-data-dir=' + path.join(OUT, 'profile'), '--window-size=1400,900', `http://127.0.0.1:${PORT}/#ws=W1`], { stdio: 'ignore' })
  setTimeout(() => { console.log('timeout: no result from the page'); chrome.kill(); process.exit(2) }, 90000).unref()
})

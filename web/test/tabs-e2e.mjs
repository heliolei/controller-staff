// #153 in the real page: node test/tabs-e2e.mjs [outdir]. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1 (a port of its own) with a made-up board.json and stub answers for /api/*, so no tmux, no ttyd (PORT + 1
// has no listener) and no real session is touched; opens it in headless Chrome (no window), where a script added to the
// page clicks through every way of opening a session and reports the tab count after each step. Exit 0 = all passed.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = +(process.env.PORT || 20000 + process.pid % 6000 * 2)   // B304: of its own, so these can run side by side; PORT + 1 (ttyd's) has no listener
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'csb-tabs-e2e-'))
const line = (name, role, ws, i, o = {}) => ({ name, status: 'idle', pid: 1000 + i, cwd: '/w/' + ws + '/' + role, role, target: ws + ':' + i + '.%' + i, terminal: true, registered: true,
  since: '', last: '', title: '', state: '', sid: 'sid-' + name, fresh: false, ...o })
const wait = { ts: Math.floor(Date.now() / 1000) + 3600, src: 'stop', text: 'done' }   // a reply waiting: makes the Home card row clickable
// /api/setup as the server answers it on a ready machine: three checks passed, a workspace registered (#159)
const setup = { checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 }
const board = { generated: new Date().toISOString(), errors: { swallowed: {}, skipped: {}, last_error: null }, workspaces: {
  W1: { root: '/w/W1', tmux: 'W1', shell: 'W1', project: null, pending: [], handoff: null,
    lines: [line('W1', 'controller', 'W1', 1), line('fix-a', 'fix1', 'W1', 2), line('fix-b', 'fix2', 'W1', 3, { wait }), line('mon-c', 'monitor', 'W1', 4, { wait }), line('res-d', 'research', 'W1', 5)] },
  W2: { root: '/w/W2', tmux: 'W2', shell: 'W2', project: null, pending: [], handoff: null, lines: [line('W2', 'controller', 'W2', 11), line('work-x', 'work', 'W2', 12)] } } }
const chat = { sig: 's1', found: true, messages: [{ role: 'user', text: 'who is free?' }, { role: 'assistant', text: 'Go to fix-a first, then mon-c, then res-d.' }], usage: {}, history: [], working: null }

// runs in the page; one stage per load, the stage kept in sessionStorage
const driver = `(${async function () {
  const wait = ms => new Promise(r => setTimeout(r, ms)), q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)]
  const tabs = () => qa('#tabs [data-t]').map(x => x.dataset.t).filter(Boolean), steps = JSON.parse(sessionStorage.getItem('e2e') || '[]')
  const T = { ctl: 'W1:1.%1', a: 'W1:2.%2', b: 'W1:3.%3', c: 'W1:4.%4', d: 'W1:5.%5' }
  const until = async (f, ms = 4000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (f()) return true; await wait(50) } return false }
  const step = async (name, kind, f) => { const before = tabs(); let err = null; try { await f() } catch (e) { err = String(e) } await wait(400)
    steps.push({ name, kind, before: before.length, after: tabs().length, ctl: tabs().includes(T.ctl), tabs: tabs(), err }); sessionStorage.setItem('e2e', JSON.stringify(steps)) }
  const row = t => { const r = q('[data-sessions] [data-i="' + Object.values(T).indexOf(t) + '"]'); if (!r) throw 'no sidebar row ' + t; return r }
  const click = (el, o = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...o }))
  const menu = async (el, label, o = {}) => { const b = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 5, clientY: b.top + 5 }))
    if (!await until(() => q('#cmenu'))) throw 'no menu'
    const it = qa('#cmenu div').find(x => x.textContent.trim().startsWith(label)); if (!it) throw 'no item ' + label; click(it, o) }
  const done = () => fetch('/__result', { method: 'POST', body: sessionStorage.getItem('e2e') })
  try {
    if (!await until(() => q('[data-sessions] [data-i="4"]'), 8000)) throw 'page did not come up'
    if (!sessionStorage.getItem('stage')) {
      sessionStorage.setItem('stage', '1')
      await step('setup: controller', 'setup', async () => click(row(T.ctl)))
      await step('setup: first staff session, Ctrl (controller on screen)', 'setup', async () => click(row(T.a), { ctrlKey: true }))
      await step('sidebar click', 'plain', async () => click(row(T.b)))
      await step('sidebar Ctrl+click', 'ctrl', async () => click(row(T.c), { ctrlKey: true }))
      await step('reset: close extra tab', 'setup', async () => menu(q('#tabs [data-t="' + T.c + '"]'), 'Close tab'))
      await step('4 Open as (context menu, Open in Chat)', 'plain', async () => menu(row(T.d), 'Open in Chat'))
      await step('4 Open as, Ctrl held', 'ctrl', async () => menu(row(T.a), 'Open in Terminal', { ctrlKey: true }))
      await step('reset: close extra tab', 'setup', async () => menu(q('#tabs [data-t="' + T.a + '"]'), 'Close tab'))
      await step('2 notification (#ws=W1&t=… from outside)', 'plain', async () => { location.hash = '#ws=W1&t=' + encodeURIComponent(T.b) })
      await step('setup: controller tab as chat', 'setup', async () => menu(row(T.ctl), 'Open in Chat'))
      await step('1 session name in a reply (chat)', 'plain', async () => { if (!await until(() => q('span.sess'))) throw 'no session link'; click(qa('span.sess').find(x => x.textContent === 'fix-a')) })
      await step('setup: back to the controller chat', 'setup', async () => click(row(T.ctl)))
      await step('1 session name in a reply, Ctrl+click', 'ctrl', async () => { if (!await until(() => q('span.sess'))) throw 'no session link'; click(qa('span.sess').find(x => x.textContent === 'mon-c'), { ctrlKey: true }) })
      await step('setup: one more with Ctrl (4 tabs saved for W1)', 'setup', async () => click(row(T.d), { ctrlKey: true }))
      // 3: leave for W2, come back to a W1 session that has no tab: the saved tabs are restored first, then it opens
      await step('setup: to workspace W2', 'leave', async () => { location.hash = '#ws=W2' })
      await step('3 jump from another workspace (hash route with a pending session)', 'cross', async () => { location.hash = '#ws=W1&t=' + encodeURIComponent(T.b) })
      await step('setup: three tabs again before the reload', 'setup', async () => { click(row(T.c), { ctrlKey: true }); await wait(300); click(row(T.d), { ctrlKey: true }) })
      // #154: an unsent draft in the staff tab's Chat box keeps the tab
      const box = t => q('[data-t="' + t + '"] textarea'), type = (el, v) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
      for (const x of tabs().filter(x => x !== T.ctl && x !== T.b)) await step('reset: close extra tab', 'setup', async () => menu(q('#tabs [data-t="' + x + '"]'), 'Close tab'))
      await step('setup: staff tab fix-b as chat, a draft typed and not sent', 'setup', async () => { await menu(row(T.b), 'Open in Chat'); if (!await until(() => box(T.b))) throw 'no chat box'; type(box(T.b), 'half a sentence') })
      await step('154 draft in the staff tab, sidebar click on another session', 'draft', async () => click(row(T.c)))
      await step('154 back on the first tab the draft is still there', 'draftkept', async () => { click(q('#tabs [data-t="' + T.b + '"]')); await wait(200); if (box(T.b)?.value !== 'half a sentence') throw 'draft is ' + JSON.stringify(box(T.b)?.value) })
      await step('reset: close extra tab', 'setup', async () => menu(q('#tabs [data-t="' + T.c + '"]'), 'Close tab'))
      await step('setup: the draft replaced by blanks only', 'setup', async () => { click(q('#tabs [data-t="' + T.b + '"]')); await wait(200); type(box(T.b), '  \n ') })
      await step('154 only whitespace in the box: the tab is taken over', 'plain', async () => click(row(T.c)))
      await step('setup: three tabs again before the reload', 'setup', async () => { click(row(T.a), { ctrlKey: true }); await wait(300); click(row(T.d), { ctrlKey: true }) })
      location.reload(); return
    }
    await wait(600)
    await step('5 reload restores', 'restore', async () => {})
    // 3 again through the Home card, if its rows can be clicked in this fixture
    await step('setup: Home', 'leave', async () => { location.hash = '' })
    const ln = qa('#cards .ln').find(x => x.textContent.includes('fix-b') && x.classList.contains('cursor-pointer'))
    if (ln) { await step('3 Home card row', 'cross', async () => click(ln)); await step('setup: Home', 'leave', async () => { location.hash = '' })
      const l2 = qa('#cards .ln').find(x => x.textContent.includes('mon-c') && x.classList.contains('cursor-pointer'))
      if (l2) await step('3 Home card row, Ctrl+click', 'crossctrl', async () => click(l2, { ctrlKey: true })) }
    else steps.push({ name: '3 Home card row', kind: 'skipped', err: 'no clickable row in the fixture' }), sessionStorage.setItem('e2e', JSON.stringify(steps))
  } catch (e) { steps.push({ name: 'driver', kind: 'fatal', err: String(e) }); sessionStorage.setItem('e2e', JSON.stringify(steps)) }
  done()
}})()`

let chrome
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/__result') { let b = ''; q.on('data', d => b += d); q.on('end', () => { json({}); finish(JSON.parse(b || '[]')) }); return }
  if (u === '/board.json') return json(board)
  if (u === '/api/health') return json({ up: true, sessions: 7, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/chat') return json(chat)
  if (u === '/api/setup') return json(setup)   // #159: the start page needs its checks, as the server always sends them
  if (u === '/api/restart') return json({})
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    r.writeHead(200, { 'Content-Type': ct }); r.end(f.endsWith('index.html') ? String(b).replace('</body>', '<script>' + driver + '</script></body>') : b) })
})
function finish(steps) {
  let bad = 0
  for (const s of steps) {
    const ok = s.err ? s.kind === 'skipped' : s.kind === 'plain' ? s.after <= 2 && s.after <= Math.max(s.before, 2) && s.ctl : s.kind === 'ctrl' ? s.after === s.before + 1 && s.ctl
      : s.kind === 'draft' ? s.after === s.before + 1 && s.ctl : s.kind === 'draftkept' ? !s.err && s.after === s.before
      : s.kind === 'cross' || s.kind === 'restore' ? s.after <= 2 && s.ctl : s.kind === 'crossctrl' ? s.after === 3 && s.ctl : s.kind !== 'fatal'
    if (!ok) bad++
    console.log((s.kind === 'setup' || s.kind === 'leave' ? '  ·   ' : s.kind === 'skipped' ? '  skip' : ok ? '  ok  ' : '  FAIL') + ' ' + s.name + (s.kind === 'skipped' ? '' : ': tabs ' + s.before + ' → ' + s.after + (s.ctl ? ', controller tab present' : '')) + (s.err ? '  [' + s.err + ']' : ''))
  }
  fs.writeFileSync(path.join(OUT, 'steps.json'), JSON.stringify(steps, null, 1))
  console.log(bad ? bad + ' step(s) failed' : 'all checked steps passed', '· details', path.join(OUT, 'steps.json'))
  chrome?.kill(); srv.close(); setTimeout(() => process.exit(bad ? 1 : 0), 200)
}
srv.listen(PORT, '127.0.0.1', () => {
  chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--user-data-dir=' + path.join(OUT, 'profile'), '--window-size=1400,900', `http://127.0.0.1:${PORT}/#ws=W1`], { stdio: 'ignore' })
  setTimeout(() => { console.log('timeout: no result from the page'); chrome.kill(); process.exit(2) }, 60000).unref()
})

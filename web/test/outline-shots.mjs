// #190 / #205 in the real page: node test/outline-shots.mjs <outdir>. Not part of `npm test` (needs google-chrome).
// Serves web/dist on 127.0.0.1:7697 with a made-up board.json, a made-up Chat transcript and stub /api/* (no tmux, no
// real session, no real transcript) and takes headless Chrome screenshots (no window). #205: the outline is a page of the
// right sidebar: Chat + Outline (every prompt with its answer's first line; again with "starred only" on), Chat + Files,
// the terminal + Outline (no ▸; the terminal frame is blank here, no ttyd), a row clicked there (the tab turns to Chat
// at that prompt), and the sidebar closed.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), PORT = +(process.env.PORT || 7697)
const OUT = path.resolve(process.argv[2] || '.'); fs.mkdirSync(OUT, { recursive: true })
const T = 'W1:1.%1', base = new Date(); base.setHours(9, 0, 0, 0)
const ts = (d, h, m) => new Date(base.getTime() - d * 86400000 + ((h - 9) * 60 + m) * 60000).toISOString()
const line = { name: 'controller-staff', status: 'idle', pid: 1001, cwd: '.', role: 'controller', target: T, terminal: true, registered: true,
  since: '09:00', last: '18:00', title: '', state: '', sid: 'sid-ctl', fresh: false }
const board = { generated: new Date().toISOString(), errors: { swallowed: {}, skipped: {}, last_error: null }, workspaces: {
  W1: { root: '/Users/u/work/demo', tmux: 'W1', shell: 'demo', project: null, handoff: null, pending: [], waiting: [], lines: [line] } } }
// [days ago, h, m, prompt, answer]: the answer's first line is its conclusion, as replies here are written
const turns = [
  [1, 9, 12, '能不能在 Chat 页每条消息后面显示时间？', '可以,时间已加在每条消息末尾,格式 HH:MM。\n\n细节……'],
  [1, 9, 40, '跨天的时候能不能有一条分隔线', '加好了:跨天处有一条淡色分隔线 `Mon 11-23`,今天那段也有。'],
  [1, 10, 5, '右边再做一个目录，列出我问过的话', '目录做好了:右上角三横杠打开,按天分组,点一条跳过去。'],
  [1, 14, 30, '这个目录在很长的会话里会不会卡', '不会卡:1252 条消息的会话里滚动时 ▸ 的计算中位 0.3 ms。'],
  [0, 8, 50, '为什么目录里只有我说的话，你的回复基本没有', '设计如此:11-23 定稿只列你亲发的消息,回复条数是提问的 3 倍多。'],
  [0, 9, 10, '那每条提问下面挂上你回答的结论', '已挂上:每条提问下面一行 ↳ 是那一轮最后回复的第一句。'],
  [0, 9, 30, '再加一个星标，只看关键的几条', '加好了:悬停一条点 ☆ 标星,栏头 ★ 按钮切换只看星标。'],
  [0, 9, 45, '星标存在哪里，换个窗口还在吗', '存在看板服务端,按会话记,换窗口、重开看板都还在。'],
]
const page = [], index = []
turns.forEach(([d, h, m, q, a], k) => {
  const reply = a.split('\n')[0].replace(/`/g, '')
  if (d) { index.push({ ts: ts(d, h, m), text: q, reply }); return }
  page.push({ role: 'user', text: q, ts: ts(d, h, m), own: true, reply },
    { role: 'tool', text: 'Bash  npm test', ts: ts(d, h, m) }, { role: 'result', text: 'pass 89 · fail 0', ts: ts(d, h, m) },
    { role: 'assistant', text: a, ts: ts(d, h, m + 1) })
  if (k === 5) page.push({ role: 'user', text: 'Another Claude session sent a message:\nreceipt', ts: ts(d, h, m + 2) }, { role: 'assistant', text: '收到回执。', ts: ts(d, h, m + 2) })
})
const stars = [ts(1, 10, 5), ts(0, 9, 10), ts(0, 9, 30)]
const chat = { sig: 's1', found: true, messages: page, usage: {}, history: [], working: null, more: true, since: page[0].ts }

let cur = { starred: false, files: true, page: 'outline', mode: 'chat' }
const prefs = () => '<script>localStorage.setItem("csb",' + JSON.stringify(JSON.stringify({ version: 0, state: { theme: 'dark', files: cur.files, rightTab: cur.page, olStarred: cur.starred,
  tabsSaved: { W1: { tabs: [{ t: T, name: 'controller-staff', mode: cur.mode, pid: 1001 }], cur: T } } } })) + ')' +
  // a click on one outline row once it shows (the terminal case: the tab turns to Chat and lands on that prompt)
  (cur.click ? ';setTimeout(function c(){var r=[...document.querySelectorAll("#files .oi")].find(x=>x.textContent.includes(' + JSON.stringify(cur.click) + '));r?r.click():setTimeout(c,200)},800)' : '') + '</script>'
const m = (d, h) => Math.floor(Date.now() / 1000) - d * 86400 - h * 3600
const LS = { dir: '/Users/u/work/demo', truncated: false, max: 1000, entries: [{ n: '_beacons', d: true, s: 0, m: m(0, 1), l: false }, { n: 'notes', d: true, s: 0, m: m(1, 0), l: false },
  { n: 'plans', d: true, s: 0, m: m(2, 0), l: false }, { n: 'CLAUDE.md', d: false, s: 5120, m: m(3, 0), l: false }, { n: 'README.md', d: false, s: 900, m: m(9, 0), l: false }] }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0], json = o => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  if (u === '/board.json') return json(board)
  if (u === '/api/health') return json({ up: true, sessions: 1, outage: null, recent_errors: 0, last_error: null, ever_seen: true, live: null })
  if (u === '/api/chat') return json(chat)
  if (u === '/api/ls') return json(LS)
  if (u === '/api/limits') return json({ providers: [], refreshing: false })
  if (u === '/api/setup') return json({ checks: ['claude', 'tmux', 'skill'].map(id => ({ id, ok: true, detail: '' })), registered: 1 })
  if (u === '/api/outline') return json({ items: index.concat(page.filter(m => m.own).map(m => ({ ts: m.ts, text: m.text, reply: m.reply }))), key: 'sid-ctl', stars })
  if (u.startsWith('/api/')) { q.resume(); return json({}) }
  const f = path.join(DIST, u === '/' ? 'index.html' : decodeURIComponent(u).replace(/^\/web\/dist\//, ''))
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end() }
    const ct = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream'
    if (ct === 'text/html') b = Buffer.from(String(b).replace('<head>', '<head>' + prefs()))
    r.writeHead(200, { 'Content-Type': ct }); r.end(b) })
})
srv.listen(PORT, '127.0.0.1', async () => {
  let bad = 0
  for (const [name, c] of [['chat-outline', {}], ['chat-outline-starred', { starred: true }], ['chat-files', { page: 'files' }], ['term-outline', { mode: 'term' }], ['term-click', { mode: 'term', click: '那每条提问下面' }], ['closed', { files: false }]]) {
    cur = { starred: false, files: true, page: 'outline', mode: 'chat', ...c }
    const png = path.join(OUT, 'outline-' + name + '.png'), prof = fs.mkdtempSync(path.join(OUT, '.profile-'))
    const r = await new Promise(done => import('node:child_process').then(({ spawn }) => { const c = spawn('google-chrome', ['--headless=new', '--no-first-run', '--disable-gpu', '--hide-scrollbars',
      '--user-data-dir=' + prof, '--window-size=' + (process.env.WIN || '1440,860'), '--virtual-time-budget=6000', '--screenshot=' + png, `http://127.0.0.1:${PORT}/#ws=W1&t=` + encodeURIComponent(T)], { stdio: 'ignore' })
      const t = setTimeout(() => c.kill(), 40000); c.on('exit', code => { clearTimeout(t); done(code) }) }))
    fs.rmSync(prof, { recursive: true, force: true })
    const ok = r === 0 && fs.existsSync(png); if (!ok) bad++
    console.log((ok ? '  ok   ' : '  FAIL ') + png)
  }
  srv.close(); process.exit(bad ? 1 : 0)
})

#!/usr/bin/env node
// term-latency.mjs (#106): how long a keystroke and a burst of output take to show in a board terminal, per xterm.js
// renderer, in headless Chromium or in the Electron host under Xvfb. Everything it measures runs on its own stack:
// a tmux server on its own socket (-L t106), scratch sessions there, a ttyd on a test port started with the
// board's own arguments (same index page, same view.sh), and a stand-in board origin on port - 1 serving one page
// with the terminal iframes laid out as the board does (one shown, the others moved out of view at full size).
// The main tmux server, ttyd :7681 and the user's windows are never touched; all of it is torn down at the end.
//
//   node tools/term-latency.mjs [--renderer canvas,webgl,dom] [--host chromium,electron] [--samples 30] [--flood 400]
//                               [--tabs 1] [--busy] [--port 17781] [--out DIR]
//   --tabs N   N terminal iframes (N scratch sessions); only the first is measured
//   --busy     the hidden tabs' sessions print a clock 20 times a second (a Claude spinner stand-in)
//   --rounds R R output bursts (per-round results, then echo again);  --cjk  bursts of new random CJK glyphs
//   --palette P --glyphs G   with --cjk: colours 0..P-1, glyphs U+4E00..+G (defaults 256, 20895 = all)
// Output: one JSON line per (host, renderer) and a table; DIR/term-latency.jsonl when --out is given.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const A = { renderer: 'canvas,webgl,dom', host: 'chromium', samples: 30, flood: 400, tabs: 1, busy: false, rounds: 1, cjk: false, palette: 256, glyphs: 20895, port: 17781, out: '' }
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  const k = a[i].replace(/^--/, ''); if (!(k in A)) { console.error('unknown option', a[i]); process.exit(2) }
  A[k] = typeof A[k] === 'boolean' ? true : typeof A[k] === 'number' ? +a[++i] : a[++i]
}
const TTYD = process.env.TTYD || path.join(os.homedir(), '.local/bin/ttyd'), FONT = 15   // as `board up`
const L = 't106', SOCK = path.join(process.env.TMUX_TMPDIR || '/tmp', 'tmux-' + process.getuid(), L)
const tmux = (...a) => spawnSync('tmux', ['-L', L, ...a], { encoding: 'utf8' })   // always -L: never the main server
const PAGE = fs.readFileSync(path.join(ROOT, 'tools/term-latency-page.js'), 'utf8')
const idx = fs.readdirSync(path.join(os.homedir(), '.cache/controller-staff-board')).find(f => /^ttyd-index\.[0-9a-f]+\.html$/.test(f))
const wait = ms => new Promise(r => setTimeout(r, ms))
const kids = []
// sessions by exact name, never kill-server (fix1 rule since 10-17); the test server exits with its last session
const drop = () => { for (const s of (tmux('ls', '-F', '#S').stdout || '').split('\n').filter(Boolean)) tmux('kill-session', '-t', '=' + s) }
function cleanup() { for (const k of kids) try { k.kill() } catch (e) { /* gone */ } ; drop() }
process.on('exit', cleanup); process.on('SIGINT', () => process.exit(130))

// the terminal sessions: plain bash, a fixed prompt; the hidden ones optionally busy
function sessions() {
  drop()
  for (let i = 0; i < A.tabs; i++) {
    const cmd = i && A.busy ? `while :; do printf '\\r%s' "$(date +%T.%N)"; sleep 0.05; done` : `PS1='$ ' exec bash --norc --noprofile`
    const r = tmux('new-session', '-d', '-s', 'tl' + i, '-x', '175', '-y', '58', 'env', '-u', 'TMUX', 'bash', '--norc', '--noprofile', '-c', cmd)
    if (r.status) throw new Error('tmux: ' + r.stderr)
  }
}
async function ttyd(renderer) {
  const args = [...(idx ? ['-I', path.join(os.homedir(), '.cache/controller-staff-board', idx)] : []), '-W', '-i', 'lo', '-p', String(A.port), '-a', '-O', '-m', '24',
    '-t', 'disableLeaveAlert=true', '-t', 'altClickMovesCursor=false', '-t', 'fontSize=' + FONT, '-t', 'rendererType=' + renderer, '--', path.join(ROOT, 'view.sh')]
  const p = spawn(TTYD, args, { env: { ...process.env, CS_TMUX_SOCKET: SOCK, TMUX: '' }, stdio: 'ignore' }); kids.push(p)
  for (let i = 0; i < 50; i++) { if (await fetch(`http://127.0.0.1:${A.port}/`).then(r => r.ok, () => false)) return p; await wait(100) }
  throw new Error('ttyd did not come up on ' + A.port)
}
// the stand-in board origin (port - 1, as the Electron host expects ttyd on its port + 1): one page of iframes
function origin() {
  const fr = [...Array(A.tabs).keys()].map(i => `<iframe src="http://127.0.0.1:${A.port}/?arg=tl${i}:0" style="${i ? 'position:absolute;left:-20000px;' : ''}width:1590px;height:1040px;border:0"></iframe>`).join('')
  const html = `<!doctype html><meta charset=utf-8><title>term-latency</title><body style="margin:0;background:#111">${fr}</body>`
  const s = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(html) }).listen(A.port - 1, '127.0.0.1')
  return s
}
const opts = () => JSON.stringify({ samples: A.samples, flood: A.flood, rounds: A.rounds, cjk: A.cjk, palette: A.palette, glyphs: A.glyphs })

async function chromium() {
  const req = createRequire(import.meta.url)
  const cands = ['playwright-core', 'playwright', process.env.PLAYWRIGHT_CORE,
    ...fs.readdirSync(path.join(os.homedir(), '.npm/_npx'), { withFileTypes: true }).map(d => path.join(os.homedir(), '.npm/_npx', d.name, 'node_modules/playwright-core'))].filter(Boolean)
  let pw; for (const c of cands) { try { pw = req(c); break } catch (e) { /* next */ } }
  if (!pw) throw new Error('no playwright-core found (set PLAYWRIGHT_CORE=<dir>)')
  const exe = process.env.CHROME || '/usr/bin/google-chrome'
  return async () => {
    const b = await pw.chromium.launch({ executablePath: exe, headless: true })
    try {
      const pg = await b.newPage({ viewport: { width: 1600, height: 1050 } })
      await pg.goto(`http://127.0.0.1:${A.port - 1}/app.html`)
      let f; for (let i = 0; i < 100 && !f; i++) { f = pg.frames().find(x => x.url().includes('arg=tl0')); if (!f) await wait(100) }
      await f.waitForFunction(() => window.term && window.term.buffer, null, { timeout: 15000 })
      return await f.evaluate(`(${PAGE})(${opts()})`)
    } finally { await b.close() }
  }
}
async function electron() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'csb-tl-'))
  return async () => {
    // not spawnSync: the stand-in origin is served from this process's event loop
    fs.rmSync(path.join(out, 'term-latency.json'), { force: true })
    const p = spawn(path.join(ROOT, 'electron/test/run.sh'), [path.join(ROOT, 'electron/test/term-latency.js'), out], { stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CSB_PORT: String(A.port - 1), CSB_ELECTRON_UP: 'true', CSB_ELECTRON_UNIT: 'csb-test-none.service', TL_OPTS: opts(), TL_PAGE: path.join(ROOT, 'tools/term-latency-page.js'), TIMEOUT: '150' } })
    kids.push(p); let log = ''; p.stdout.on('data', d => { log += d }); p.stderr.on('data', d => { log += d })
    await new Promise(r => p.on('close', r))
    try { return JSON.parse(fs.readFileSync(path.join(out, 'term-latency.json'), 'utf8')) }
    catch (e) { throw new Error('electron run failed: ' + log.split('\n').filter(l => !/NSS/.test(l)).slice(-8).join(' | ')) }
  }
}

const rows = []; const srv = origin()
try {
  for (const host of A.host.split(',')) {
    const run = host === 'electron' ? await electron() : await chromium()
    for (const renderer of A.renderer.split(',')) {
      sessions(); const t = await ttyd(renderer); await wait(500)
      let r; try { r = { host, renderer, tabs: A.tabs, busy: A.busy, ...(await run()) } } catch (e) { r = { host, renderer, error: String(e.message || e) } }
      t.kill(); await wait(300)
      console.log(JSON.stringify(r)); rows.push(r)
      if (A.out) { fs.mkdirSync(A.out, { recursive: true }); fs.appendFileSync(path.join(A.out, 'term-latency.jsonl'), JSON.stringify(r) + '\n') }
    }
  }
} finally { srv.close(); cleanup() }
const c = (s, k) => s ? `${s[k]}` : '-'
console.log('\nhost      renderer  size     echo med/p90/max ms   render-after-parse med/p90   input->frame med/p90   flood ms  renders  worst gap  long tasks')
for (const r of rows) console.log(r.error ? `${r.host.padEnd(9)} ${r.renderer.padEnd(9)} ERROR ${r.error}` :
  `${r.host.padEnd(9)} ${r.renderer.padEnd(9)} ${(r.cols + 'x' + r.rows).padEnd(8)} ${[c(r.echoMs, 'median'), c(r.echoMs, 'p90'), c(r.echoMs, 'max')].join('/').padEnd(21)} ${[c(r.renderAfterParseMs, 'median'), c(r.renderAfterParseMs, 'p90')].join('/').padEnd(28)} ${[c(r.inputToFrameMs, 'median'), c(r.inputToFrameMs, 'p90')].join('/').padEnd(22)} ${String(r.flood?.ms ?? '-').padEnd(9)} ${String(r.flood?.renders ?? '-').padEnd(8)} ${String(r.flood?.worstFrameGapMs ?? '-').padEnd(10)} ${r.flood ? r.flood.longTasks + ' (' + r.flood.longTaskMs + ' ms)' : '-'}`)

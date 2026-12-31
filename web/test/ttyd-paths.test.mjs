// #222: the path-run block of assets/ttyd-menu.js (rows joined where a path runs off one row into the next)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const src = readFileSync(new URL('../../assets/ttyd-menu.js', import.meta.url), 'utf8')
const block = src.slice(src.indexOf('// <pathrun>'), src.indexOf('// </pathrun>'))
const pre = src.match(/const WORD=[^\n]*\n\s*const cand=[^\n]*\n/)[0].replace(/, seen=new Map\(\), wait=new Map\(\); let ids=0;/, ';')
const { run, words, cont } = new Function(pre + block + '; return { run, words, cont }')()

// a row as the terminal has it: CJK takes two cells, an indent is spaces
function row(text, wrapped = false) {
  let s = '', col = [], x = 0
  for (const ch of text) { s += ch; col.push(x); x += /[　-鿿＀-￯]/.test(ch) ? 2 : 1 }
  return { s, col, wrapped }
}
// what Ink does with "- 总览(四种并排):/Users/…png" at width W: the word is longer than the row, so it is cut at the edge
function inkWrap(line, W, indent) {
  const out = []; let cur = '', w = 0
  for (const ch of line) { const cw = /[　-鿿＀-￯]/.test(ch) ? 2 : 1
    if (w + cw > W) { out.push(cur); cur = ' '.repeat(indent); w = indent } cur += ch; w += cw }
  out.push(cur); return out
}
const P = '/Users/alice/workspace/dev-tools/sandbox/board-workspace-area-demo/shots/overview-ABCD.png'
const pick = (rows, y) => { const g = r => rows[r] || null, { s, at } = run(g, y); return words(s, at, y) }

test('a list item cut by Ink: both pieces give the whole path', () => {
  const W = 100, rows = inkWrap('  - 总览(四种并排):' + P, W, 4).map(t => row(t))
  assert.equal(rows.length, 2)
  for (const y of [0, 1]) { const ws = pick(rows, y, W); assert.deepEqual(ws.map(o => o.w), [P]); assert.ok(ws[0].p) }
  // its range on each row is only that row's piece
  const w0 = pick(rows, 0, W)[0], w1 = pick(rows, 1, W)[0]
  assert.ok(P.startsWith(w0.p) && P.endsWith(w1.p) && w0.p + w1.p === P)
})
test('wide enough: one row, start right after the full-width colon and the backtick', () => {
  for (const t of ['  - 总览(四种并排):' + P, '  - 总览(四种并排):`' + P + '`', '总览:' + P + '。', '总览:`' + P + '`']) {
    const ws = pick([row(t)], 0, 200); assert.deepEqual(ws.map(o => o.w), [P]); assert.equal(ws[0].p, undefined) }
})
test("xterm's own soft wrap joins without an edge test", () => {
  const rows = [row('see ' + P.slice(0, 40)), row(P.slice(40), true)]
  assert.deepEqual(pick(rows, 1, 44).map(o => o.w), [P])
})
test('three rows (narrow terminal)', () => {
  const W = 40, rows = inkWrap('- 总览:' + P, W, 2).map(t => row(t))
  assert.ok(rows.length >= 3)
  for (let y = 0; y < rows.length; y++) assert.deepEqual(pick(rows, y, W).map(o => o.w), [P])
})
test('not joined: a short row, or the next row starts with text', () => {
  assert.equal(cont(row('short ' + 'a/b.md'), row('  c.md')), -1)
  assert.equal(cont(row('x'.repeat(95) + ' a/b'), row('  中文')), -1)
  const ws = pick([row('x'.repeat(90) + ' notes/a.md'), row('  and more')], 0)
  assert.deepEqual(ws.map(o => [o.w, o.p]), [['notes/a.mdand', 'notes/a.md']])   // the board is asked for both
})
test('printed at 100 columns, shown at 137: still joined', () => {
  const rows = inkWrap('  - 总览(四种并排):' + P, 100, 4).map(t => row(t))
  for (const y of [0, 1]) assert.deepEqual(pick(rows, y, 137).map(o => o.w), [P])
})
test('after a colon: not host:/path or scheme:', () => {
  assert.deepEqual(pick([row('scp host:/scratch/a.txt and x:/b/c.md')], 0, 200).map(o => o.w), [])
})
test('bare names stay what they were', () => {
  assert.deepEqual(pick([row('同目录 A-mockup.png · B-mockup.png')], 0, 200).map(o => o.w), ['A-mockup.png', 'B-mockup.png'])
})

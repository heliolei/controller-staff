// #206: file tabs, the pure parts (src/lib/fileview.ts) and the Markdown hooks a file tab gives md(). Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseAbsOf, fileKey, fileTabFor, fileTabForAbs, fileUrl, pathWords, previewLink, gutter, isFileKey, normRel, resolveLink, restoreFile, viewOf } from '../src/lib/fileview.ts'
import { md } from '../src/lib/md.ts'

const W = { root: '/ws', lines: [] }, OTHER = { root: '', other: true, lines: [] }
const ROOT = { ws: 'w', pid: null, root: true }, S42 = { ws: 'w', pid: 42, root: false }

test('a file under the workspace root is named from the root, whichever page opened it: one tab per file', () => {
  const a = fileTabFor(W, S42, '_lines/fix1', 'log.md'), b = fileTabFor(W, ROOT, null, '_lines/fix1/log.md')
  assert.deepEqual([a.base, a.rel, a.name, a.t], [ROOT, '_lines/fix1/log.md', 'log.md', 'f:r:_lines/fix1/log.md'])
  assert.equal(a.t, b.t)
  assert.deepEqual(a.from, S42)   // the sidebar keeps showing the directory it came from
  assert.equal(fileTabFor(W, { ws: 'w', pid: 7, root: false }, '.', 'notes/a.md').rel, 'notes/a.md')
})
test('a session outside the root, or a cwd that climbs or is hidden, keeps its own base', () => {
  assert.deepEqual(fileTabFor(OTHER, { ws: 'other', pid: 50, root: false }, '/abs/dir', 'a.md').base, { ws: 'other', pid: 50, root: false })
  assert.equal(fileTabFor(W, S42, '../elsewhere', 'a.md').t, 'f:p42:a.md')
  assert.equal(fileTabFor(W, S42, '/abs', 'a.md').t, 'f:p42:a.md')
  assert.equal(fileTabFor(W, S42, '.claude/x', 'a.md').t, 'f:p42:a.md')
})
test('keys, saved tabs, the request', () => {
  assert.ok(isFileKey('f:r:a')); assert.ok(!isFileKey('w:1.%3')); assert.ok(!isFileKey(null))
  assert.equal(fileKey(S42, 'a/b.md'), 'f:p42:a/b.md')
  assert.deepEqual(restoreFile({ base: ROOT, rel: 'notes/x.py', from: S42 }), { t: 'f:r:notes/x.py', base: ROOT, rel: 'notes/x.py', name: 'x.py', from: S42 })
  assert.equal(fileUrl(ROOT, 'notes/a b.md'), '/api/file?ws=w&root=1&path=notes%2Fa+b.md')
  assert.equal(fileUrl(S42, 'x.png', 'raw'), '/api/file?ws=w&pid=42&path=x.png&raw=1')
  assert.equal(fileUrl(ROOT, 'x', 'meta'), '/api/file?ws=w&root=1&path=x&meta=1')
})
test('how it is shown: md rendered, other text as code, images, the rest only facts', () => {
  const r = (kind, name) => ({ kind, name, s: 1, m: 1, path: '/ws/' + name })
  assert.equal(viewOf(r('text', 'log.md')), 'md'); assert.equal(viewOf(r('text', 'README.MARKDOWN')), 'md')
  assert.equal(viewOf(r('text', 'a.py')), 'code'); assert.equal(viewOf(r('text', 'run.log')), 'code'); assert.equal(viewOf(r('text', 'x.png')), 'code')
  assert.equal(viewOf(r('image', 'a.svg')), 'image')
  assert.equal(viewOf(r('binary', 'a.pdf')), 'none'); assert.equal(viewOf(r('large', 'big.md')), 'none')
})
test('html: a page when the server gives its address, else source', () => {
  const r = (kind, preview) => ({ kind, name: 'a.html', s: 1, m: 1, path: '/ws/a.html', preview })
  assert.equal(viewOf(r('text', '/api/preview/t/a.html')), 'html'); assert.equal(viewOf(r('large', '/api/preview/t/a.html')), 'html')
  assert.equal(viewOf(r('text')), 'code'); assert.equal(viewOf(r('large')), 'none')
})
test('a link clicked in an html preview: its own base opens as a tab, the web in the browser, the rest of the board never', () => {
  const O = 'http://127.0.0.1:7680', P = '/api/preview/abc.def/notes/a.html', go = u => previewLink(u, P, 'notes/a.html', O)
  assert.deepEqual(go('https://example.org/x?y#z'), { url: 'https://example.org/x?y#z' }); assert.deepEqual(go('http://localhost:8888/lab'), { url: 'http://localhost:8888/lab' })
  assert.deepEqual(go(O + '/api/preview/abc.def/notes/b%20c.html#s'), { rel: 'notes/b c.html' }); assert.deepEqual(go(O + '/api/preview/abc.def/README.md'), { rel: 'README.md' })
  for (const u of [O + P, O + '/app.html', O + '/api/preview/other.t/notes/b.html', O + '/api/preview/abc.def/%2e%2e%2f%2e%2e%2fx', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', '/x', '', null, {}])
    assert.equal(go(u), null, String(u))
})
test('line numbers: one per line, a final newline starts none', () => {
  assert.equal(gutter('a\nb\nc\n'), '1\n2\n3'); assert.equal(gutter('a'), '1'); assert.equal(gutter(''), '1'); assert.equal(gutter('a\n\nb'), '1\n2\n3')
})
test('relative paths: inside the base open on the board, outside go to the default app, URLs stay links', () => {
  assert.equal(normRel('a/./b/../c'), 'a/c'); assert.equal(normRel('../a'), null)
  assert.deepEqual(resolveLink('b.md', 'notes/a.md', '/ws'), { k: 'in', rel: 'notes/b.md' })
  assert.deepEqual(resolveLink('../plans/p.md#sec', 'notes/a.md', '/ws'), { k: 'in', rel: 'plans/p.md' })
  assert.deepEqual(resolveLink('./img/a%20b.png', 'notes/a.md', '/ws'), { k: 'in', rel: 'notes/img/a b.png' })
  assert.deepEqual(resolveLink('../../etc/passwd', 'notes/a.md', '/ws'), { k: 'out', abs: '/etc/passwd' })
  assert.deepEqual(resolveLink('/ws/notes/x.md', 'a.md', '/ws/'), { k: 'in', rel: 'notes/x.md' })
  assert.deepEqual(resolveLink('/Users/u/x.md', 'a.md', '/ws'), { k: 'out', abs: '/Users/u/x.md' })
  assert.deepEqual(resolveLink('https://example.org/a', 'a.md', '/ws'), { k: 'url', url: 'https://example.org/a' })
  for (const h of ['#top', 'mailto:a@b', 'javascript:alert(1)', 'file:///etc/passwd', '']) assert.equal(resolveLink(h, 'a.md', '/ws'), null, h)
  assert.equal(baseAbsOf('/ws/notes/a.md', 'notes/a.md'), '/ws')
})
test('md hooks: relative links and images are the hook\'s; without hooks Chat renders as before', () => {
  const src = 'See [b](b.md), ![pic](img/p.png) and [site](https://example.org/x) `[c](c.md)`'
  const plain = md(src)
  assert.ok(plain.includes('[b](b.md)') && plain.includes('<a href="https://example.org/x"'))
  const h = md(src, { link: (u, x) => u.startsWith('http') ? null : '<a data-frel="' + u + '">' + x + '</a>', img: (u, a) => '<img src="' + u + '" alt="' + a + '">' })
  assert.ok(h.includes('<a data-frel="b.md">b</a>'), h)
  assert.ok(h.includes('<img src="img/p.png" alt="pic">'), h)
  assert.ok(h.includes('<a href="https://example.org/x" target=_blank rel=noopener>site</a>'), h)   // a URL falls through to the Chat link
  assert.ok(h.includes('<code>[c](c.md)</code>'), h)   // code spans untouched
  assert.equal(md(src), plain)   // hooks do not leak into the next call
  const x = md('[<script>](a&b.md)', { link: (u, t) => '<a data-u="' + u + '">' + t + '</a>' })
  assert.ok(x.includes('data-u="a&b.md"') && x.includes('&lt;script&gt;'), x)   // the hook gets the target decoded, the text escaped
})

// #222: a path printed in a reply
test('fileTabForAbs: under the root -> a root tab; outside, hidden or the other workspace -> null', () => {
  const w = { root: '/h/hub', tmux: 'x', lines: [] }
  const ft = fileTabForAbs(w, 'hub', '/h/hub/notes/attachments/a.png')
  assert.deepEqual([ft.t, ft.rel, ft.name, ft.base.root, ft.from.root], ['f:r:notes/attachments/a.png', 'notes/attachments/a.png', 'a.png', true, true])
  assert.equal(fileTabForAbs({ ...w, root: '/h/hub/' }, 'hub', '/h/hub/x.md').rel, 'x.md')
  assert.equal(fileTabForAbs(w, 'hub', '/h/sandbox/shots/overview-ABCD.png'), null)
  assert.equal(fileTabForAbs(w, 'hub', '/h/hub-other/x.md'), null)
  assert.equal(fileTabForAbs(w, 'hub', '/h/hub/.claude/x.md'), null)
  assert.equal(fileTabForAbs({ ...w, other: true }, 'other', '/h/hub/x.md'), null)
  assert.equal(fileTabForAbs({ ...w, root: '' }, 'hub', '/h/hub/x.md'), null)
})
test('pathWords: as the terminal takes them', () => {
  const P = '/Users/u/sandbox/shots/overview-ABCD.png'
  assert.deepEqual(pathWords('总览(四种并排):' + P).map(o => o.w), [P])
  assert.deepEqual(pathWords('总览:' + P + '。').map(o => o.w), [P])
  assert.deepEqual(pathWords('同目录 A-mockup.png · `~/x/b.md`, and/or v1.2').map(o => o.w), ['A-mockup.png', '~/x/b.md', 'and/or', 'v1.2'].filter(w => w !== 'v1.2'))
  assert.deepEqual(pathWords('see https://x.org/a.png and host:/scratch/a.txt').map(o => o.w), [])
})

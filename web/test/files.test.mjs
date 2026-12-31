// #204: the Files panel's pure parts (src/lib/files.ts): which directory it lists, the request, the order. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseFor, baseKey, clampW, fmtAge, fmtSize, joinAbs, listable, lsUrl, opendirBody, sortEntries } from '../src/lib/files.ts'

const W = { root: '/ws', lines: [] }, OTHER = { root: '', other: true, lines: [] }
const e = (n, d, m = 0) => ({ n, d, s: 1, m, l: false })

test('Overview lists the workspace root; a session its own cwd; the controller (cwd ".") the root', () => {
  assert.deepEqual(baseFor('w', W, null, null, false), { ws: 'w', pid: null, root: true })
  assert.deepEqual(baseFor('w', W, 42, '_lines/fix1', false), { ws: 'w', pid: 42, root: false })
  assert.deepEqual(baseFor('w', W, 7, '.', false), { ws: 'w', pid: null, root: true })
})
test('the root button switches a session to the workspace root', () => {
  assert.deepEqual(baseFor('w', W, 42, '_lines/fix1', true), { ws: 'w', pid: null, root: true })
})
test('sessions outside every workspace: their own cwd, no root, Overview lists nothing', () => {
  assert.deepEqual(baseFor('other', OTHER, 50, '/abs/dir', true), { ws: 'other', pid: 50, root: false })
  const b = baseFor('other', OTHER, null, null, false)
  assert.equal(listable(b), false)
})
test('the request names workspace + session or root and a relative path, never an absolute one', () => {
  assert.equal(lsUrl({ ws: 'hub', pid: 42, root: false }, ''), '/api/ls?ws=hub&pid=42')
  assert.equal(lsUrl({ ws: "Bob's notes", pid: null, root: true }, 'notes/a b'), '/api/ls?ws=Bob%27s+notes&root=1&path=notes%2Fa+b')
  assert.deepEqual(opendirBody({ ws: 'w', pid: null, root: true }, 'notes'), { ws: 'w', root: true, path: 'notes' })
  assert.deepEqual(opendirBody({ ws: 'w', pid: 42, root: false }, ''), { ws: 'w', pid: 42, path: '' })
  assert.notEqual(baseKey({ ws: 'w', pid: 42, root: false }), baseKey({ ws: 'w', pid: null, root: true }))
})
test('folders first, then by name (f2 before f10) or newest first', () => {
  const es = [e('f10', false, 5), e('b', true, 1), e('f2', false, 9), e('A', true, 7)]
  assert.deepEqual(sortEntries(es, 'name').map(x => x.n), ['A', 'b', 'f2', 'f10'])
  assert.deepEqual(sortEntries(es, 'mtime').map(x => x.n), ['A', 'b', 'f2', 'f10'])
  assert.deepEqual(sortEntries([e('old', false, 1), e('new', false, 9), e('mid', false, 5)], 'mtime').map(x => x.n), ['new', 'mid', 'old'])
  assert.equal(es[0].n, 'f10')   // the listing itself is not reordered
})
test('paths, sizes, ages, width', () => {
  assert.equal(joinAbs('/ws/', 'notes/a.md'), '/ws/notes/a.md'); assert.equal(joinAbs('/ws', ''), '/ws')
  assert.equal(fmtSize(900), '900 B'); assert.equal(fmtSize(1536), '1.5 KB'); assert.equal(fmtSize(50 * 1024 * 1024), '50 MB')
  assert.equal(fmtAge(1000, 1030), 'now'); assert.equal(fmtAge(1000, 1000 + 300), '5m'); assert.equal(fmtAge(0, 3 * 86400), '3d')
  assert.equal(clampW(100, 1600), 160); assert.equal(clampW(900, 1600), 720); assert.equal(clampW(600, 800), 480); assert.equal(clampW(300, 1600), 300)
})

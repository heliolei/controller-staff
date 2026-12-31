// MATH_RE regressions (#118): inline math that ends on an escape pair, and the cases that must stay text.
// Run: npm test (node's own runner; md.ts is loaded with node's type stripping).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mathOut } from '../src/lib/md.ts'

const tex = s => { const ms = []; mathOut(s, ms); return ms.map(m => m.tex) }

test('inline math may end on an escape pair', () => {
  assert.deepEqual(tex('收敛判据（$\\|\\delta\\bm\\varepsilon\\|/\\|\\bm\\varepsilon\\|$）用的是应变'), ['\\|\\delta\\bm\\varepsilon\\|/\\|\\bm\\varepsilon\\|'])
  assert.deepEqual(tex('判据 $\\|\\bm\\xi\\cdot\\hat{\\bm\\sigma}\\|/\\|\\hat{\\bm\\sigma}(0)\\|$ 是平衡误差'), ['\\|\\bm\\xi\\cdot\\hat{\\bm\\sigma}\\|/\\|\\hat{\\bm\\sigma}(0)\\|'])
  assert.deepEqual(tex('| 平衡误差 | $\\|\\bm\\xi\\cdot\\hat{\\bm\\sigma}\\|/\\|\\hat{\\bm\\sigma}(0)\\|$ |'), ['\\|\\bm\\xi\\cdot\\hat{\\bm\\sigma}\\|/\\|\\hat{\\bm\\sigma}(0)\\|'])
  assert.deepEqual(tex('$a\\,$ x'), ['a\\,'])
})

test('a formula ending on an escape pair does not swallow the next one', () => {
  assert.deepEqual(tex('$\\|u\\|$, $v$'), ['\\|u\\|', 'v'])
})

test('cases that stay text', () => {
  assert.deepEqual(tex('costs $5 and $10 per run'), [])
  assert.deepEqual(tex('第 $n$2 片'), [])
  assert.deepEqual(tex('$ \\bm\\sigma $'), [])
  assert.deepEqual(tex('$\\bm\\sigma $ x'), [])
  assert.deepEqual(tex('an escaped \\$ stays $'), [])
})

test('code spans keep their dollars', () => {
  assert.deepEqual(tex('`$x$` 与 `\\(x\\)`'), [])
})

test('ordinary inline and display math still match', () => {
  assert.deepEqual(tex('平衡：$\\mathrm{div}\\,\\bm\\sigma=0$。'), ['\\mathrm{div}\\,\\bm\\sigma=0'])
  assert.deepEqual(tex('(0 … $t_{n-1}$, $t_n$, $t_{n+1}$, … $T$)'), ['t_{n-1}', 't_n', 't_{n+1}', 'T'])
  assert.deepEqual(tex('$x$'), ['x'])
  assert.deepEqual(tex('$$a=b$$'), ['a=b'])
})

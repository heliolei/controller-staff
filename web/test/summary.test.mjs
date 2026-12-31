// #196: the Summary view's line per workspace: what waits on the user, counted per kind, and the order. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize, summaryOrder } from '../src/lib/summary.ts'

const r = (act, ball = null, rulings = 0) => ({ s: { act, ball }, rulings })

test('rulings count the pending items (at least one per session); the other kinds count sessions', () => {
  const s = summarize([r('idle', 'decide', 4), r('idle', 'decide', 0), r('idle', 'review'), r('idle', 'talk'), r('idle', 'talk')])
  assert.deepEqual(s.need, { ask: 0, decide: 5, review: 1, talk: 2, reply: 0 })
  assert.equal(s.needs, 5)
})

test('a dialog wins over the ball; an unread reply counts only when the ball is not already on the user', () => {
  const s = summarize([r('ask', 'decide'), r('reply', 'review'), r('reply', 'controller')])
  assert.deepEqual(s.need, { ask: 1, decide: 0, review: 1, talk: 0, reply: 1 })
  assert.equal(s.top, 0)
})

test('pending rulings count whatever the ball: a "come and talk" controller holding 4, a running line holding 2', () => {
  const s = summarize([r('idle', 'talk', 4), r('busy', null, 2), r('idle', 'controller')])
  assert.deepEqual(s.need, { ask: 0, decide: 6, review: 0, talk: 1, reply: 0 })
  assert.equal(s.needs, 2); assert.equal(s.top, 0)
})

test('a quiet workspace: nothing waits, running and total sessions still counted, no leading session', () => {
  const s = summarize([r('busy'), r('idle', 'controller'), r('fresh', 'parked'), r('idle', 'paused')])
  assert.equal(s.needs, 0); assert.equal(s.busy, 1); assert.equal(s.total, 4); assert.equal(s.top, -1)
})

test('the leading session is the most urgent kind, the first of it on ties', () => {
  assert.equal(summarize([r('reply'), r('idle', 'talk'), r('idle', 'decide', 1), r('idle', 'decide', 2)]).top, 2)
})

test('waiting workspaces first, then quiet ones, alphabetical in each: counts going up never reorder', () => {
  const x = (k, needs) => ({ k, sum: { needs } })
  const o = summaryOrder([x('b', 0), x('z', 9), x('a', 1), x('c', 0)])
  assert.deepEqual(o.waiting.map(v => v.k), ['a', 'z'])
  assert.deepEqual(o.quiet.map(v => v.k), ['b', 'c'])
})

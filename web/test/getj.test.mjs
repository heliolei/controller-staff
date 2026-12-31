// #201: getJ consumes or cancels the response body on every answer, a non-OK one included (#112 rule). Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getBoard, getHealth, getJ } from '../src/lib/api.ts'

// a Response stand-in that records whether its body was read or cancelled
const fake = (status, payload) => {
  const r = { ok: status >= 200 && status < 300, status, done: '' }
  const mark = how => { if (!r.done) r.done = how }
  r.json = async () => { mark('json'); return payload }
  r.text = async () => { mark('text'); return JSON.stringify(payload) }
  r.arrayBuffer = async () => { mark('arrayBuffer'); return new ArrayBuffer(0) }
  r.body = { cancel: async () => mark('cancel') }
  return r
}
const withFetch = async (resp, fn) => { const real = globalThis.fetch; globalThis.fetch = async () => resp; try { return await fn() } finally { globalThis.fetch = real } }

test('an OK answer is parsed and returned', async () => {
  const r = fake(200, { a: 1 })
  assert.deepEqual(await withFetch(r, () => getJ('/api/x')), { a: 1 })
  assert.equal(r.done, 'json')
})

for (const status of [404, 403, 500]) test(`a ${status} answer gives null and its body is not left unread`, async () => {
  const r = fake(status, { error: 'no' })
  assert.equal(await withFetch(r, () => getJ('/api/x')), null)
  assert.ok(r.done, 'body neither read nor cancelled')
})

// B304: the two polls that run all day
test('getHealth: a 404 (older server) is not an outage, and its body is not left unread', async () => {
  const r = fake(404, {})
  assert.deepEqual(await withFetch(r, getHealth), { h: null, gone: false }); assert.ok(r.done)
})
test('getBoard: a non-OK answer throws, and its body is not left unread', async () => {
  const r = fake(500, {})
  await assert.rejects(withFetch(r, getBoard), /board\.json 500/); assert.ok(r.done)
})

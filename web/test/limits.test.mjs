// #200: the usage strip's text and the card's countdowns (src/lib/limits.ts). Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { untilReset, tightest, soonestReset, stripText, pctText } from '../src/lib/limits.ts'

const NOW = 1_796_598_000   // 2026-12-06T23:00:00Z
const w = (key, pct, resets_at = null, label = key) => ({ key, label, pct, resets_at, severity: pct >= 90 ? 'over' : pct >= 80 ? 'warn' : 'ok' })
const claude = { id: 'claude', name: 'Claude', plan: 'Max 20x', windows: [w('wk', 62.4, NOW + 13 * 3600 + 52 * 60 + 30), w('wk:fable', 99.9, NOW + 13 * 3600 + 53 * 60, 'Fable')], updated: NOW, error: null, stale: false, source: 'api' }

test('countdowns as Orca writes them: minutes, hours and minutes, days and hours; floored', () => {
  assert.equal(untilReset(NOW + 47 * 60 + 59, NOW), '47m')
  assert.equal(untilReset(NOW + 13 * 3600 + 52 * 60 + 30, NOW), '13h 52m')
  assert.equal(untilReset(NOW + 29 * 86400 + 23 * 3600 + 59 * 60, NOW), '29d 23h')
  assert.equal(untilReset(NOW - 5, NOW), 'now')
  assert.equal(untilReset(null, NOW), '')
})

test('the strip names every window with its percentage; Fable is its own window', () => {
  assert.equal(stripText(claude), 'wk 62% · Fable 100%')
  assert.equal(pctText(99.9), '100%')
})

test('the mini bar follows the window closest to its limit, not the first one', () => {
  assert.equal(tightest(claude).key, 'wk:fable')
  assert.equal(tightest({ ...claude, windows: [] }), null)
})

test('the card header shows the soonest reset still ahead', () => {
  assert.equal(soonestReset(claude, NOW), NOW + 13 * 3600 + 52 * 60 + 30)
  assert.equal(soonestReset({ ...claude, windows: [w('wk', 10, NOW - 60)] }, NOW), null)
})

test('a provider without numbers says loading, or a dash when it failed', () => {
  assert.equal(stripText({ ...claude, windows: [] }), '…')
  assert.equal(stripText({ ...claude, windows: [], error: 'offline' }), '—')
})

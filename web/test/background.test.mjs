// #170: unattended workspaces: the row's text, the faint note, and that the top count leaves them out. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bgHint, bgText, isBackground } from '../src/lib/background.ts'
import { waitingTotal } from '../src/lib/waiting.ts'

const ws = o => ({ root: '/w', tmux: 'w', lines: [], ...o })
const bg = (o = {}) => ({ label: 'digest', file: null, date: null, summary: null, ...o })

test('a workspace is background only when the collector found the marker', () => {
  assert.equal(isBackground(ws({ background: bg() })), true)
  assert.equal(isBackground(ws({ background: null })), false)
  assert.equal(isBackground(ws({})), false)
})

test('the row says the newest output date and its summary; no summary: only the date; nothing yet: no output yet', () => {
  assert.equal(bgText(ws({ background: bg({ file: 'outbox/weekly-2026-11-25.md', date: '2026-11-25', summary: '3 proposals → head' }) })), 'last digest Nov 25 · 3 proposals → head')
  assert.equal(bgText(ws({ background: bg({ file: 'outbox/weekly-2026-01-02.md', date: '2026-01-02' }) })), 'last digest Jan 2')
  assert.equal(bgText(ws({ background: bg() })), 'no output yet')
})

test('the faint note: open dialogs and pending items, empty when quiet', () => {
  assert.equal(bgHint(ws({ background: bg() }), 0), '')
  assert.equal(bgHint(ws({ background: bg(), waiting: [{ role: 'controller', text: '11-18 · 本区坏了:collect 抓不到' }] }), 1), '1 dialog open · 1 item in pending rulings')
  assert.equal(bgHint(ws({ background: bg(), waiting: [{ role: 'a', text: 'x' }, { role: 'b', text: 'y' }] }), 2), '2 dialogs open · 2 items in pending rulings')
})

test('the top count leaves background workspaces out; without the marker their items count again', () => {
  const items = [{ role: 'controller', text: '11-18 · broken?' }, { role: 'fix1', text: 'x' }]
  const board = bgOf => ({ generated: '', workspaces: { a: ws({ waiting: [{ role: 'controller', text: 'q' }] }), b: ws({ waiting: items, background: bgOf }) } })
  assert.equal(waitingTotal(board(bg())), 1)
  assert.equal(waitingTotal(board(null)), 3)
})

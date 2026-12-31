// #183: which board line a + New session start became. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startedLine } from '../src/lib/newsession.ts'

const d = { workspaces: { other: { lines: [{ name: 'quick-1000', target: 'quick-1000:0.%3' }, { name: 'x', target: 'quick-10:0.%1' }] } } }
test('by the target the server handed back; else by the tmux session the name opened; never a prefix of another name', () => {
  assert.equal(startedLine(d, 'quick-1000:0.%3', 'quick-1000')?.name, 'quick-1000')
  assert.equal(startedLine(d, null, 'quick-1000')?.name, 'quick-1000')
  assert.equal(startedLine(d, 'quick-1000:0.%7', 'quick-1000')?.name, 'quick-1000')
  assert.equal(startedLine(d, null, 'quick-1'), undefined)
  assert.equal(startedLine(null, 'a:0.%1', 'a'), undefined)
})

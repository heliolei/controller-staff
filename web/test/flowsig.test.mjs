// B287: the Flow view is drawn again when the board line behind a node becomes known or changes, not only when its nodes or
// messages do: the tie of a branch to a parent woken a moment ago depends on it. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flowSig } from '../src/lib/flowsig.ts'

const d = { edges: [], nodes: [{ id: 'beta @ /w/beta', status: 'idle' }, { id: 'algo-b @ /w/algo-b', status: 'idle' }] }
const beta = { role: 'beta', parent: null, target: 'beta:1.%1' }, algo = { role: 'algo-b', parent: 'beta', target: 'algo-b:1.%2' }
const by = m => n => m[n.id.split(' ')[0]]

test('the same nodes, the parent\'s line known one poll later: drawn again, then left alone', () => {
  const before = flowSig('800x500', d, by({ 'algo-b': algo })), after = flowSig('800x500', d, by({ 'algo-b': algo, beta }))
  assert.notEqual(before, after)
  assert.equal(after, flowSig('800x500', d, by({ 'algo-b': { ...algo }, beta: { ...beta } })))
})
test('a new parent, a new pane, a new status, another box size each count', () => {
  const all = { 'algo-b': algo, beta }, s = flowSig('800x500', d, by(all))
  assert.notEqual(s, flowSig('800x500', d, by({ ...all, 'algo-b': { ...algo, parent: 'gamma' } })))
  assert.notEqual(s, flowSig('800x500', d, by({ ...all, beta: { ...beta, target: 'beta:2.%9' } })))
  assert.notEqual(s, flowSig('800x500', { ...d, nodes: [{ ...d.nodes[0], status: 'busy' }, d.nodes[1]] }, by(all)))
  assert.notEqual(s, flowSig('801x500', d, by(all)))
})

// #225: the Overview's Sessions table as a tree (lib/tabletree.ts). Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tableRows } from '../src/lib/tabletree.ts'

const line = (name, role, parent = null) => ({ name, role, parent, status: 'idle', pid: 1, cwd: role, target: 't', since: '', last: '', title: '', state: '', sid: name })
const zz = (role, name, parent = null) => ({ role, name, parent, cwd: role, last: null, days: null, sid: null, title: '', state: '' })
const show = w => tableRows(w).map(x => `${x.g.cols.join('')}${x.path.length ? x.path.join('>') + '>' : ''}${x.name} [${x.role}]${x.from ? ' from ' + x.from : ''}`)

// a head workspace's table: two branches of research listed as peers
const head = () => ({ root: '/w', tmux: 'w', lines: [line('hub', 'controller'), line('api-reference-pass', 'oss'), line('background-survey', 'research'),
  line('csb-standby', 'csb'), line('fix1-standby', 'fix1'), line('fix2-standby', 'fix2'), line('monitor-standby', 'monitor'),
  line('figure-4-colors-from-research', 'research-figure-4-colors', 'research'), line('reader-notes-from-research', 'research-reader-notes', 'research'), line('pipeline-intake', 'intake')] })

test('branches sit under their parent with short names and roles, the rest as before', () => {
  assert.deepEqual(show(head()), ['hub [controller]', 'api-reference-pass [oss]', 'background-survey [research]', '├figure-4-colors [figure-4-colors]',
    '└reader-notes [reader-notes]', 'csb-standby [csb]', 'fix1-standby [fix1]', 'fix2-standby [fix2]', 'monitor-standby [monitor]', 'pipeline-intake [intake]'])
  const r = tableRows(head())
  assert.equal(r[2].g.stem, true); assert.equal(r[3].g.stem, false)
  assert.equal(r.length, 10)   // every session once
})

test('a workspace without branches keeps its order and draws nothing', () => {
  const w = { root: '/w', tmux: 'w', lines: [line('b', 'b'), line('ctl', 'controller'), line('a', 'a')] }
  assert.deepEqual(show(w), ['ctl [controller]', 'a [a]', 'b [b]'])
  assert.ok(tableRows(w).every(x => !x.g.stem))
})

test('parent asleep: its branches are rows at the top level, full names, and say where they came from', () => {
  const w = head(); w.lines = w.lines.filter(l => l.role !== 'research'); w.asleep = [zz('research', 'background-survey')]
  const s = show(w)
  assert.ok(s.includes('figure-4-colors-from-research [research-figure-4-colors] from research'))
  assert.ok(s.includes('reader-notes-from-research [research-reader-notes] from research'))
  assert.ok(tableRows(w).every(x => x.g.cols.length === 0 && !x.g.stem))
})

test('a branch of a branch: one level further in', () => {
  const w = { root: '/w', tmux: 'w', lines: [line('ctl', 'controller'), line('fix1', 'fix1'), line('test-from-fix1', 'fix1-test', 'fix1'), line('deep-from-fix1-test', 'fix1-test-deep', 'fix1-test')] }
  assert.deepEqual(show(w), ['ctl [controller]', 'fix1 [fix1]', '└test [test]', ' └deep [deep]'])
})

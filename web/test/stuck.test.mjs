// #148: the three lines of the stuck-proc card. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stuckLines } from '../src/lib/stuck.ts'

test('D state on a mount: who, why with the D duration (not the process age), the advice and its commands', () => {
  const l = stuckLines({ count: 1, warn: true, comm: 'claude', pid: 21, state: 'D', etime_h: 14.9, d_h: 3, samples: 3, session: 'issue12-x', workspace: '~/ws/a',
    cause: 'mount', mount: '/Users/u/Sync Files', fstype: 'fuse.syncdrive', wchan: 'request_wait_answer', advice: 'Look at the mount first.', cmds: ["findmnt '/Users/u/Sync Files'", "fusermount -uz '/Users/u/Sync Files'"] })
  assert.equal(l.who, 'issue12-x · ~/ws/a (claude pid 21)')
  assert.equal(l.why, 'in D state for 3 h (3 samples in a row), waiting on the mount /Users/u/Sync Files (fuse.syncdrive); it blocks hibernate')
  assert.ok(!l.why.includes('14.9'))
  assert.equal(l.todo, 'Look at the mount first.')
  assert.equal(l.cmds.length, 2)
})

test('D state first seen this hour, no cause: says under 1 h and where it is stuck', () => {
  const l = stuckLines({ count: 2, warn: true, comm: 'node', pid: 41, state: 'D', d_h: 0, samples: 3, wchan: 'io_schedule', session: 'fix2-standby', cause: 'unknown', advice: 'x', cmds: [] })
  assert.equal(l.why, 'in D state for under 1 h (3 samples in a row), stuck in io_schedule; it blocks hibernate (+1 more in notes/health/stuck-procs.json)')
})

test('leftover search: running time is the process age', () => {
  const l = stuckLines({ count: 1, warn: true, comm: '2.1.309', pid: 51, state: 'R', etime_h: 5.2, session: 'web-main', workspace: '~/web-app', cause: 'leftover', advice: 'Check first.', cmds: ['systemctl --user status 51', 'kill 51'] })
  assert.equal(l.why, 'a file search left behind, running 5.2 h; it holds CPU and disk')
  assert.deepEqual(l.cmds, ['systemctl --user status 51', 'kill 51'])
})

test('a reading older than #148 still gives three lines', () => {
  const l = stuckLines({ count: 1, warn: true, comm: 'claude', state: 'D', etime_h: 14.9 })
  assert.equal(l.who, 'claude (session not identified)')
  assert.equal(l.why, 'in D state, cause unknown; it blocks hibernate')
  assert.match(l.todo, /stuck-procs\.json/)
  assert.deepEqual(l.cmds, [])
})

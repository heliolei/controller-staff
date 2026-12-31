// #212: a line put to sleep from the board turns into an asleep row at once; line-sleep's reasons shown in English. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dropExited, withSlept } from '../src/lib/live.ts'
import { sleepReason, sleepWarning } from '../src/lib/sleepReason.ts'

const line = (o = {}) => ({ name: 'stats-harmean', status: 'idle', pid: 42, sid: 'S1', cwd: '_lines/line1', role: 'line1', target: 's:1.%9', since: '', last: '', title: 'demo', state: 'assigned', fresh: false, ...o })
const board = (lines, asleep = []) => ({ generated: 'g0', workspaces: { W: { lines, asleep }, X: { lines: [line({ pid: 7, role: 'line1' })], asleep: [] } } })
const slept = (o = {}) => ({ 'W/line1': { ws: 'W', role: 'line1', pid: 42, at: 1796820000000, gen: 'g0', by: 'manual', ...o } })

test('a slept line leaves the session list and shows as an asleep row with its title, state and conversation', () => {
  const b = withSlept(board([line(), line({ pid: 43, role: 'line2', name: 'other' })], [{ role: 'controller', cwd: '.', last: 1, days: 3, sid: null, title: '', state: '' }]), slept())
  const w = b.workspaces.W
  assert.deepEqual(w.lines.map(l => l.pid), [43])
  const a = w.asleep.find(x => x.role === 'line1')
  assert.equal(a.sid, 'S1'); assert.equal(a.title, 'demo'); assert.equal(a.state, 'assigned'); assert.equal(a.by, 'manual'); assert.equal(a.slept, 1796820000); assert.equal(a.days, 0)
  assert.equal(w.asleep.length, 2)
  assert.equal(b.workspaces.X.lines.length, 1)   // another workspace's line with the same role is untouched
})
test('an asleep row the collector already had for that role is replaced, not doubled', () => {
  const b = withSlept(board([line()], [{ role: 'line1', cwd: '/w/_lines/line1', last: 1, days: 9, sid: 'OLD', title: '', state: '' }]), slept({ by: 'workspace' }))
  const rows = b.workspaces.W.asleep.filter(x => x.role === 'line1')
  assert.equal(rows.length, 1); assert.equal(rows[0].sid, 'S1'); assert.equal(rows[0].by, 'workspace')
})
test('nothing to lay over (pid no longer listed, unknown workspace, no sleeps) gives back the same board', () => {
  const b0 = board([line({ pid: 99 })])
  assert.equal(withSlept(b0, slept()), b0)
  assert.equal(withSlept(b0, {}), b0)
  assert.equal(withSlept(b0, slept({ ws: 'nope' })), b0)
})
test("line-sleep's reasons by code, in English; the draft it quotes is kept", () => {
  assert.equal(sleepReason(7, '正在跑一轮(不是 idle)'), 'a turn is running (not idle)')
  assert.equal(sleepReason(9, '输入框有没发出的草稿(或画面里没有输入框):❯ half a thought'), 'its input box holds an unsent draft (or shows no input box): ❯ half a thought')
  assert.match(sleepReason(6, '不在 tmux 窗格里(用户自己终端开的?)⇒ 要人在那个终端里 /exit;本命令只睡 tmux 里的线'), /own terminal/)
  assert.match(sleepReason(6, '是后台(bg)会话,不在 tmux 窗格里 ⇒ 不归本命令;要睡就 claude stop / 在网页里关'), /background \(bg\)/)
  assert.equal(sleepReason(2, 'line1 已经睡着(书签 ~/x)'), 'already asleep')
  assert.equal(sleepReason(14, 'claude 问后台任务怎么办(没确认 c),已按 Esc 收回,线照旧醒着'), 'Claude Code asked what to do with its background work (not confirmed): closed with Esc, the line stays awake')
  assert.equal(sleepReason(99, '没见过的原因'), '没见过的原因')
  assert.equal(sleepReason(7, ''), '')
})
test('the warnings (no code) by their wording; a whole-workspace skip (code 20) reads like its warning; unknown ones as they came', () => {
  assert.equal(sleepWarning('挂着 1 个后台进程(Bash 工具 run_in_background / Monitor;睡了就跟着结束)'), '1 background process running (a Bash tool run_in_background / Monitor); they end with the session')
  assert.match(sleepWarning('挂着 2 个后台进程(…)'), /^2 background processes/)
  assert.match(sleepWarning('注册表报挂着后台 shell(status=shell;睡了就跟着结束)'), /background shell/)
  assert.equal(sleepWarning('挂着定时唤醒(ScheduleWakeup,12 分钟后到期;睡了就不会再醒来跑)'), 'a scheduled wake-up (ScheduleWakeup) is due in 12 min; asleep, it will not wake to run it')
  assert.match(sleepWarning('会话里建过 2 个定时任务(CronCreate),只删了 0 个(会话内的定时任务随会话结束而丢)'), /created 2 scheduled tasks \(CronCreate\) and deleted 0/)
  assert.equal(sleepWarning('工单未交付(state=assigned:demo),总控在等它回报'), 'its work order is not delivered (assigned: demo); the controller waits for its report')
  assert.match(sleepWarning('员工线 line1 醒着、工单未交付(state=assigned),交付时要回报给总控'), /^staff line line1 is awake/)
  assert.equal(sleepReason(20, '要确认:工单未交付(state=无:),总控在等它回报'), 'its work order is not delivered (no state); the controller waits for its report')
  assert.equal(sleepWarning('别的'), '别的')
})
test('v0.1.185: a line health already found exited (dropped) still turns into its asleep row when the sleep is laid over first', () => {
  const b = dropExited(withSlept(board([line()]), slept()), [42])
  assert.equal(b.workspaces.W.lines.length, 0)
  assert.ok(b.workspaces.W.asleep.some(x => x.role === 'line1' && x.sid === 'S1'))
})
test("line-sleep v4.91's reason codes (why / warn_codes) come first; the wording still supplies the numbers", () => {
  assert.equal(sleepReason(15, '发 /exit 前一刻输入框里有人打了字,一个字没打、没关', 'typed-before-exit'), 'someone typed into its input box just before /exit: nothing was typed, it stays awake')
  assert.equal(sleepReason(6, '不在 tmux 窗格里(或窗格 / 会话不唯一)', 'pane-not-unique'), 'its tmux pane / session is not unique')
  assert.equal(sleepReason(9, '输入框有没发出的草稿(或画面里没有输入框):❯ hi', 'draft'), 'its input box holds an unsent draft: ❯ hi')
  assert.match(sleepReason(9, 'x', 'no-input-box'), /no input box/)
  assert.equal(sleepReason(2, 'line1 已经睡着(书签 ~/x)', 'already-asleep'), 'already asleep')
  assert.equal(sleepReason(20, '挂着定时唤醒(ScheduleWakeup,7 分钟后到期;睡了就不会再醒来跑)', 'wakeup'), 'a scheduled wake-up (ScheduleWakeup) is due in 7 min; asleep, it will not wake to run it')
  assert.equal(sleepWarning('挂着 3 个后台进程(…)', 'bg-procs'), '3 background processes running (a Bash tool run_in_background / Monitor); they end with the session')
  assert.equal(sleepReason(15, '发 /exit 前…'), 'someone typed into its input box just before /exit: nothing was typed, it stays awake')   // no why: by code
})

test('#221 a family: the confirmation line and the three family reasons are in English', async () => {
  const { sleepWarning, sleepReason } = await import('../src/lib/sleepReason.ts')
  assert.equal(sleepWarning('连同 2 条附属线一起睡:line1-a(a-from-line1)、line1-b(b-from-line1)(附属线先睡,line1 最后)', 'branches-awake'),
    'sleeps together with its 2 branch lines: line1-a (a-from-line1), line1-b (b-from-line1)')
  assert.match(sleepReason(22, '一家子里有睡不了的,整组都不睡(…)', 'family-blocked'), /none of them does/)
  assert.match(sleepReason(0, '附属线还醒着:line1-a', 'branch-awake'), /branch lines are still awake/)
  assert.match(sleepReason(23, '附属线 line1-a 没睡下', 'family-partial'), /stopped there/)
})

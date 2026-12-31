// #189: the Chat page's day separators and outline: day labels, the outline's day groups (index rows older than the
// page, then the page's own prompts), the two-line snippet, and the row ▸ marks. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { atRow, outline, plain, snippet } from '../src/lib/outline.ts'
import { dayKey, dayLabel } from '../src/lib/time.ts'

const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString()   // a local time as the transcript's UTC stamp

test('a day label is the English weekday and month-day of the local day; a bad stamp gives none', () => {
  assert.equal(dayLabel(at(2026, 11, 23, 10, 57)), 'Mon 11-23')
  assert.equal(dayLabel(at(2026, 11, 20, 0, 5)), 'Fri 11-20')
  assert.equal(dayKey(at(2026, 11, 23, 23, 59)), '2026-11-23')
  assert.equal(dayKey(at(2026, 11, 24, 0, 1)), '2026-11-24')
  assert.equal(dayLabel('nonsense'), ''); assert.equal(dayKey(undefined), '')
})

test('the snippet is the first two lines as written, cut at 40 characters; paste tags are dropped', () => {
  assert.equal(snippet('第一行\n\n第二行\n第三行'), '第一行\n第二行')
  const long = '我有一个小问题，就是说我们能否在这个 terminal 或者是 chat 页面显示一下每条信息的一个时间？'
  assert.equal(snippet(long), [...long].slice(0, 40).join('').trimEnd() + '…')
  assert.equal(snippet('嗯，那个，就是说我想问'), '嗯，那个，就是说我想问')   // no filler words removed
  assert.equal(plain('<pasted_content id="1">pasted</pasted_content>'), 'pasted')
})

test('the outline lists own prompts only, by day; index rows count only before the page begins', () => {
  const msgs = [
    { role: 'user', text: '页面里的第一句', ts: at(2026, 11, 23, 9, 0), own: true },
    { role: 'assistant', text: 'ok', ts: at(2026, 11, 23, 9, 1) },
    { role: 'user', text: 'Another Claude session sent a message: …', ts: at(2026, 11, 23, 9, 2) },
    { role: 'tool', text: 'Bash ls', ts: at(2026, 11, 23, 9, 3) },
    { role: 'user', text: '第二句', ts: at(2026, 11, 23, 9, 4), own: true },
  ]
  const index = [
    { ts: at(2026, 11, 20, 8, 0), text: '三天前' }, { ts: at(2026, 11, 20, 9, 30), text: '三天前下午' },
    { ts: at(2026, 11, 23, 9, 0), text: '页面里的第一句' }, { ts: at(2026, 11, 23, 9, 4), text: '第二句' },
  ]
  const days = outline(msgs, index)
  assert.deepEqual(days.map(d => d.label), ['Fri 11-20', 'Mon 11-23'])
  assert.deepEqual(days[0].items.map(x => [x.i, x.hm, x.snip]), [[null, '08:00', '三天前'], [null, '09:30', '三天前下午']])
  assert.deepEqual(days[1].items.map(x => [x.i, x.hm]), [[0, '09:00'], [4, '09:04']])
  assert.deepEqual(outline(msgs).flatMap(d => d.items.map(x => x.i)), [0, 4])   // no index yet: the page alone
  // #205: no page (a terminal tab, its Chat never opened): the whole index, every row a jump by time
  assert.deepEqual(outline([], index).flatMap(d => d.items.map(x => [x.i, x.snip])), [[null, '三天前'], [null, '三天前下午'], [null, '页面里的第一句'], [null, '第二句']])
})

test('▸ is the last prompt whose top is above the reading line', () => {
  const tops = [0, 300, 900, 2000]
  assert.equal(atRow(tops, -1), -1); assert.equal(atRow(tops, 0), 0); assert.equal(atRow(tops, 899), 1)
  assert.equal(atRow(tops, 900), 2); assert.equal(atRow(tops, 99999), 3); assert.equal(atRow([], 5), -1)
})

// #190: each prompt carries its answer's first line; stars pick the prompts the "★" view lists
test('a prompt row carries its answer and its star; starred lists only those', async () => {
  const { hover } = await import('../src/lib/outline.ts')
  const msgs = [
    { role: 'user', text: '页面里的问', ts: at(2026, 11, 24, 9, 0), own: true, reply: '完成:已改' },
    { role: 'assistant', text: '完成:已改\n\n细节', ts: at(2026, 11, 24, 9, 1) },
    { role: 'user', text: '没回的问', ts: at(2026, 11, 24, 9, 4), own: true },
  ]
  const index = [{ ts: at(2026, 11, 20, 8, 0), text: '旧问', reply: '旧答' }]
  const stars = new Set([at(2026, 11, 20, 8, 0), at(2026, 11, 24, 9, 4)])
  const all = outline(msgs, index, stars).flatMap(d => d.items)
  assert.deepEqual(all.map(x => [x.snip, x.reply, x.star]), [['旧问', '旧答', true], ['页面里的问', '完成:已改', false], ['没回的问', '', true]])
  assert.equal(hover(all[1]), '页面里的问\n\n↳ 完成:已改'); assert.equal(hover(all[2]), '没回的问')
  const only = outline(msgs, index, stars, true)
  assert.deepEqual(only.map(d => [d.label, d.items.map(x => x.snip)]), [['Fri 11-20', ['旧问']], ['Tue 11-24', ['没回的问']]])
  assert.deepEqual(outline(msgs, index, new Set(), true), [])
})

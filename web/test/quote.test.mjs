// #207: the Terminal view's "Quote into prompt": unwrap() rejoins the hard-wrapped lines of a selection, quote() wraps
// them in “ ” (#213). Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quote, unwrap } from '../src/lib/quote.ts'

test('a Chinese paragraph wrapped by the terminal joins back without spaces; the shared indent goes', () => {
  const sel = '  这个改动只动页面侧，不动 ttyd 那一侧的脚本，\n  所以用户刷新一下就能试到，不用重启终端。   \n'
  assert.equal(unwrap(sel), '这个改动只动页面侧，不动 ttyd 那一侧的脚本，所以用户刷新一下就能试到，不用重启终端。')
})

test('an English paragraph joins with one space; a blank line stays as one paragraph break', () => {
  const sel = '  The board reads the file on every request,\n  so a change is live at once.\n\n\n  Second paragraph\n  here.'
  assert.equal(unwrap(sel), 'The board reads the file on every request, so a change is live at once.\n\nSecond paragraph here.')
})

test('list items stay on their own lines; an item\'s wrapped tail (more indented) joins the item', () => {
  const sel = 'Steps:\n- first item that wraps\n  onto a second line\n- second item\n* star item\n12. numbered item\n3.14 is not an item and joins'
  assert.equal(unwrap(sel), 'Steps:\n- first item that wraps onto a second line\n- second item\n* star item\n12. numbered item\n3.14 is not an item and joins')
})

test('table and frame rows (box-drawing characters) are kept line by line', () => {
  const sel = '  ┌──────┬────┐\n  │ 名称 │ 值 │\n  ├──────┼────┤\n  │ a    │ 1  │\n  └──────┴────┘\n  表后的一句'
  assert.equal(unwrap(sel), '┌──────┬────┐\n│ 名称 │ 值 │\n├──────┼────┤\n│ a    │ 1  │\n└──────┴────┘\n表后的一句')
})

test('mixed Chinese and English: CJK to CJK joins directly, a Latin edge on either side gets a space', () => {
  assert.equal(unwrap('我们能否在这个 terminal\n页面显示时间？还是只在 Chat\nview 里显示，\n然后再说'),
    '我们能否在这个 terminal 页面显示时间？还是只在 Chat view 里显示，然后再说')
  assert.equal(unwrap('结尾是中文\nEnglish start'), '结尾是中文 English start')
})

test('#219: half-width punctuation at a wrap in Chinese text joins without a space; English keeps its space', () => {
  assert.equal(unwrap('  …这套设计,\n  然后再说'), '…这套设计,然后再说')
  assert.equal(unwrap('分两步:\n先立单'), '分两步:先立单')
  assert.equal(unwrap('先立单;\n再修'), '先立单;再修')
  assert.equal(unwrap('修好了.\n下一张'), '修好了.下一张')
  assert.equal(unwrap('见上一张(#213)\n里的观察'), '见上一张(#213)里的观察')
  assert.equal(unwrap('用户的中文正文\n(半角标点)'), '用户的中文正文(半角标点)')
  assert.equal(unwrap('最后一句\n, 接着'), '最后一句, 接着')
  assert.equal(unwrap('The board reads the file,\nso a change is live.'), 'The board reads the file, so a change is live.')
  assert.equal(unwrap('see the note (below).\nThen go on'), 'see the note (below). Then go on')
  assert.equal(quote('  就按这三类显示成睡着,\n  其余算关闭不显示   \n'), '“就按这三类显示成睡着,其余算关闭不显示”')
})

test('quote() wraps the text in “ ” with nothing after it (#213); paragraphs stay inside one pair; nothing selected gives ""', () => {
  assert.equal(quote('  就按「有书签、没交付、总控」这三类才显示成睡着，\n  其余算关闭不显示   \n'), '“就按「有书签、没交付、总控」这三类才显示成睡着，其余算关闭不显示”')
  assert.equal(quote('  第一段第一行\n  第二行\n\n  - item'), '“第一段第一行第二行\n\n- item”')
  assert.equal(quote('  \n \n'), '')
  assert.equal(quote(''), '')
  assert.equal(quote('a\r\nb'), '“a b”')
})

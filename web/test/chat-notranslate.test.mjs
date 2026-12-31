// #186: the Chat view's per-message translation (#90) is gone. Chat.tsx is TSX, which node's type stripping does not
// load, so this reads the sources: a message renders as `msg <role>` with its markdown and time and nothing else, and
// no picker, endpoint call or stored language is left. Run: npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = p => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8')
const chat = src('components/workspace/Chat.tsx')

test('a chat message renders without translation controls: class msg + role, markdown + time, no title or spinner', () => {
  const msg = chat.match(/const Msg = memo\(function Msg\(([\s\S]*?)\n\}\)/)
  assert.ok(msg, 'Msg component not found')
  assert.match(msg[1], /\{ m(, i)? \}: \{ m: ChatMsg(; i: number)? \}/)   // i: the row number, for the outline (#189)
  assert.match(msg[1], /className=\{cn\('msg', m\.role\)\}/)
  assert.match(msg[1], /md\(m\.text\)/)
  assert.match(msg[1], /<span class=ts>' \+ hhmm\(m\.ts\)/)
  assert.doesNotMatch(msg[1], /title=|trwait|lang/)
  assert.match(msg[1], /data-i=\{m\.own \? i : undefined\}/)   // the only data-i left marks an outline target (#189)
})

test('no language picker, /api/translate call or translate preference is left', () => {
  assert.doesNotMatch(chat, /<select|className="tr"|译|原文|\/api\/translate|trLang|trCache|trVisible/)
  for (const p of ['store/prefs.ts', 'store/index.ts', 'lib/api.ts']) assert.doesNotMatch(src(p), /trLang|setTrLang|csbTr|translate/, p)
  assert.doesNotMatch(src('styles/global.css'), /\.chat \.tr\b|trwait|tr-spin/)
})

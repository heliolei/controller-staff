// #207: "Quote into prompt" on the Terminal view's right-click menu. Claude Code's renderer hard-wraps a reply to the
// terminal width and indents it, so a selection arrives as short indented lines. unwrap() puts the paragraphs back
// together; quote() wraps the result in “ ” for the prompt (not sent: the user writes the question around it).
//   - trailing blanks go; the indent shared by all non-blank lines goes
//   - consecutive plain lines join into one paragraph: CJK end + CJK start join directly, anything else with one space;
//     half-width punctuation in Chinese text counts as CJK (#219): a line ending in , . ; : ! ? ) ] } etc. joins directly
//     when the character before it or the next line's first is CJK, and a line starting with one (or an opening
//     bracket) joins directly after a CJK end; Latin word + Latin word, CJK + Latin word and Latin word + CJK keep a space
//   - blank lines stay as paragraph breaks (a run of them counts as one)
//   - a line starting "- ", "* " or "12." starts its own line, and a more-indented plain line after it joins it (the
//     item's wrapped tail); a line holding box-drawing characters (tables, frames) is never joined either way

// Han, kana, Hangul, and the CJK / full-width punctuation blocks
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef\u2018\u2019\u201c\u201d\u2026\u2014]/u
const BOX = /[\u2500-\u257f]/
const ITEM = /^\s*(?:[-*]\s|\d+[.)](?:\s|$))/
const indent = (l: string) => l.length - l.trimStart().length

const PUNCT = /[,.;:!?()[\]{}]/

const glue = (a: string, b: string) => {
  const ac = [...a], last = ac[ac.length - 1] || '', prev = ac[ac.length - 2] || '', first = [...b][0] || ''
  const direct = (CJK.test(last) && (CJK.test(first) || PUNCT.test(first)))
    || (PUNCT.test(last) && (CJK.test(prev) || CJK.test(first)))
  return direct ? a + b : a + ' ' + b
}

export function unwrap(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+$/, ''))
  const filled = lines.filter(l => l)
  if (!filled.length) return ''
  const cut = Math.min(...filled.map(indent))
  const out: string[] = []
  let open: 'para' | 'item' | null = null, itemIndent = 0   // what the last output line is, if it can take more
  for (const raw of lines) {
    const l = raw.slice(cut)
    if (!l) { if (out.length && out[out.length - 1] !== '') out.push(''); open = null; continue }
    const box = BOX.test(l), item = !box && ITEM.test(l)
    if (box) { out.push(l); open = null; continue }
    if (item) { out.push(l); open = 'item'; itemIndent = indent(l); continue }
    if (open === 'para' || (open === 'item' && indent(l) > itemIndent)) { out[out.length - 1] = glue(out[out.length - 1], l.trimStart()); continue }
    out.push(l); open = 'para'
  }
  while (out.length && out[out.length - 1] === '') out.pop()
  return out.join('\n')
}

// #213: inside left/right double quotes, inline, so it stands apart from the user's own words wherever the cursor is
// (a Markdown "> " quote ran together with them in Claude Code's prompt); '' when nothing to quote
export function quote(text: string): string {
  const u = unwrap(text)
  return u ? '\u201c' + u + '\u201d' : ''
}

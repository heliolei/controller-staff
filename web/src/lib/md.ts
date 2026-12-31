// Small markdown for Chat and the session card, moved from app.html as it was: fenced code, headings, GFM tables, lists,
// inline code, bold, links. Other text stays as typed (pre-wrap). Input is escaped first; only http(s) links become <a>.
// TeX math (#9) goes through KaTeX, now the npm package bundled into dist/ (no CDN).
import katex from 'katex'

export const esc = (x: unknown) => String(x ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
export const escA = (x: unknown) => esc(x).replace(/"/g, '&quot;')
// inline only: the session card's one-liners
export const mdi = (x: string) => esc(x).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')

// #206: a file tab renders a Markdown file with relative links and images. Its hooks get the written target (entities
// decoded) and answer the HTML to put there, or null to leave the text as the Chat view would. Chat passes none.
export interface MdHooks { link?: (href: string, text: string) => string | null; img?: (src: string, alt: string) => string | null }
let hooks: MdHooks | undefined
const unesc = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export function mdInline(t: string): string {
  const st: string[] = [], put = (h: string) => '\u0001' + (st.push(h) - 1) + '\u0001'
  t = t.replace(/`([^`\n]+)`/g, (_m, c) => put('<code>' + c + '</code>'))
  const a = (u: string, x: string) => '<a href="' + u.replace(/"/g, '&quot;') + '" target=_blank rel=noopener>' + x + '</a>'
  if (hooks?.img) { const h = hooks.img; t = t.replace(/!\[([^\]\n]*)\]\(([^\s)]+)(?:\s+"[^"\n]*")?\)/g, (m, x, u) => { const r = h(unesc(u), x); return r == null ? m : put(r) }) }
  if (hooks?.link) { const h = hooks.link; t = t.replace(/\[([^\]\n]+)\]\(([^\s)]+)(?:\s+"[^"\n]*")?\)/g, (m, x, u) => { const r = h(unesc(u), x); return r == null ? m : put(r) }) }
  t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, x, u) => put(a(u, x)))
  t = t.replace(/https?:\/\/[^\s<\u0001\u0003]+/g, u => { const m = u.match(/[.,;:!?)\]）。，；：、]+$/), tail = m ? m[0] : ''; u = u.slice(0, u.length - tail.length); return put(a(u, u)) + tail })
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
  for (let i = 0; i < 3 && t.includes('\u0001'); i++) t = t.replace(/\u0001(\d+)\u0001/g, (_m, i) => st[+i])
  return t
}

export function mdCells(r: string): string[] {
  r = r.trim().replace(/^\|/, '').replace(/\|$/, '')
  const out: string[] = []; let cur = '', code = false
  for (let i = 0; i < r.length; i++) {
    const ch = r[i]
    if (ch === '\\' && r[i + 1] === '|') { cur += '|'; i++; continue }
    if (ch === '`') code = !code
    if (ch === '|' && !code) { out.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  out.push(cur.trim()); return out
}

// $…$, $$…$$, \(…\), \[…\] are cut out of the raw text before escaping, so `<`, `&` and a `\|` inside a table row reach
// KaTeX intact. Code spans and fenced code are skipped. Single `$` follows pandoc: no space after the opening `$`, none
// before the closing one, no digit right after it ("$5 and $10" stays text); no backtick inside. An escape pair (`\|`, `\,`)
// may end the formula (#118).
interface MathPart { tex: string; disp: boolean }
const MATH_RE = /(```[\s\S]*?```|`[^`\n]+`)|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([^\n]+?)\\\)|(?<![\\$])\$(?=[^\s$])((?:\\.|[^$\\\n`])+?)(?<!\s)\$(?!\d)/g

export function mathOut(t: string, ms: MathPart[]): string {
  return t.replace(MATH_RE, (m, code, d1, d2, i1, i2) => code ? m : '\u0003' + (ms.push({ tex: d1 ?? d2 ?? i1 ?? i2, disp: d1 != null || d2 != null }) - 1) + '\u0003')
}

export function mathHtml(o: MathPart): string {
  // output:'html' only: the hidden MathML copy would double the text in a selection (copy / attach as context)
  try { return katex.renderToString(o.tex, { displayMode: o.disp, throwOnError: false, output: 'html' }) } catch { /* shown as code below */ }
  return '<code class=tex>' + esc(o.disp ? '$$' + o.tex + '$$' : '$' + o.tex + '$') + '</code>'
}

export function md(src: unknown, h?: MdHooks): string {
  const was = hooks; hooks = h
  try { return mdBody(src) } finally { hooks = was }
}
function mdBody(src: unknown): string {
  const ms: MathPart[] = []
  let t = esc(mathOut(String(src ?? ''), ms)).replace(/\r/g, '')
  const pre: string[] = []
  t = t.replace(/```[\w-]*\n([\s\S]*?)```/g, (_m, c) => '\u0002' + (pre.push('<pre class=code>' + c.replace(/\n$/, '') + '</pre>') - 1) + '\u0002')
  const L = t.split('\n'), out: { b: number; h: string }[] = []
  const isRow = (x: string) => /^\s*\|.*\|\s*$/.test(x), isSep = (x: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(x) && x.includes('-')
  const li = (x: string) => x.match(/^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/)
  for (let i = 0; i < L.length;) {
    const x = L[i]
    let m = x.match(/^\s*\u0002(\d+)\u0002\s*$/)
    if (m) { out.push({ b: 1, h: pre[+m[1]] }); i++; continue }
    if ((m = x.match(/^\s*\u0003(\d+)\u0003\s*$/)) && ms[+m[1]].disp) { out.push({ b: 1, h: mathHtml(ms[+m[1]]) }); i++; continue }
    if ((m = x.match(/^(#{1,6}) (.+)$/))) { out.push({ b: 1, h: '<b class=h>' + mdInline(m[2]) + '</b>' }); i++; continue }
    if (isRow(x) && i + 1 < L.length && isSep(L[i + 1])) {
      const al = mdCells(L[i + 1]).map(c => /^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''), A = (j: number) => al[j] ? ' style="text-align:' + al[j] + '"' : ''
      const head = mdCells(x); let h = '<table><thead><tr>' + head.map((c, j) => '<th' + A(j) + '>' + mdInline(c) + '</th>').join('') + '</tr></thead><tbody>'
      i += 2
      while (i < L.length && isRow(L[i])) { const c = mdCells(L[i]); h += '<tr>' + head.map((_, j) => '<td' + A(j) + '>' + mdInline(c[j] ?? '') + '</td>').join('') + '</tr>'; i++ }
      out.push({ b: 1, h: h + '</tbody></table>' }); continue
    }
    if (li(x)) {
      // nested lists by indentation; a stack of open lists
      const stk: { ind: number; tag: string }[] = []; let h = ''
      while (i < L.length && (m = li(L[i]))) {
        const ind = m[1].replace(/\t/g, '    ').length, ol = /\d/.test(m[2]), tag = ol ? 'ol' : 'ul'
        while (stk.length && ind < stk[stk.length - 1].ind) h += '</li></' + stk.pop()!.tag + '>'
        const top = stk[stk.length - 1]
        if (!top || ind > top.ind) { stk.push({ ind, tag }); h += '<' + tag + (ol && parseInt(m[2]) !== 1 ? ' start=' + parseInt(m[2]) : '') + '><li>' }
        else if (top.tag !== tag) { h += '</li></' + stk.pop()!.tag + '><' + tag + (ol && parseInt(m[2]) !== 1 ? ' start=' + parseInt(m[2]) : '') + '><li>'; stk.push({ ind, tag }) }
        else h += '</li><li>'
        h += mdInline(m[3]); i++
        // lazy continuation: indented non-blank lines that are not list items belong to the item
        while (i < L.length && /^\s+\S/.test(L[i]) && !li(L[i]) && !/\u0002/.test(L[i])) { h += '<br>' + mdInline(L[i].trim()); i++ }
      }
      while (stk.length) h += '</li></' + stk.pop()!.tag + '>'
      out.push({ b: 1, h }); continue
    }
    out.push({ b: 0, h: mdInline(x).replace(/\u0002(\d+)\u0002/g, (_m, k) => pre[+k]) }); i++
  }
  // blocks carry their own spacing: drop blank lines touching a block, no newline next to a block (pre-wrap)
  const keep = out.filter((o, k) => o.b || o.h.trim() !== '' || !((out[k - 1] && out[k - 1].b) || (out[k + 1] && out[k + 1].b)))
  return keep.map((o, k) => (k && !o.b && !keep[k - 1].b ? '\n' : '') + o.h).join('').replace(/\u0003(\d+)\u0003/g, (_m, k) => mathHtml(ms[+k]))
}

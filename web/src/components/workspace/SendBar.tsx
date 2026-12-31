// The send box under a chat: typed into the session's tmux pane exactly as from a terminal (/api/send, bracketed paste
// for context and images). Selections attached as context (#8) and images dropped or pasted (#43) show as chips; ↑ / ↓
// recall earlier prompts like the terminal (#26). Also the terminal side of images and file paths (#43 #71 #72).
import { useEffect, type RefObject } from 'react'
import { useStore } from '@/store'
import type { Tab } from '@/store/tabs'
import { IMG_PER_MSG, IMG_PX, postJ, sendTo, uploadImage } from '@/lib/api'
import { SHELL, droppedURIs, fileURIs, imageFiles, isImageURI, pokeFrame, shellClip, uriName } from '@/lib/shell'
import { cn } from '@/lib/cn'
import { ask } from '../chrome/AskDialog'
import { TTYD } from './Terminal'

export interface Img { name: string; url: string | null; path: string | null; err: string | null; w?: number; h?: number; up?: Promise<void> }

interface Props {
  tab: Tab; ta: RefObject<HTMLTextAreaElement | null>; ctx: string[]; setCtx: (f: (c: string[]) => string[]) => void
  imgs: Img[]; setImgs: (f: (c: Img[]) => Img[]) => void; usage: string; wide: boolean
  dropRef: { current: ((dt: DataTransfer) => void) | null }; hist: () => string[]
  onSent: () => void; beforeSend: () => void; logEnd: () => boolean; logRef: RefObject<HTMLDivElement | null>; onGrow: () => void
}

// per tab: prompts sent from here, the recall index and the draft kept while recalling
const recall = new Map<string, { sent: string[]; hi: number; draft: string }>()

export default function SendBar(p: Props) {
  const { tab, ta } = p, rc = recall.get(tab.id) || (recall.set(tab.id, { sent: [], hi: -1, draft: '' }), recall.get(tab.id)!)
  const refresh = () => p.setImgs(c => [...c])
  function addImages(list: FileList | File[] | null, uris?: string[]) {
    let f: (File | string)[] = [...imageFiles(list), ...(uris || []).filter(isImageURI)]
    if (!f.length) { alert('Only images can be attached (PNG, JPEG, GIF, WebP).'); return }
    p.setImgs(cur => {
      const room = IMG_PER_MSG - cur.length
      if (f.length > room) { alert('Up to ' + IMG_PER_MSG + ' images per message' + (room > 0 ? ': only the first ' + room + ' were attached.' : '.')); f = f.slice(0, Math.max(room, 0)) }
      const add = f.map(file => { const uri = typeof file === 'string', m: Img = { name: uri ? uriName(file) : (file.name || 'pasted image'), url: uri ? null : URL.createObjectURL(file), path: null, err: null }
        m.up = uploadImage(file).then(j => { m.path = j.path; m.w = j.w; m.h = j.h; if (uri) m.url = '/api/image?path=' + encodeURIComponent(j.path) }, e => { m.err = String(e.message || e) }).finally(refresh)
        return m })
      return [...cur, ...add]
    })
    ta.current?.focus()
  }
  useEffect(() => { p.dropRef.current = dt => addImages(dt.files, droppedURIs(fileURIs(dt))) })

  const grow = () => { const t = ta.current!, end = p.logEnd()   // a growing box must not hide the end (#35)
    t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; if (end && p.logRef.current) p.logRef.current.scrollTop = p.logRef.current.scrollHeight; p.onGrow() }
  async function send() {
    const t = ta.current!, typed = t.value.trim(), btn = t.parentElement!.querySelector('button')!
    if (btn.disabled || (!typed && !p.ctx.length && !p.imgs.length)) return   // Enter while a send is under way
    if (useStore.getState().tabs.find(x => x.id === tab.id)?.rsBusy) { alert('This session is being restarted; send again once it is back.'); return }   // #36
    btn.disabled = true
    await Promise.all(p.imgs.map(m => m.up)); const imgs = p.imgs.slice()   // images still uploading (#43)
    if (imgs.some(m => !m.path)) { btn.disabled = false; alert('An image could not be attached: remove it (✕) and send again.'); return }
    p.beforeSend(); const sent = p.ctx.slice(), context = sent.map(q => q.split('\n').map(x => '> ' + x).join('\n')).join('\n\n')
    try {
      const r = await sendTo({ target: tab.t, text: typed, context, images: imgs.map(m => m.path!) })
      if (r.ok) { if (typed) rc.sent.push(typed); rc.hi = -1; t.value = ''; t.style.height = 'auto'; p.setCtx(c => c.slice(sent.length))
        imgs.forEach(m => { if (m.url && !m.path?.startsWith('/api')) URL.revokeObjectURL(m.url) }); p.setImgs(c => c.filter(m => !imgs.includes(m))); p.onSent() }
      else alert('Send failed: ' + r.error)
    } catch (e) { alert('Send failed: ' + e) }
    btn.disabled = false; t.focus()
  }
  const hist = () => { const h = p.hist().slice(); rc.sent.forEach(t => { if (!h.includes(t)) h.push(t) }); return h }
  const put = (v: string) => { const t = ta.current!; t.value = v; grow(); t.setSelectionRange(v.length, v.length) }
  const box = cn('mx-auto max-w-[900px]', p.wide && 'max-w-none')
  return (
    <div className="inp border-t border-line bg-panel px-6 pt-2.5 pb-3">
      <div className={cn('ctx flex flex-wrap gap-1.5', (p.imgs.length || p.ctx.length) && 'mb-2', box)}>
        {p.imgs.map((m, i) => { const big = m.path && Math.max(m.w || 0, m.h || 0) > IMG_PX   // Claude Code will shrink it (#47)
          return <span key={'i' + i} className={cn('chip img', m.err && 'err')} title={m.err || (m.name + (m.w ? ' · ' + m.w + '×' + m.h + ' px' : '') + (big ? ' — Claude Code shrinks it to fit ' + IMG_PX + '×' + IMG_PX + ' px, so fine detail may be lost' : ''))}>
            <img alt="" src={m.url || undefined} /><span className="q">{m.name}</span>
            {m.path ? (big && <span className="n">→ {IMG_PX} px</span>) : <span className="n">{m.err ? 'failed' : 'uploading…'}</span>}
            <span className="x" title="Remove" onClick={() => { if (m.url) URL.revokeObjectURL(m.url); p.setImgs(c => c.filter(x => x !== m)) }}>✕</span></span> })}
        {p.ctx.map((q, i) => { const n = q.split('\n').length
          return <span key={'c' + i} className="chip" title={q}><span className="q">{q.split('\n')[0]}</span>{n > 1 && <span className="n">+{n - 1} lines</span>}
            <span className="x" title="Remove" onClick={() => p.setCtx(c => c.filter((_, j) => j !== i))}>✕</span></span> })}
      </div>
      <div className={cn('box flex items-end gap-2 rounded-md border border-line bg-bg py-2 pr-2.5 pl-3.5 focus-within:border-acc', box)}>
        <textarea ref={ta} rows={1} placeholder="Message this session… (Enter to send, Shift+Enter for a new line, ↑ for earlier prompts)"
          className="max-h-40 min-h-5.5 flex-1 resize-none border-0 bg-transparent text-title leading-normal text-fg outline-none" onInput={grow}
          onPaste={e => { const c = e.clipboardData, f = imageFiles(c && c.files)
            if (f.length && !c.getData('text/plain')) { e.preventDefault(); addImages(f); return }   // copied cells carry text and a picture: keep the text
            if (SHELL && !f.length && !(c && c.getData('text/plain'))) { e.preventDefault(); shellClip().then(r => { if (r.files.length || r.uris.length) addImages(r.files, r.uris) }) } }}   // #77
          onKeyDown={e => {
            const t = e.currentTarget
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); return }
            if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing || t.selectionStart !== t.selectionEnd) return
            const v = t.value, c = t.selectionStart, h = hist()
            if (e.key === 'ArrowUp') { if (v.lastIndexOf('\n', c - 1) >= 0 || !h.length) return
              if (rc.hi < 0) { rc.draft = v; rc.hi = h.length } if (rc.hi === 0) return; e.preventDefault(); put(h[--rc.hi]) }
            else { if (rc.hi < 0 || v.indexOf('\n', c) >= 0) return; e.preventDefault()
              if (++rc.hi >= h.length) { rc.hi = -1; put(rc.draft) } else put(h[rc.hi]) }
          }} />
        <button className="send cursor-pointer rounded-md border-0 bg-acc px-3 py-1.5 text-body text-white disabled:cursor-default disabled:opacity-50" onClick={send}>Send</button>
      </div>
      <div className={cn('usage mt-1.5 truncate font-mono text-meta whitespace-nowrap text-dim empty:hidden', box)} dangerouslySetInnerHTML={{ __html: p.usage }} />
      <div className={cn('hint mt-1.5 text-meta text-dim', box)}>Typed into the session's tmux pane exactly as from a terminal. Drop or paste images to attach them.</div>
    </div>
  )
}

// file paths in a terminal (#71): a click opens the file in its default app
export const termOpen = (t: string, path: string) => postJ('/api/open', { target: t, path }).catch(e => ask({ title: 'Could not open the file', pre: path, body: [String(e.message || e)], cancel: false }))

// images dropped or pasted on a terminal (#43): saved, then each path pasted one at a time so Claude Code has read a
// file before the next arrives; each path ends in a space so paths do not run together off the prompt (#48)
export async function termImages(f: HTMLIFrameElement, d: { files?: File[]; uris?: string[] }) {
  const say = (c: unknown) => { try { f.contentWindow!.postMessage(c, TTYD) } catch { /* frame gone */ } }
  const all: (File | string)[] = [...imageFiles(d.files), ...droppedURIs(d.uris).filter(isImageURI)], files = all.slice(0, IMG_PER_MSG)
  if (all.length > IMG_PER_MSG) alert('Up to ' + IMG_PER_MSG + ' images at a time: only the first ' + IMG_PER_MSG + ' are attached.')
  for (const file of files) {
    try { say({ cs: 'paste', text: (await uploadImage(file)).path + ' ' }); await new Promise(r => setTimeout(r, 400)) }
    catch (e) { alert('Could not attach ' + (typeof file === 'string' ? uriName(file) : (file.name || 'the image')) + ': ' + ((e as Error).message || e)); break }
  }
  pokeFrame(f); f.focus(); say({ cs: 'focus' })
}

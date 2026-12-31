// Multi-window sync (#57): board windows find each other over BroadcastChannel 'csb-board'. Only app windows answer
// "who shows <ws>": a page in a browser tab may sit behind another tab, where the shell never sees its title.
import { raise } from './api'

export const WID = Math.random().toString(36).slice(2, 10)
export const chan = window.BroadcastChannel ? new BroadcastChannel('csb-board') : null
export interface Here { q: 'here'; id: string; wid: string; lock: boolean }
let asks = 0, raises = 0
export const newWin: Record<string, number> = {}

export function findWin(ws: string): Promise<Here | null> {
  return new Promise(res => {
    if (!chan) return res(null)
    const id = WID + '.' + (++asks), got: Here[] = []
    const f = (e: MessageEvent) => { const m = e.data || {}; if (m.q === 'here' && m.id === id) got.push(m) }
    chan.addEventListener('message', f)
    chan.postMessage({ q: 'who', ws, id })
    setTimeout(() => { chan.removeEventListener('message', f); res(got.find(m => m.lock) || got[0] || null) }, 300)
  })
}

// the server finds the window by a unique title for a moment
export function raiseMe() {
  const tok = 'csb-raise-' + WID + (++raises), was = document.title; document.title = tok
  raise(tok).finally(() => { if (document.title === tok) document.title = was })
}

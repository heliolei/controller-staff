// #237 (B301) / #238: the alert when the board server stops answering. Two polls in a row without an answer read as
// "board server down"; whether to say more is judged on the last answer the server gave.
import type { Health } from './types'

const KEY = 'csb-ever-seen'
// #125's judgment (has this machine ever had sessions?), remembered across page loads, so a window opened while the
// server is down still knows. Only "yes" is kept: a machine that has had sessions keeps having had them.
export function rememberSeen(h: Health | null) {
  if (h?.ever_seen === true) try { localStorage.setItem(KEY, '1') } catch { /* no storage: the last answer still counts */ }
}
const seenStored = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
// null: no alert. On a machine without tmux (the server's last answer said so) the Setup status bar already says what
// is missing, and "it may have died with the tmux server" would be wrong. restore: this machine has had sessions (#125;
// a server older than #125 says nothing about it: kept as before), so lost sessions are worth naming.
export function serverDown(last: Health | null, seen = seenStored()): { restore: boolean } | null {
  if (last?.tmux === 'missing') return null
  return { restore: last ? last.ever_seen !== false : seen }
}

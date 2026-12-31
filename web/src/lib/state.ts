// A session's state on two axes (#144, agreed with the user after a survey of all workspaces):
//  - activity, from Claude Code itself (reliable, live): a dialog is open · a reply you have not looked at · running ·
//    dispatched (a work order is on it, no reply yet, #150) · fresh (no reply yet: just /clear-ed, can take new work) · idle with context · no terminal ·
//    starting (#203: Claude Code has reported no state for it yet, so it is neither free nor running);
//  - the ball, from the beacons and the latest report (may lag): your ruling · your review · come and talk · paused by
//    you · retired · the controller's move · another line · a job · standby.
// The lists show the activity as an icon and the ball as a tag; the filter menu groups by both.
import { waitingCount } from './waiting.ts'
import type { Line, Workspace } from './types'

export type Act = 'ask' | 'reply' | 'busy' | 'starting' | 'dispatched' | 'fresh' | 'idle' | 'detached'
export type Ball = 'decide' | 'review' | 'talk' | 'paused' | 'retired' | 'controller' | 'line' | 'job' | 'parked' | null
export interface LineState { act: Act; ball: Ball; tag: string; why: string }
interface Wx { k: 'ask' | 'reply' }

export const ACT_LABEL: Record<Act, string> = {
  ask: 'pick one', reply: 'new reply', busy: 'running', starting: 'starting · no state yet', dispatched: 'dispatched · not started', fresh: 'fresh · ready for work', idle: 'idle · has context', detached: 'no terminal',
}
export const MINE: Ball[] = ['decide', 'review', 'talk']

const NOTHING = /没有(?:新的)?(?:要|等)你|无(?:需|须)你|nothing (?:for|to) you/i
const DECIDE = /裁|拍板|点头|决定|定一下|定哪|选哪|选一|要不要|确认|批准|approve|decide|pick|choose|your call/i
const REVIEW = /审|验收|过目|读|看完|看一下|看看|review|\bread\b/i
const TO_USER = /待用户|等用户|waiting-for-user|待你|等你/i

// which of "your ruling / review / come and talk" a sentence that hands the ball to the user asks for
function mine(t: string): Ball {
  if (NOTHING.test(t)) return null
  return DECIDE.test(t) ? 'decide' : REVIEW.test(t) ? 'review' : 'talk'
}

export function stateOf(l: Line, w: Workspace | undefined, wx: Wx | null): LineState {
  const st = (l.state || '').trim()
  const act: Act = l.status === 'waiting' || wx?.k === 'ask' ? 'ask' : wx?.k === 'reply' ? 'reply' : l.status === 'busy' ? 'busy'
    : l.status === 'starting' ? 'starting'   // #203: not up yet (or held on a first-run / trust screen): never offered as free
    : !l.target ? 'detached' : !l.fresh ? 'idle' : /^assigned/i.test(st) ? 'dispatched' : 'fresh'   // #150: a work order is on it and it has not answered yet
  const b = l.card?.ball, n = waitingCount(w, l.role)   // #156: this line's own items, a staff line's too
  const rulings = n + ' pending ruling' + (n > 1 ? 's' : '') + (l.role === 'controller' ? ' in controller.md' : ' in its beacon.md')
  let ball: Ball = null, why = ''
  if (/^(retired|closed)/i.test(st)) { ball = 'retired'; why = st }
  else if (/^paused/i.test(st)) { ball = 'paused'; why = st }
  else if (!l.fresh && act !== 'busy') {   // a running turn is about to hand the ball on: its last report says nothing now
    if (b?.k === 'you' && (ball = mine(b.why || ''))) why = b.why || ''
    else if (n) { ball = 'decide'; why = rulings }
    else if (TO_USER.test(st) && (ball = mine(st))) why = st
    else if (!b?.k || b.k === 'none') { if (/^delivered/i.test(st) && !/总控收|controller/i.test(st)) { ball = 'review'; why = 'Work order delivered, not closed: ' + st } }
    else if (b?.k === 'controller') { ball = 'controller'; why = b.why || '' }
    else if (b?.k === 'line') { ball = 'line'; why = b.why || '' }
    else if (b?.k === 'job') { ball = 'job'; why = b.why || '' }
    else if (b?.k === 'parked') { ball = 'parked'; why = b.why || '' }
    if (ball === 'decide' && n && why !== rulings) why += '\n' + rulings
  }
  const tag = ball === 'decide' ? 'your ruling' + (n ? ' · ' + n : '') : ball === 'review' ? 'your review' : ball === 'talk' ? 'come and talk'
    : ball === 'paused' ? 'paused' : ball === 'retired' ? 'retired' : ball === 'controller' ? 'controller’s move'
    : ball === 'line' ? 'on ' + (b?.name || 'another line') : ball === 'job' ? 'job running' : ball === 'parked' ? 'standby' : ''
  return { act, ball, tag, why }
}

// the filter menu: All · Waiting on me (dialog / ruling / review / talk) · Running · Ready for new work · Paused or retired
export type Filter = 'all' | 'me' | 'ask' | 'decide' | 'review' | 'talk' | 'running' | 'ready' | 'shelved'
export const FILTERS: { id: Filter; name: string; sub?: boolean }[] = [
  { id: 'all', name: 'All' },
  { id: 'me', name: 'Waiting on me' },
  { id: 'ask', name: 'Pick one (dialog open)', sub: true },
  { id: 'decide', name: 'Your ruling', sub: true },
  { id: 'review', name: 'Your review', sub: true },
  { id: 'talk', name: 'Come and talk', sub: true },
  { id: 'running', name: 'Running' },
  { id: 'ready', name: 'Ready for new work' },
  { id: 'shelved', name: 'Paused or retired' },
]
export function matches(s: LineState, f: Filter): boolean {
  switch (f) {
    case 'all': return true
    case 'me': return s.act === 'ask' || MINE.includes(s.ball)
    case 'ask': return s.act === 'ask'
    case 'decide': case 'review': case 'talk': return s.ball === f
    case 'running': return s.act === 'busy' || s.ball === 'job'
    case 'ready': return s.act === 'fresh'
    case 'shelved': return s.ball === 'paused' || s.ball === 'retired'
  }
}

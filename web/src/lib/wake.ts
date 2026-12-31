// #212: waking an asleep line (#210), shared by its sidebar row and by the tab its session left (the ended placeholder):
// one request per line at a time, and both places show the same "Waking…" and the same answer.
import { wakeAct, type WakeResult } from './api'

let woke: Record<string, WakeResult | 'waking'> = {}
const subs = new Set<() => void>()
const put = (k: string, v: WakeResult | 'waking') => { woke = { ...woke, [k]: v }; subs.forEach(f => f()) }
export const wakeState = () => woke
export const onWake = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const wakeKey = (ws: string, role: string) => ws + '/' + role

export async function wakeLine(ws: string, role: string) {
  const k = wakeKey(ws, role); if (woke[k] === 'waking') return
  put(k, 'waking'); put(k, await wakeAct(ws, role))
}

// #157: a line's "Check": the workspace's own line-clear and line-close, each as a dry run, and how the answer is
// worded. The board frames the verdict in one English sentence; the script's lines are shown as written, never
// translated or rewritten: a second wording would be a second copy of the rule.
import type { ActResult } from './types'

export const CHECKS = [{ verb: 'check-clear', word: 'Clear' }, { verb: 'check-close', word: 'Close' }] as const

export function verdict(word: string, r: ActResult): string {
  if (!r.ran) return `${word}: not checked. ${r.reason || 'no answer'}`
  return r.rc === 0 ? `${word}: nothing stands in the way.` : `${word}: refused (exit ${r.rc}).`
}
const from = (r: ActResult) => `${r.tool || r.verb} --dry-run${r.version ? ' · ' + r.version : ''}`
// the dialog's parts: one verdict per check, then every script's own lines under its command
export function report(rs: { word: string; r: ActResult }[]): { body: string[]; pre: string } {
  return { body: rs.map(x => verdict(x.word, x.r)),
    pre: rs.filter(x => x.r.ran).map(x => `$ ${from(x.r)}\n` + (x.r.cut ? `… ${x.r.cut} more line${x.r.cut === 1 ? '' : 's'} above\n` : '') + (x.r.lines || []).join('\n')).join('\n\n') }
}

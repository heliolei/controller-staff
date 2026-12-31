// #157: what breaks the controller-staff rules in one workspace, for the Overview's "Rule violations" block. Read-only:
// everything comes from readings the page already has (the hourly health readings in /api/health, and board.json);
// nothing is collected for it. Each item says what is wrong and what to do about it. Only rules with a sure reading
// are here: "a delivered order on a line not cleared" and "an instance behind the current release" are left out,
// since a standing line keeps its delivered order until the next dispatch, and a staged release is behind on purpose.
import type { Health, Workspace } from './types'

// B132: the one place that names the guard's accept command; skill/install.sh and the skill both put cs-guard at this path
export const ACCEPT_CMD = '~/.claude/tools/cs-guard/bin/integrity --accept'
export interface Violation { kind: string; scope: 'workspace' | 'platform'; text: string; fix: string }

const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0)
const s = (k: number) => (k === 1 ? '' : 's')

export function violationsOf(w: Workspace | null | undefined, h: Health | null | undefined): Violation[] {
  const out: Violation[] = []
  if (!w || w.other) return out
  const r = w.root ? h?.beacon_lint?.by_root?.[w.root] : undefined
  if (r) {
    const ws = (kind: string, text: string, fix: string) => out.push({ kind, scope: 'workspace', text, fix })
    if (n(r.dead)) ws('dead', `${r.dead} dead pointer${s(r.dead!)} in the beacons`, 'Run _beacons/bin/check-pointers in the workspace; fix each path or move the line to archive/.')
    if (n(r.over)) ws('over', `${r.over} beacon file${s(r.over!)} over the size budget`, 'Run _beacons/bin/beacon-size; move finished items out at the next /save.')
    if (n(r.stored_values)) ws('stored_values', `${r.stored_values} value${s(r.stored_values!)} stored in a beacon`, 'A beacon keeps the command that reads a value, not the value: replace each one.')
    if (n(r.pending_14d)) ws('pending_14d', `${r.pending_14d} ruling${s(r.pending_14d!)} waiting for more than 14 days` + (n(r.oldest_pending_d) ? ` (oldest: ${r.oldest_pending_d} d)` : ''), 'Answer or drop them: see "Waiting for you" in the sidebar.')
    if (n(r.off_layout)) ws('off_layout', `${r.off_layout} file${s(r.off_layout!)} outside the beacon layout`, 'Move them where the layout puts them, or to archive/.')
  }
  const byRole = new Map<string, string[]>()
  for (const l of w.lines || []) if (l.role && l.pid) byRole.set(l.role, [...(byRole.get(l.role) || []), l.name])
  for (const [role, names] of byRole) if (names.length > 1)
    out.push({ kind: 'two_live', scope: 'workspace', text: `${names.length} live sessions in the role directory ${role}: ${names.join(', ')}`,
      fix: 'One role, one session: stop, and let the controller decide which one leaves with /exit.' })
  const f = h?.frozen
  if (f?.warn) out.push({ kind: 'frozen', scope: 'platform', text: 'The frozen files or the release baseline of the controller-staff skill changed' + (f.items?.length ? ': ' + f.items.map(i => `${i.check} (${i.status})`).join(', ') : ''),
    fix: 'Only you accept a new baseline: look at what changed, then ws-sweep --frozen-accept in the head workspace.' })
  const g = h?.guard_integrity
  if (g?.changed) out.push({ kind: 'guard', scope: 'platform', text: `Guard scripts or hooks differ from the accepted baseline: ${g.items?.length || 0} changed`,
    fix: `Look at the change, then ${ACCEPT_CMD}.` })
  return out
}
// has this workspace a reading at all? Without one the block says so instead of "none".
export const hasReadings = (w: Workspace | null | undefined, h: Health | null | undefined) => !!(w && w.root && h?.beacon_lint?.by_root?.[w.root])

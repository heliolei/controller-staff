// The status bar's Claude Code build tag for the shown session (#62), from the server's restart check. #147: no tag
// when the server positively reports the installed build (version === latest), the binary still on disk and the restart
// scope on: then it asks nothing of the user. Every other answer (behind, installed build unknown, binary deleted, scope
// off) keeps the tag as it was; a session that is behind keeps its warning.
import type { RestartCheck } from './types'

export interface VersionTag { text: string; behind: boolean; title: string }

export function versionTag(r: RestartCheck | null | undefined): VersionTag | null {
  if (!r || !r.version) return null
  if (r.latest && r.version === r.latest && !r.deleted && r.scope !== false) return null
  const behind = !!r.latest && r.version !== r.latest
  return {
    behind,
    text: (behind ? 'Running ' + r.version + ' · installed ' + r.latest : 'Claude ' + r.version) + (r.deleted ? ' ⚠' : ''),
    title: (behind ? 'This session still runs the build it was started on; `claude update` reports the installed one. Restart the session to move it.' : 'Claude Code build this session runs; installed: ' + (r.latest || '?')) + (r.deleted ? ' Its binary is already deleted from disk.' : ''),
  }
}

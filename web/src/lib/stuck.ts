// #148: the stuck-proc card says who, why, and what to do. The reading (ws-sweep, hourly) carries the diagnosis; this
// turns it into the three lines. Pure, so `npm test` covers it. Fields past etime_h are missing on a reading or a server
// older than #148: the lines then say what is known and point at the file.
export type StuckProc = {
  count: number; warn: boolean; ts?: string; comm?: string; state?: string; etime_h?: number
  pid?: number; session?: string; workspace?: string; cause?: 'mount' | 'leftover' | 'unknown'; wchan?: string
  d_h?: number; samples?: number; mount?: string; fstype?: string; advice?: string; cmds?: string[]
}

const hours = (h?: number) => h == null ? '' : h < 1 ? 'under 1 h' : `${h} h`

export function stuckLines(p: StuckProc): { who: string, why: string, todo: string, cmds: string[] } {
  const proc = `${p.comm || 'process'}${p.pid ? ` pid ${p.pid}` : ''}`
  const who = p.session || p.workspace ? `${p.session || 'unnamed session'}${p.workspace ? ` · ${p.workspace}` : ''} (${proc})` : `${proc} (session not identified)`
  let why: string
  if (p.state === 'D') {
    // etime_h is the age of the process, not the time in D state: only d_h (first seen in D by the hourly reading) is shown
    const dur = p.d_h != null ? `in D state for ${hours(p.d_h)}${p.samples ? ` (${p.samples} samples in a row)` : ''}` : 'in D state'
    const on = p.mount ? `waiting on the mount ${p.mount}${p.fstype ? ` (${p.fstype})` : ''}` : p.wchan && p.wchan !== '0' ? `stuck in ${p.wchan}` : 'cause unknown'
    why = `${dur}, ${on}; it blocks hibernate`
  } else why = `a file search left behind, running ${hours(p.etime_h) || 'for hours'}; it holds CPU and disk`
  const todo = p.advice || 'No advice in this reading: see notes/health/stuck-procs.json.'
  return { who, why: why + (p.count > 1 ? ` (+${p.count - 1} more in notes/health/stuck-procs.json)` : ''), todo, cmds: p.cmds || [] }
}

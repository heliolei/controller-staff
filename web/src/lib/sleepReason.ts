// #212: line-sleep (controller-staff v4.90) gives its reasons in Chinese; the board shows them in English. A refusal
// or skip carries line-sleep's exit code, which says which reason it is; the warnings (background work, scheduled
// wake-ups, an open order) carry none, so the known wordings are matched. Anything not known is shown as it came.

/** a warning (one line of `warnings`, or a whole-workspace skip's reason, code 20) in English. line-sleep v4.91 gives
 *  each its code (warn_codes); the wording still supplies the numbers, and an older line-sleep is read by wording alone */
export function sleepWarning(zh: string, code?: string): string {
  const s = zh.replace(/^要确认[:：]/, '')
  let m: RegExpMatchArray | null
  const n = (s.match(/\d+/) || [])[0]
  if (code === 'branches-awake') { const m = s.replace(/[(（]附属线先睡.*$/, '').match(/^连同 (\d+) 条附属线一起睡[:：](.*)$/)   // #221
    return m ? 'sleeps together with its ' + m[1] + ' branch line' + (+m[1] > 1 ? 's' : '') + ': ' + m[2].trim().replace(/、/g, ', ').replace(/\(/g, ' (') : zh }
  if (code === 'bg-shell') return 'Claude Code reports a background shell (status "shell"); it ends with the session'
  if (code === 'bg-procs' && n) return n + ' background process' + (+n > 1 ? 'es' : '') + ' running (a Bash tool run_in_background / Monitor); they end with the session'
  if (code === 'wakeup' && n) return 'a scheduled wake-up (ScheduleWakeup) is due in ' + n + ' min; asleep, it will not wake to run it'
  if ((m = s.match(/^挂着 (\d+) 个后台进程/))) return m[1] + ' background process' + (+m[1] > 1 ? 'es' : '') + ' running (a Bash tool run_in_background / Monitor); they end with the session'
  if (/^注册表报挂着后台 shell/.test(s)) return 'Claude Code reports a background shell (status "shell"); it ends with the session'
  if ((m = s.match(/^挂着定时唤醒\(ScheduleWakeup[,，](\d+) 分钟后到期/))) return 'a scheduled wake-up (ScheduleWakeup) is due in ' + m[1] + ' min; asleep, it will not wake to run it'
  if ((m = s.match(/^会话里建过 (\d+) 个定时任务\(CronCreate\)[,，]只删了 (\d+) 个/))) return 'it created ' + m[1] + ' scheduled task' + (+m[1] > 1 ? 's' : '') + ' (CronCreate) and deleted ' + m[2] + '; tasks made in a session are lost when it ends'
  if ((m = s.match(/^工单未交付\(state=([^:：]*)[:：](.*)\)[,，]总控在等它回报$/))) return 'its work order is not delivered (' + (m[1] && m[1] !== '无' ? m[1] : 'no state') + (m[2] ? ': ' + m[2] : '') + '); the controller waits for its report'
  if ((m = s.match(/^员工线 (\S+) 醒着、工单未交付\(state=([^)]*)\)/))) return 'staff line ' + m[1] + ' is awake with its work order not delivered (' + (m[2] && m[2] !== '无' ? m[2] : 'no state') + '); it reports to the controller when done'
  return zh
}

const WHY: Record<string, string> = {   // line-sleep v4.91's reason codes (why) that need nothing from the wording
  'not-found': 'no live session found for it', 'already-asleep': 'already asleep', 'two-live': 'more than one live session for this role (two live)',
  'caller-self': 'it is the session that asked (it cannot /exit while running the command)', 'bg-session': 'a background (bg) session, not in a tmux pane: stop it with `claude stop` or from the web page',
  'not-in-tmux': 'not in a tmux pane (opened in your own terminal?): type /exit in that terminal', 'pane-not-unique': 'its tmux pane / session is not unique',
  'no-tmux-server': 'the tmux server cannot be reached', busy: 'a turn is running (not idle)', 'no-input-box': 'its screen shows no input box (a dialog or a full-screen view?)',
  'exit-mismatch': '/exit did not land alone in its input box (someone typing at the same time?), so it was not sent; the /exit typed was taken back where it could be',
  'typed-before-exit': 'someone typed into its input box just before /exit: nothing was typed, it stays awake',
  'no-exit': '/exit was sent but Claude Code did not exit', 'bg-dialog': 'Claude Code asked what to do with its background work (not confirmed): closed with Esc, the line stays awake',
  'holder-busy': 'Claude Code exited; its holder pane still runs something else and was left', 'holder-failed': 'Claude Code exited; clearing its holder pane failed',
  'bookmark-write': 'its bookmark could not be written',
  // #221 (line-sleep v4.99): a line and its branch lines sleep together
  'family-blocked': 'one line of its family cannot sleep right now, so none of them does',
  'branch-awake': 'its branch lines are still awake (a line sleeps with its branches, never before them)',
  'family-partial': 'a branch line did not go to sleep, so it stopped there: the line itself and the rest were left awake',
}

/** a refused / skipped / failed row's reason in English: by line-sleep's reason code (why, v4.91), else by its exit code */
export function sleepReason(code: number | null | undefined, zh: string, why?: string): string {
  if (!zh) return zh
  const draft = (zh.match(/(❯ .*)$/) || [])[1]
  if (why === 'draft') return 'its input box holds an unsent draft' + (draft ? ': ' + draft : '')
  if (why && WHY[why]) return WHY[why]
  if (code === 20 && why) return sleepWarning(zh, why)
  switch (code) {
    case 20: return sleepWarning(zh)
    case 2: return /已经睡着/.test(zh) ? 'already asleep' : 'no live session found for it'
    case 3: return 'more than one live session for this role (two live)'
    case 4: return 'its bookmark could not be written'
    case 5: return 'the tmux server cannot be reached'
    case 6: return /后台\(bg\)/.test(zh) ? 'a background (bg) session, not in a tmux pane: stop it with `claude stop` or from the web page'
      : /用户自己终端/.test(zh) ? 'not in a tmux pane (opened in your own terminal?): type /exit in that terminal'
      : 'not in a tmux pane (or its pane / session is not unique)'
    case 7: return 'a turn is running (not idle)'
    case 9: return 'its input box holds an unsent draft (or shows no input box)' + (draft ? ': ' + draft : '')
    case 10: return "/exit did not match its input box (someone typing at the same time?), so it was not sent"
    case 11: return '/exit was sent but Claude Code did not exit'
    case 12: return 'Claude Code exited; its holder pane still runs something else and was left'
    case 13: return 'Claude Code exited; clearing its holder pane failed'
    case 14: return 'Claude Code asked what to do with its background work (not confirmed): closed with Esc, the line stays awake'
    case 15: return WHY['typed-before-exit']
    case 21: return 'it is the session that asked (it cannot /exit while running the command)'
    default: return zh
  }
}

# cs-guard — main tmux server outage defense (controller-staff B46, from 2026-10-18)

Design notes live in the maintainers' workspace (not part of this export).
Its stage-1 tests live there too.

| File | What | Installed as |
|---|---|---|
| `cs-outage-watch` | side monitor: `tail --pid` on the main server; ~1.5 s after it exits, runs the alert once, then waits for a server to come back | `cs-outage-watch.service` (enabled, `default.target`) |
| `cs-outage-alert` | writes `~/.local/state/cs/outage.pending` + `outages.log` (+ last tmux-guard refusals), `notify-send -u critical`; silent while the user manager is stopping (shutdown) | called by the watcher |
| `cs-restore` | `snapshot` (timer) · `plan` · `run` (manual, never forks, current names, clean env, server via systemd-run only) · `ack` | `~/.local/bin/cs-restore`; `cs-manifest.timer` every 30 s |
| `cs-jail` | bwrap test jail: hides `/tmp/tmux-$UID`, cc-socks, the user manager and the session bus; own PID namespace | `~/.local/bin/cs-jail` |
| `guard-blast` | PreToolUse(Bash)hook:拒 kill-server、kill-* -a、exit-/destroy-unattached、pkill/killall claude/tmux/node、systemctl stop tmux…、loginctl、claude daemon stop;B49 起按命令位置判(像 shell 一样读引号 / heredoc / 前缀 / `sh -c` / `$( )`),也读被执行的 .py/.sh(一层;python 只算流进执行函数的字串)。echo / grep / 提交信息 / 写文件的 heredoc 里的同样字眼 = 字面提及,放行只记日志 | `~/.claude/settings.json` hooks.PreToolUse(10-18 S4) |
| `guard-sendmessage` | PreToolUse(SendMessage)hook(B95,v4.33):cwd 向上有 `_beacons/` 时,`to` 是裸角色名(controller / monitor / research(2) / fix(1,2) / dev1,或该区 roles.tsv / `_beacons/<dir>/` 登记的角色)且不是任何活会话的名字 ⇒ rc 2 拒,指路 `sessions-here --addr <role>`;`uds:…` / `name [ref]` / 真会话名 / 工作区外 ⇒ 放行。B100 判员工线;**v4.85 B255:身份按会话启动目录(注册表 cwd,先 session_id 后父进程链,都没有才用 hook cwd),只有根本身是总控,根以下任何目录(登记与否、含 `_beacons/`)都是员工线(B257 补丁:v4.85 曾把未登记子目录当根,放过了启动在那里的员工线)** —— 此前总控 shell cd 进子目录回 head 被误拦。起因:员工线 `to="controller"` 四次被 Claude Code 全机模糊匹配推荐 head 的 `controller-staff` | `~/.claude/settings.json` hooks.PreToolUse(10-26) |
| `unset-tmux-for-bash` | SessionStart hook:Bash 里先 export `CS_TMUX_SOCKET`,再 unset TMUX/TMUX_PANE、`TMUX_TMPDIR=/run/user/$UID/at/<id8>`;`bin/tmux` 存在时把 tmux-guard 前置 PATH | `~/.claude/settings.json` hooks.SessionStart(10-18 S4) |
| `tmux-guard` | PATH 前置的 tmux 包装器(主服务器上的 kill-*/respawn-* 要 `TMUX_GUARD_ALLOW=1`,kill-server 永拒;B70 起 send-keys 无 `-t` 或 `-t` 非 `%N` / `=名[:窗]` 永拒)| **开**(2026-10-22 B66 / B47 ②:`bin/tmux -> ../tmux-guard`;新会话起生效;关 = `rm bin/tmux`) |
| `kill-guard` | PATH 前置的 kill / pkill 包装器(B75,10-23):目标属别的 systemd 单元 / 是 claude、tmux server、node、electron、ttyd / 在 line-hold 或别的 claude 名下 / pkill 模式匹配到调用者自己 ⇒ rc 97,一行先打单元名;`CS_GUARD_ALLOW=1` 放行;`unset-tmux-for-bash` 同时写 `enable -n kill`,让内建 kill 也走它 | **开**(`bin/kill` `bin/pkill -> ../kill-guard`;新会话起生效;关 = `rm bin/kill bin/pkill`)|
| `bin/integrity` | B47 ① 防篡改读数(11-05):五守卫脚本 sha256 + 可执行、`bin/` 三条链接、settings.json 三条 hook 对 `integrity-baseline.json`;`--json` 由 head `tools/ws-sweep` 每小时写 `notes/health/guard-integrity.json`,changed ⇒ boot-report 亮一行;`--accept` 只由人手跑重写基线 | 手动 / ws-sweep 调 |
| `offender-test` | B66 惯犯测试:主服务器一次性线逐项注入误按,PASS/FAIL 表;`OFFENDER_ONLY=b70` 只跑 B70 send-keys 目标用例(独立服务器 b70test,不碰主服务器);`OFFENDER_ONLY=b75` 只跑 B75 kill / pkill 用例(自建 kg-test 单元 + 自己的 sleep,外部只发信号 0);`OFFENDER_ONLY=b255` 只跑 B255 + B257 发信守卫 34 坑(b95 / b100 同理;一律假 HOME + `CS_GUARD_LOG` 临时文件,不写真 guard.log;`OFFENDER_GUARD=<旧版副本>` 拿旧版 guard 跑同一套,应出 FAIL)| 手动跑,见下节 |
| `systemd/cs-tmux.service.draft` | the main server as a permanent unit — a draft, NOT installed (user ruling) | — |

**Guard log** `~/.local/state/tmux-guard.log` (`$TMUX_GUARD_LOG` overrides; tests use it). guard-blast writes one line per
refusal or literal mention; «» marks the matched words, with 80 characters of context on each side (newlines shown as ⏎):

```
2026-10-18T11:48:51+0200 pid=127738 session=fix1-standby sid=2325d3ee hook REFUSED(tmux kill-server) cwd=… in=command: cs-jail tmux -L t49 «kill-server»
2026-10-18T11:48:51+0200 pid=127738 session=fix1-standby sid=2325d3ee hook MENTION-ALLOWED(tmux kill-server) cwd=… in=command: echo "文本里提到 «tmux kill-server»" > /dev/null
```
`pid` / `session` = the Claude process behind the hook (`~/.claude/sessions/<pid>.json`), `-` if not found; `in=` = the command or
the script / `bash -c` / heredoc the call was found in. `hook PARSER-ERROR(…)` = the shell reader failed and the B46 text rules
decided. tmux-guard lines keep their own format (`<date> pid= ppid= cwd= REFUSED(…)`). Lines before 2026-10-18 11:48 have no stamp.

Every tmux call names the main server with `-S`: `CS_TMUX_SOCKET`, else `${TMUX_TMPDIR:-/tmp}/tmux-<uid>/default`
(the same rule as the controller-staff bin, the board and a desktop-restore tool).

**Why here and not in the board repo:** these must work when the board is down or not installed (the board is an
optional, separate tool) and they act on the whole machine, like the S4 guard hooks that will live next to them;
`~/.claude` is backed up hourly (whitelisted in `~/.claude/.gitignore` as `!/tools/cs-guard/`). The board only reads
the marker (`/api/health`, board #54).

**Units are links** (`systemctl --user link`): moving this directory needs the `.wants/` links redone too
Undo: `systemctl --user disable --now cs-outage-watch.service cs-manifest.timer`.

## offender-test (B66, 2026-10-22)

`~/.claude/tools/cs-guard/offender-test [cwd]` starts throw-away claude lines (`offender-test`, `-2`…`-4`, model haiku) on the
**main** server through the same chain as `dispatch --tmux` (`reference/bin/line-hold`, pane `remain-on-exit on`), then injects
every key / command that has closed or suspended a line by accident: ctrl+z, ctrl+c, ctrl+d, prefix-& / x / < / > bindings,
bare `tmux kill-window` and `tmux -S <main> kill-window|kill-session` from a Claude-Bash-like environment (TMUX unset,
TMUX_TMPDIR redirected, tmux-guard first on PATH), and the keys that exit claude by design (`/exit`, ctrl+c×2, ctrl+d×2 —
hardcoded in 2.1.308, not rebindable): those may end the process but the pane must stay, show the `[line-hold]` prompt and
ignore ctrl+c / ctrl+d / ctrl+z / `exit`. Prints a PASS/FAIL table, exit 0 = all PASS, removes its own sessions
(`TMUX_GUARD_ALLOW=1 … kill-session -t =<name>`). ~2 min. Run it after any change to line-hold, dispatch's launch chain,
`~/.tmux.conf` or a Claude Code upgrade.

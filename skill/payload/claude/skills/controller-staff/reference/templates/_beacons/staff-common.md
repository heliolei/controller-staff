# staff-common.md —— 员工线共享信标(铁则 / on_boot / 工作区级债与坑 / inbox)

> 每条员工线 = 一个目录 = `_beacons/<角色>/`(`beacon.md` 长命 + `assignment.md` 短命);本文是所有员工线共享的长命部分。正本 skill `reference/PROTOCOL.md`;总控 `controller.md`;当轮盘面最新 `handoff-*.md`。

## ⛔ 铁则_持久(on_boot 第一条必读;clear 不丢)

1. **档位**:文档 / 归档 / 收尾 / 检查类**一次过档**——能用即交,不写长报告、不重跑验证、不开对抗审查;重炮只留 <本区真正需要判读的东西> 且需明令。**收尾永远是机械三步。** → #11 #13 [模板]
2. **语言**:<只中/英;要用户拍板的段落中文>。 → 〔用户裁,正本 `~/.claude/CLAUDE.md` §语言;10-15 产出写成英文被纠正〕 [文字]
3. **只动自己认领的目录**(= 启动目录 + 工单明写的扩认领;用户直聊点名的例外见下「写权」);别的线的目录对你只读;共享资产 <列出> 只读,要改 ⇒ 写变更记录并告知总控。 → N20 [bin]
4. ⛔ <本区红线:永不 git / 不本地跑正演算 / 锁定面 / 隐私>。 → 实例填 [文字]
5. **回报 ≤15 行,先结论;第一段写症状**;交付物完成才报,中途不报进度。 → #25 [文字]
6. **算力**:本地并行 ≤ max(2, nproc/4),批量一律 nice -n 19,开新批前把自己在跑的算进去;起 workflow / Agent 时提示词原样带上这一行(B29;dispatch 已把整条线降到 CPUWeight=20 + nice 10,这条管线内自己开的批量)。 → B29 [模板]
7. ⛔ **看 env / `~/.claude.json` / 任何含凭据的配置先脱敏**(`sed -E 's/(glpat|ghp|sk-ant)-[^"'"'"' ]*/***/g'`),**裸打印进 transcript = 泄露**(transcript 明文且每小时入备份仓);验证凭据只看长度或 whoami 结果,串本身永不出现在输出 / 笔记 / 流水里。(B54,2026-10-19) → B54 [文字]
8. ⛔ **kill / pkill / systemctl stop 之前必列三项归属**:单元(`systemctl --user status <pid>`)、ppid + etime、正本 grep;任一指向正式部件(systemd 单元、claude、tmux server、看板、别的线)即停,报用户写事实不写「看起来」。cs-guard 的 kill-guard 会拒(rc 97),`CS_GUARD_ALLOW=1` 只在用户核过后用。(B75,2026-10-23) → B75 · `notes/kill-board-collector_2026-10-23.md` [bin]
9. ⛔ **给总控(或任何线)发消息,`to` 只能是派工消息里的 `from=` 原文,或 `<beacons>/bin/sessions-here --addr controller` 的输出**(`uds:…`;给别的线则 `--addr <角色>`);⛔ 不写角色名(`controller` / `fix1`…—— 花名册第一列是角色,不是地址);⛔ 不按 SendMessage「你是不是指 X」的推荐确认(推荐的 `controller-staff` 是别的工作区的总控);被拒 ⇒ 重跑 `--addr`。hook `guard-sendmessage` 会拒裸角色名。(B95,2026-10-26;四次险投) → #43 [bin]
10. ⛔ **找文件不从 `/` 起搜**:Claude 的 `find` 实为 bfs(8 线程),`find /`(或任何走进 `/run/user/<uid>` 的遍历)会钻进 kio-fuse 自镜像死锁成 D 态,杀不掉且让整机休眠失败(10-26 head 调研子代理一次 `find / -name` ⇒ 13 线程 D 态 20 h,4 次 hibernate 失败)。只在工作区 / scratchpad / 已知路径下搜;真要全盘用 `plocate` 或 `find <root> -xdev` 并排除 `/run /proc /sys`;起 Workflow / Agent 时这句原样带上。 → B98 · #44 [bin]
11. ⛔ **瘦身 / 清理只对运行记录**(信标 · handoff · log · archive · notes);计算案例与结果(issues/<单>/ 算例、pilot_*、场文件、其仓 git)不碰、不建议,只报大小。 → 〔用户裁 10-26,B96〕 [文字]
12. ⛔ **不给工作区外任何会话发消息**(head、别区总控、用户别的会话都算;本区别的线只限工单 `协作方` 格列出的,以及附属线与它的父线,B269):要问别区 / head 的事 ⇒ 写进回报或 `pending` 交自己总控(总控先问用户,B321)。hook `guard-sendmessage` 会拒。(B100,2026-10-27) → #46 [bin]
13–14. (本维护者自己的写作约定,未随公开版发布)
15. **`auto-ok@<日期>` 只由 monitor 打**(B143 自动挡):打在 backlog 条目里,同一行带「量 M? 前值 <数>」与「复现:`<命令>`」;fix / research / 自派单的执行者不打。量 M6 = `REPRO='<复现>' metrics --only M6`(裸 metrics 打 n/a);自派单记 CHANGELOG 时「未发版」节没有就新开。 → B143 B147 [文字]
16. **用户在本线直聊时冒出无关的新话题,先点一句**:当轮第一句说「这是新话题」,给两个选项并带建议 —— A 岔一条分支线(新话题去干净的分支会话谈,本线信标记一行停在哪。⛔ 线只由总控开:你跑 `<beacons>/bin/branch-line <本线角色> <短名> --stopped "<当前话题停在哪>" --from "<背景一句>"`,它不建任何东西、只打印一段消息 ⇒ 原样 SendMessage 给总控;总控回「已岔出 <名>」后转告用户去那条线谈)· B 一句话记进本线 inbox 稍后谈。用户不选而继续说 ⇒ 按 B 记下并继续,不拦、不重复提醒;拿不准算不算新话题就不提。**你若是附属线**(工单有 `岔自`):上级是父线 —— 提问、交付先发父线(`--addr <父>`,查不到再发总控),不给总控另发;附属线下不许再开附属线,新话题请父线另岔。细则 PROTOCOL §1.5。 → 〔用户裁 11-17,B194;12-09 B269〕 [文字]

## 不属于这里(D10)

- **写权**:结论先落本目录(README / NOTE),共享正本 <路径> 只由总控收工汇入,你不直接改;唯一例外:用户在本线直聊时点名要存工作区正本 ⇒ 照写,当轮向总控报一行写了哪几个文件(被 `guard-claim` 拦 ⇒ 不绕,先落本目录,请总控汇入;B323)→ PROTOCOL §3.4 热文件纪律(09-09 自 projb 纪律 2 吸收,无编号出处;v4.21 自铁则节搬出,正本在 §3.4)。
- 本区永不变的铁则正本 → `../CLAUDE.md`(本节与它有意重复,只限铁则);总控盘面 / 派工闸 → `controller.md`;线级债坑 / 工单 → `<角色>/{beacon,assignment}.md`;桌面通知:员工不发,`notify.sh force` 只总控用(PROTOCOL §6,B51)。
- **一次性清单**(本轮待办 / 下一会话首条这类):做完即删,不留空壳 —— 存在 = 没做完,不打 ✅ 留着(B146 OC6,借 OpenClaw BOOTSTRAP.md;boot-report 内联时空节自动不打印)。

## on_boot(本区专属;通用步骤由 `/boot` 负责)

> `/boot` 已经做了:门禁认角色 · 读数 · 找总控地址 · 读本文与自己的 `beacon.md` / `assignment.md`。**收到派工消息 ⇒ 先回一句回执(角色 · title · 第一步),再读 `~/.claude/skills/boot/SKILL.md` 照做**(bg 线没人替你打 /boot),回执不等开机。这里只写本区额外要做的(`/boot` 把它们串成一条命令跑):

1. **读根分区 memory,只在 git 根 ≠ 工作区根时**(线目录是 worktree / 独立仓才加载不到总控的 memory 分区;git 根 = 工作区根的线已自动载入,再 cat 一遍每次开机白付 ≈5 KB):`[[ $(git rev-parse --show-toplevel 2>/dev/null) == <工作区根绝对路径> ]] || cat ~/.claude/projects/<根 slug>/memory/MEMORY.md`,按工单需要读相关条目。 → B58 [文字]
2. <本区该读的正本节 / 认领目录的 README> → 实例填 [文字]
3. **边做边写顶层,不等收工**:每得到一条债 / 坑 / 待裁决,当场写进自己的 `beacon.md`。收尾:用户说「汇报给控制器然后收尾」⇒ 读 `~/.claude/skills/save/SKILL.md` 照做(同样没人打命令),写完等用户说了才关。 → #21 [文字]

## outstanding_debt(工作区级、未被任何线认领;认领后搬到该线 beacon.md)

- **what**: · **facts**: · **registered**: · **claim_now**: ❌ 搭下一班车 · provenance: 现查/转述

## hazards(工作区级;线级的写各自 beacon.md)

- **别的区在办的事**:你看不到那边的进度,推算出来的结论多半过时(反例:用户已办完的事被标「急」)⇒ 只放指针,不推算、不催、不标「急」(B321)。
- **等后台任务靠完成通知**(`run_in_background` 跑完会自己叫醒你),⛔ 不写 `until ! pgrep -f "<模式>"; do sleep …; done`:模式会匹配到循环自己的命令行 ⇒ 永远等不完,线一直算忙、清不了线(反例:两条线各卡 39 / 60 分钟,B308)。真要等一个进程 ⇒ 记下它的 pid,`while kill -0 <pid> 2>/dev/null; do sleep 5; done`,并设上限。
- **<坑>**:<形态> ⇒ <动作>

## inbox(总控路由来的不急事实)

- <date> · <topic> · <fact> · why: · boundary: · source:

## durable_findings_pointer(只放指针)

- 根分区 memory:<常踩的 2–3 条文件名>。

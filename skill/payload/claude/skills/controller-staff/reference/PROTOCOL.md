# 控制器—员工协作协议(通用正本)

> **这是正本。** 实例目录里的 `_beacons/PROTOCOL.md` 只放指针 + 「本区差异表」,不抄第二份。来历与各版改动记在维护者内部更新记录里(未随公开版发布;`CHANGELOG.md` 只列版本号与日期)。
> 只有**多 session** 工作区读本文;单 session 停在两文件骨架(SKILL.md 六问第一问)。
> Claude Code 的私有实现细节(注册表 / socket / transcript 格式)**只住在 `bin/sessions-here` 里**;本文只写它的输出怎么用。
> 写法约定:一条规则一行。行尾 `→ #N` = `postmortems.md` 里的事故出处;`〔用户裁 MM-DD〕` = 用户已拍板,不要再拿来问。

**不属于这里**(D10):建区 / 迁实例 → `../SKILL.md`;开机收尾 → `~/.claude/skills/{boot,save}/`;git / HPC 纪律 → `appendix-git.md` / `appendix-hpc.md`;事故经过 → `postmortems.md`;本区差异 → 实例 `_beacons/PROTOCOL.md`。

**目录(按节查,不整本读)**:§0 角色与状态(0.1 两层规则与优先级)· §1 生命周期(1.1 开机与收尾 · 1.2 重启 / 接回 / 关线 ⛔ · 1.3 tmux 与 bg · 1.4 compact 还是 clear)· §2 派工事务 · §3 信标契约(布局 / 节 / on_boot / 写回)· §4 投递与寻址 · **§4.1 员工之间的通信** · §5 工单纪律 · §6 回报纪律 · §7 作业与测量 · §8 事后复盘索引 · §9 附录索引

## §0 角色与状态

- **控制器**(cwd = 工作区根):收集 → 现查 → 派工 → 收回执 → 路由结论 → 写 handoff。允许的「实际工作」只有两类:帮用户调研分析、与用户讨论方案;要落地就派。
  - **never**:自己做交付物 · 在员工认领的目录里写文件 · 替用户定下一轮 · 跳过派工闸。
  - 为什么:控制器一动手就同时是工人和调度器,跨线视角随上下文一起被吃掉 → #14
- **员工线**(cwd = 认领目录):一 session 一交付物;只动认领目录;结论先落本目录;交付物完成才报。
- **三层状态,控制器只拥有中间一层**:
  - ① 事实层 —— 永不记忆,每轮现查(进程 / 文件 mtime / 队列 / 对方 transcript);
  - ② 意图层 —— 唯一落盘的 = 工单,只写目的 / 判据 / 禁区,**绝不写进度**;
  - ③ 知识层 —— README / 正本 / memory,引用不复制。
- ⭐ **存命令,不存值。** 信标里凡是「现状」一格,写查它的命令,不写它的值。带警告的快照 = 会骗人的快照;一个不含值的块不可能被误读 → #38
- **员工线不设条数上限,标准是总控管得清**:开几条由该区总控定。可检查的标准 —— 每条线的工单是什么、哪件事在等用户,总控随时说得出;说不出 ⇒ 先停线(目录与信标保留,需要时重开即自举),再开新的。人的瓶颈在要拍板的事有多少,靠回报 ≤15 行与待裁清单(§3.2)守,不靠限线数 〔用户裁 11-16,废 08-21「≤3」〕

### 0.1 两层规则与优先级(B126,v4.44)
- **记在哪**:通用 = 本正本(只读、按版本钉);局部 = 实例 `_beacons/PROTOCOL.md` 的差异表,**只此一处**声明。CLAUDE.md 铁则 / PLAN.md / `controller.md` 只放指针到差异表,不另起第二份。
- **偏离必登记**:偏离通用的局部规则必须进差异表,并写明覆盖本正本哪一节;没列进去的偏离算 bug(monitor 体检项)。
- **冲突谁赢,按影响面**:影响面在工作区内 ⇒ 局部赢,实例总控照自己判断做;影响面出了工作区(共享 bin / skill 正本、别的工作区、别人的会话、daemon、`~/.claude`)⇒ 通用赢,差异表不得覆盖,冲突报用户。
- **用户当场裁 > 局部 > 通用**;裁决记进 `controller.md` 的 standing_orders。〔用户裁 11-04,release 总控转问〕

## §1 session 生命周期:一 session 一交付物

| 动作 | 什么时候 / 怎么做 |
|---|---|
| 开机 / 收尾 | `/boot`(或「on boot 拉起」)/ `/save`(或「开始收尾」「做 clear 前准备」)→ 1.1 |
| `/compact` | 同一交付物的下半截,线索不能断 → 1.4 |
| **`/clear`** | 换交付物,同一条线 ← 默认;终端 / cwd / MCP / 权限全保留 → 1.4 |
| 关掉重开 | 要干净 transcript,或 session 攒了怪状态 |
| 重启总控(换进程) | 上下文过半、或交接已写;旧的 `/exit` 再开新的 → 1.2 |
| 回到还活着的会话 | `claude attach <id>`;⛔ 不 `--resume` → 1.2 |
| 关掉一条 `--bg` 员工线 | `claude stop <job id>`;⛔ 不 SIGTERM / kill → 1.2 |
| 关掉一条 tmux 员工线 | `line-close <角色或会话名> [--dry-run]`(v4.39 B111:idle + 工单已结 + 输入框空 → /exit → 持位壳 ALLOW + =精确名 kill-session);⛔ 不手 kill → 1.2 |
| 让闲着的线睡 / 整区睡 | `line-sleep <角色或会话名> [--dry-run] [--yes]` · `line-sleep --all [--dry-run]`(v4.90 B264:守卫 → 书签 `_beacons/<角色>/asleep.json` → 经 line-close 正常 /exit;看板 Sleep / Wake 调它;往睡着的线 dispatch 自动开线)|
| 直聊中冒出无关的新话题 | 当轮第一句点明「这是新话题」,给 A 岔一条分支线 / B 一句话记下稍后谈,带建议;用户不选就按 B,不拦不重复。**岔线只许总控跑 `branch-line`**:在总控里直聊 ⇒ 总控自己跑;在员工线里直聊 ⇒ 员工线跑同一条命令只拿到一段消息,发给总控,总控开线后回「已岔出 <名>」(B194)→ 1.5 |
| 给一条活着的线改名 | `line-rename <角色或旧名> <新名> [--dry-run]`(v4.113 B324:会话名 + tmux 名 + 工单 name 行一起改;线要 idle、输入框空;head 区常驻线拒);⛔ 不手打 `/rename` + `tmux rename-session` |
| Bash 里 `tmux …` 报 `error connecting to /run/user/<uid>/at/…` 或说没 server | 是设计,不是坏了(v4.40 B114):B46 hook 把每个会话 Bash 的 `TMUX_TMPDIR` 改到空目录;看真实 server 用 `tmux -S "$CS_TMUX_SOCKET"`,线操作一律走 bin → 1.3 |
| 总控放哪 | tmux 常驻,tmux 名 = 登记名(v4.27:`~/workspace/<项目>/…` 下 = `<项目>-<根目录名>`,其它 = 根目录名);Claude 会话名 = 壳名,撞名才用登记名(v4.46)→ 1.3 |
| 员工线放哪 | `--bg`,被回收就回收,按需 `attach` 唤醒 → 1.3 |
| 会话找不回 / 网页页 asleep / resume 出副本 | skill `recovering-claude-sessions` 的 `session-doctor`;⛔ 永不 `--teleport` → 1.2 |

### 1.1 开机与收尾
- 两者先过同一道门禁(`boot-report`;`/save` 用 `--gate`):不是总控员工工作区 ⇒ 只回一行,什么都不做。
- 两个 skill 对模型隐藏(`disable-model-invocation: true`);自然语言由工作区 `CLAUDE.md` 的一行接:说了就读 skill 文件照做。
- **`/clear` 之前必写回**:spec 之外的活知识 + 未兑现的债,写进自己 `beacon.md` 的长命节(§3)。动手前问:*这个 session 现在死掉会丢什么?* 答「会丢很多」⇒ 它一直在囤本该外化的状态。
- ⭐ **五环收尾,顺序不能跳** 〔用户裁 09-09〕:① 员工做完交付物 → ② **汇报控制器**(结论 + 活知识)→ ③ 收尾(机械三步,§6)→ ④ **用户说了才关**(信号形态:「汇报给控制器,可以做收尾和 clear 前准备了」)→ ⑤ 关闭。
- **冻结待命 ≠ 交付完成**:被用户按下暂停的线要留着 —— 用户会单独去员工 session 交流,关掉待命线等于掐断直通道,下次面对的是什么都不记得的新会话。判据:*这条线手上那件事,是做完了还是被按下暂停?* → #27

### 1.2 重启、接回、关线(⛔ 清单)
- **重启总控**:旧的在自己界面里 `/exit` → 再开新的。⛔ 不要「/clear + 另开一个」两样都做,会多出一个壳 → #33
- ⛔ **替别的线 /clear 只走 `bin/line-clear <角色|会话名|pid>`**,禁止手打 `tmux send-keys … /clear`(v4.24 B70):它按 pid → pstree 反查唯一 pane、只按 `%id` 发,线须 idle、输入框不得有草稿,非常驻线要 `--force`(先看它最近一条用户消息与 ctx%),发后核 sessionId 换新。tmux-guard 在主服务器上拒绝无 `-t` 或 `-t` 不是 `%N` / `=名[:窗]` 的 send-keys。反例 10-22 22:44:`-t "=$T:"` 里 T 为空 ⇒ `=:` ⇒ /clear 落到用户正在用的线
- ⛔ **kill / pkill / systemctl stop 之前必列三项归属**(v4.25 B75):① 单元(`systemctl --user status <pid>`,或 `/proc/<pid>/cgroup` 的末段)② ppid + etime(`ps -o pid,ppid,etime,args -p <pid>`)③ 正本 grep(命令行里的脚本名在 skill bin / 看板仓 / `~/.claude` 里 grep)。任一指向正式部件(systemd 单元、claude、tmux server、看板、另一条线的子进程)即停,报用户;**报告写事实不写「看起来」**(「属 csb-refresh.service,看板 `board up` 起的」,不是「看起来是遗留循环」)—— 用户同意的是你的报告,不等于用户核过。cs-guard `kill-guard` 在 Claude 的 Bash 里拒绝这类目标(rc 97,一行先打单元名),`CS_GUARD_ALLOW=1` 放行。反例 10-23 16:33:总控凭命令行外观把看板采集单元 csb-refresh 判成遗留并杀掉,三条归属线索(ppid = systemd --user、cwd = 看板仓、10-22 起)都打印出来了却被忽略,board.json 冻结 25 min。 → B75 · `notes/kill-board-collector_2026-10-23.md` [bin]
- **回到活着的会话**:`claude attach <id>`(`claude agents` 能列)。⛔ 对活着的 session 用 `--resume` **必 fork 出新副本** —— 「resume 总是新的」就是这个。
- **关 `--bg` 员工线**:一律 `claude stop <8 位 job id>`(`claude agents --json` 的 `id`,/clear 后与 sessionId 不同)。⛔ 不发 SIGTERM / kill:daemon 托管的 worker 被杀会被自动 `--resume` 拉回,同目录立刻双活 → #36
- **关 tmux 员工线**:一律 `line-close <角色|会话名>`(先 `--dry-run` 看每步);它拒绝 ⇒ 按提示处理(交付了先把工单 state 改 delivered;草稿交给人),不手打 `/exit` + `kill-session`。head 区常驻线要 `--force`。 → B111
- ⛔ **`ctrl+b` = `/bg` = 把整个会话送进 daemon 后台**(daemon.log 记 `spawned <id> (slash)`);旧进程留在终端前台却是死胡同(transcript 末行 `continued-in`)。`~/.claude/keybindings.json` 已解绑;要真送后台,打 `/bg` 或 `ctrl+x ctrl+b` → #33
- ⛔ **别在 Claude 会话里拉终端再在里面开 claude**:Bash 工具的子进程带 `CLAUDE_CODE_CHILD_SESSION=1`,一路传给 konsole 和里面的 claude ⇒ 新会话不写 transcript、不进注册表(界面提示 "Transcript saving is off")。拉子进程前摘掉所有 `CLAUDE*` 环境变量,`~/.bashrc` 对交互 shell 兜底 unset。开会话前一句自检:`echo "[$CLAUDE_CODE_CHILD_SESSION]"` 应为 `[]` → #34
- **网页分组 = 会话新建时客户端报的 origin**(线 gitdir/config → 主仓 config,pushurl 优先):⛔ **重开线一律新会话**(/save → /exit → 原参数重开 → /boot),不用 `--resume` —— resume 接回的会话不重新归组。**v4.81 起网页分组退役**(用户 12-01 裁「网页分组已不需要」):`dispatch` 缺省不再改 origin,要对齐才带 `--web-group`(线是别仓 worktree ⇒ 写 `worktrees/<名>/config`,`bin/origin-of`;独立仓只 warn);`boot-report` 不再比 origin → B30(v4.10)
- **会话找不回 / 网页页 asleep / resume 出副本**:先跑 skill `recovering-claude-sessions` 的 `bin/session-doctor <目录>`(定位正主 → `--fix` 修 continued-in / 空行 / 网页重连记录 → 干净终端 `--resume` → `--verify`)。⛔ 网页 id 不是会话,永不 `--teleport`;⛔ 别听「这页太旧」就 stop / exit 正主,验证靠对话内容 → #35

### 1.3 总控与员工线都放 tmux
- **总控(及用户要连日直聊的线)tmux 常驻**:干净终端里 `tmux new -s <登记名>`(gate 的 `tmux=`)→ 在里面起 claude → `Ctrl-b d` 离开,终端可关;回来 `tmux attach -t <登记名>`。⛔ 总控不 `/bg`、不 `--bg` 开。
- **用户看线 / 直聊一律在看板侧栏点开**(v4.41 B122;看板 127.0.0.1:7680 / 桌面 app),tmux attach 只是没开看板时的备用;总控给用户指路时说「看板上点 <名>」,不说 tmux。〔反例 11-03:总控照抄 dispatch 的 attach 提示,用户问「难道不知道这个 app 里可以直接点开吗」〕
- **tmux 名 = 登记名**(唯一实现 `bin/regname <根>`;v5 规则 6〔用户裁 10-24〕:根在 `~/workspace/<项目>/<活动>/…/<壳>`,项目 ∈ acme|tools ⇒ `<项目>-<壳根目录名>`;其它位置含 head ⇒ 根目录名;数据盘上整体搬过去的旧工作目录可列为显式例外 ⇒ 取根目录名〔v4.29 B87〕);`boot-report --gate` 打印为 `tmux=`,`/save` 末尾的重启三步照抄。登记名**只作机器键**:`instances.tsv`、`release-status`、看板分组键、总控 tmux 会话名。v4.27 兼容一版:旧名(根目录名)仍认,输出用新名。看板工作区名、`instances.tsv` 名字、dispatch 网页名的工作区尾巴同此。〔B80:改登记名不改 tmux 名 ⇒ 总控被当闲线收掉 —— v4.46 后仍然成立,因为 tmux 名没改〕
- **总控的 Claude 会话名(`--name`)= 壳名**(根目录名,与看板卡片标题、目录名一致)(v4.46 B128〔用户裁 11-04〕);**撞名**(登记处 `releases/instances.tsv` 里两条的根目录名相同)⇒ 会话名 = 登记名。`boot-report --gate` 打印为 `name=`,`/save` 重启三步的「起 claude」照抄。从此 tmux 名与会话名可以不同:bin 定位总控一律按 pid / cwd(`sessions-here` / `line-clear` / `line-close` / `dispatch`),不按名字相等。员工线命名(任务名)不变。在跑的总控不必改名,自然重启时换(或在线里 `/rename <name>`)。〔反例 v4.27–v4.45:会话名也用登记名 ⇒ 侧栏 / 通知 / 看板三处「acme-appsim-release · appsim-release」〕
- **Bash 里看不见 tmux 是设计**(v4.40 B114):SessionStart hook `~/.claude/tools/cs-guard/unset-tmux-for-bash`(B46,10-18)给每个会话的 Bash unset `TMUX`/`TMUX_PANE`、把 `TMUX_TMPDIR` 改到 `/run/user/$UID/at/<id8>`(空目录)⇒ 裸 `tmux ls` / `attach` 找不到真实 server,测试 server 也打不到主 server(10-17 kill-server 事故)。同一 hook 先导出 `CS_TMUX_SOCKET` = 真实 socket:要看用 `tmux -S "$CS_TMUX_SOCKET" ls`(缺省 `/tmp/tmux-$UID/default`)。线操作一律走 bin(`sessions-here` / `dispatch` / `line-clear` / `line-close` / `line-rename` 自带 `-S`),⛔ 不改 hook、不手 export TMUX_TMPDIR 绕过。
- 为什么:daemon 回收闲置 ≥8 h 的 `--bg` 会话(`daemon.log` `bg retire`),机器休眠一夜醒来批量回收;tmux 里的交互会话不归 daemon 管 → #37
- **员工线一律 tmux 常驻**:`dispatch <角色> --from <单> --tmux` 开(tmux 会话名 = 工单 name、旧单兜底角色名,cwd = 角色目录;撞名 ⇒ 退出 3 报用户,不改名不顶替;已开线的窗格按 claude pid 定位,tmux 名被手改不影响 send-keys / /rename〔v4.13 B34〕)。派工只走 SendMessage,`tmux send-keys` 只兜底。闲置久了不回收 ⇒ `/boot` 盘面列「闲置 >1 天的线」,由用户决定收不收 〔用户裁 10-02〕
- **提权类开关(ultracode、权限模式)不能经消息转交**:peer 消息不算用户 opt-in,线拒绝是对的;派工消息 ⛔ 写「用户已开 ultracode」之类声称。用户**本轮原话**含 ultracode 才可 `dispatch <角色> [--from -] --tmux --ultracode`(新开或已在 tmux 窗格里的闲线):dispatch 在线窗格 send-keys `/effort ultracode on` → 抓屏确认 → send-keys 开工句(代替首条 SendMessage —— 确认只挂在输入框提交的那轮)→ transcript 见 `ultra_effort_enter`。bg 线 / 非 tmux 线 / 忙线 ⇒ 拒,请用户在该线自己的输入框或网页上切。用完不关 → B32(v4.11)〔用户裁 10-13〕
- `--bg` 开的旧线 / 例外线:被回收就回收(状态在信标)。派单时 `dispatch` 类 A 发现目标线是被回收的 ⇒ 判脏(§2.1)后借 detached tmux 跑 `claude attach <id>` **按原 id 唤醒**再投;脏 ⇒ 不唤醒,`--bg` 开新线读信标。手动同理:`claude attach <id>`。
- ⛔ `claude --bg --resume` 唤醒 = 开新 id 空副本;⛔ 对 bg 会话 `/exit` 只是离开,worker 不退(关 = `claude stop`)→ #37

### 1.4 compact 还是 clear
- 判据一句:*compact 之后要干的,是不是同一交付物的下半截?* 是 → 压;不是 → clear。「担心 context 爆炸」这个念头本身就是到边界的信号;别按百分比管理。
- 压缩的真实代价 = **保住结论、丢掉出处**(compact 数轮后报的三条「事实」后来被自己重测推翻)。控制器被 compact 还会把派工闸压掉(§2)。
- 在途交付物不中途 clear;线自判撑不到交付 ⇒ 先落盘 handoff 再 compact;已影响输出质量(同族坑连踩)⇒ 立即停手回报,宁可断点续跑。
- **锚点自动回来(N3)**:经 `dispatch` 开的线挂了 `_beacons/staff-settings.json` ⇒ /clear、/compact 后 `bin/reanchor`(SessionStart hook)注入 ≤1 KB 锚点(角色 · 工单 title · state · 路径 · 最近状态)。没挂的线(手开 / 旧线)照旧:compact 后先读 assignment.md 〔用户裁 10-02〕
- **闲置自动压缩(B125,v4.43)**:Claude Code 2.1.290+ 默认开 —— 会话闲置约 1 h 且上下文 ≥ 阈值(默认 200k,env `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` 最低 100k)即自动 compact(PreCompact matcher `auto`)。用户 11-04 裁**不关**(⛔ 设 `idleCompaction` / `autoCompactEnabled` / `DISABLE_AUTO_COMPACT`)。代价 = 时机任意,恰在用户走开那一刻。
  - **总控「现场一行」**:对话停在「待裁 / 待做」⇒ 先往当天 `_beacons/log-*.md` 追 `- HH:MM 现场:在途 X · 待裁 Y · 原话 Z`,再回用户。压缩后(含闲置)第一动作 = 读当天 log 尾 + 最新 `handoff-*.md`,再开口。
  - **hook**:`upgrade <工作区>` 把 `templates/project-settings.json` 合并进 `<根>/.claude/settings.json`(只动 hooks 键,入仓随工作区走)⇒ 手开的总控也挂 `reanchor`(compact 时注入最近 3 条 `现场:` + log 尾 10 行 + 最新 handoff 路径,≤8,000 字符)与 `compact-mark`(PreCompact:往当天 log 追 `- HH:MM · compact · <role> · trigger=… · sid=…`)。员工线经 `staff-settings.json` 同挂;两处命令串相同,Claude Code 去重。不带 guard-claim(总控零拦)。

### 1.5 直聊中的新话题:岔一条分支线(B194 〔用户裁 11-17〕)
- **为什么**:派工时「一 session 一交付物」守得住,用户直聊时没有任何东西提示 —— 同一个会话接着谈新话题,越聊越大(实测一条线 15 MB、压缩 2 次、两天十来个话题),回头不知道原来那件事停在哪,也看不出谁是从谁岔出来的。
- **规矩(总控线与员工线都适用;说法要轻)**:用户直聊中提出与当前话题无关的新话题 ⇒ 这条会话**当轮第一句**点明「这是新话题」,给两个选项并带建议:
  - **A 岔一条分支线**:`--stopped` 里先替用户写好当前话题停在哪 —— `<beacons>/bin/branch-line <本线角色> <话题短名> --stopped "<当前话题停在哪,一句>" --from "<新话题一句话背景>"`(实例 bin 里没有这条链 ⇒ 用 skill 根 `reference/bin/branch-line`)。⛔ **只许总控岔线**(它会改总控信标的写权表,且只有总控开线;B194 续),所以分两种情形:
    - **在总控里直聊** ⇒ 总控自己跑这条命令,线就开了。
    - **在员工线(含分支线)里直聊** ⇒ 员工线照样跑这条命令:脚本认出调用者不是总控,**不建任何东西**(退出 6),打印一段照抄即可发的消息(父角色 · 短名 · 停在哪 · 背景 + 总控该跑的那条命令)。员工线把这段消息 SendMessage 给总控 → 总控照抄那条命令开线,回一句「已岔出 <名>」→ 员工线转告用户去哪条线谈。对用户仍是一句话的事;等总控回话期间照常接着谈当前话题。
  - **B 一句话记下稍后谈**:记进自己信标的 inbox(总控记 `controller.md`),然后回到当前话题。
  - 用户不选而继续说 ⇒ **按 B 记下并继续,不拦、不重复提醒**(同一个新话题只提这一次)。拿不准算不算新话题(追问、举例、顺带一句)⇒ 不提。建议怎么给:新话题一两句答得完 ⇒ 建议 B 或直接答;要展开谈、要查东西、要落盘 ⇒ 建议 A。
- **分支线是什么**:一条有自己角色目录的新线(`<根>/<父>-<短名>/` + `_beacons/<父>-<短名>/`;父 = controller ⇒ `ctl-<短名>`),会话名 `<短名>-from-<父>`,由总控跑 `branch-line`、它再调 `dispatch --tmux` 开出。⛔ 不是同目录第二个会话 —— 「同一角色目录两个活会话 ⇒ 停」(§4)照旧。**只许一层**(v4.97 B269,用户 12-09 裁「暂时先」;以前写「深度不限」):附属线下面不许再开附属线 —— `branch-line` 拒(退出 4)并给「改挂上一层父线」的照抄命令;已有的更深的线照常用。**同题竞争里临时起的一次性参赛进程不算线**(v4.110,用户 12-12 裁):不登记(不进 roles.tsv)、没有信标、不发消息、赛完即退,与 Agent 子代理、跑测试同类,显示为发起会话 tmux 窗口里的分格,任何一层的线都可以起;给它登记角色、建信标或让它发消息 ⇒ 它就是线,照「只许一层」办。
- **附属线的上级 = 父线(v4.97 B269,用户 12-09 定稿七条)**:附属线 = 登记了「岔自 <父>」的线,话题也好任务也好,不分种类。① 附属线与父线互发消息一律放行(`guard-sendmessage` 双向放行;依据分支的「岔自」或父线 `## branches` 那一行,有一处即可);提问、交付先发父线(`sessions-here --addr <父>`),父线已关 / 睡着 ⇒ 发总控(守卫拦发往已关父线旧地址的消息并指路总控)。② 总控知情不经手:开线、交付、关线各一行流水,看板照常显示,不给总控发消息。③ 开线仍由总控执行,父线一句话转请;`branch-line --model <名>` 指定模型(只给模型名,effort 照默认),不给用派工默认。④ 验收归父线或用户;关线由父线或用户说一声、总控执行。⑤ 出工作区的话仍只有总控说。
- **一家子一起睡(v4.99,用户 12-09 裁「不存在给父线 sleep、其他附属线不 sleep 的行为」)**:父线与它醒着的附属线是一个整体。手动睡父线(看板右键 Sleep / `line-sleep <父>`)⇒ 先问「连同 N 条附属线一起睡?」,确认(`--yes`)后附属线先睡、父线最后;任何一条被挡(正在跑 / 草稿 / 后台活)⇒ 整组都不睡并逐条说明;整区睡同样附属线在前。**父线还有醒着的附属线就不自动睡**(why=branch-awake,不论附属线交没交付);附属线照常自己判,先睡下后父线下一轮再判。唤醒不联动。看板不论谁睡着都把一家子缩进画在一起,灰行用它醒着时的会话名。
- **名字太长 / 父线没信标(v4.96 B267)**:分支角色名 = `<父>-<短名>`,与所有角色名同一规矩 ≤24 字;超了 ⇒ `branch-line` 拒并给建议名与照抄即可的命令,加 `--role <短名>` 再跑(会话名不变)。父线只有工单、没有 `beacon.md` ⇒ `branch-line` 按模板补建再记,不拒(JSON 信标的区照旧拒)。⛔ 不要为此绕开 `branch-line` 手工开线。
- **只有真登记了才叫附属线(B267)**:没走 `branch-line`、工单也没有 `- **岔自**: <父>` 的线,⛔ 不许对用户或员工线说「已岔出」「附属线」—— 看板只认「岔自」,会把它画成并列线。确实只能手工开(`lines-layout --add` + `dispatch`)⇒ 工单照写 `- **岔自**: <父>`(可加 `- **父线停在**: <一句>`),`dispatch` 装单后自动在父线 `## branches` 节补登记并输出「已登记为 <父> 的附属线」;没看到这句 = 没登记上,别说已岔出。
- **三处记录(都由 `branch-line` 写,别手改格式)**:① 分支工单一行 `- **岔自**: <父>`,分支信标身份节一行 `- 岔自: <父>`(工单会被整文件替换,信标那行长命);② 父线信标 `## branches` 节一行 `- <日期> · 岔出 <分支> · 父线停在：<一句>`;③ 流水一行。看板按 ①② 把分支线缩进画在父线下面。
- **写权**:分支线隐含可写自己的角色目录与信标目录;另外**继承岔出那一刻父线的写权** —— 父线在 claims 块里有一行 ⇒ `branch-line` 在它下面抄一行给分支(快照,不随父线后改);父线不在块里(不设闸)⇒ 分支同样不设。父线自己的角色目录不在继承内。守卫不用改:它本来就按「根下第一级目录 = 角色」读 claims 块。
- **收线**:谈完把一句结论写进分支工单「结论」格、state 改 delivered,然后 `line-close <分支角色>`;line-close 关完自动把父线那一行补成「… · 已收 <日期> · 结论：<一句>」并删掉抄的那行 claims(手动补标:`branch-line --mark-closed <分支角色> [--result "<结论>"]`)。分支目录留着当记录,同名不能再岔 ⇒ 换短名。`branch-line --list` 看全区岔出记录。

## §2 派工:一笔事务,两条路

- 派工分两类,按「用户有没有指定一个已经开着的会话」分 〔用户裁 09-09〕。
- 派工是**热路径事务**,只做那一刻非做不可的事;文件卫生(预算 / 指针)走 on_boot 与收工,不在这里 → #29

### 2.0 事务(数字守住:**≤3 次工具调用;用户「派」→ 收到回执 ≤90 s**)
三次调用 = ① 写单 + `dispatch` 一条命令(`--from -` 吃 heredoc)② `ToolSearch "select:SendMessage"`(SendMessage 是 deferred 工具,每个总控会话首发付一次,无解;已加载则省)③ `SendMessage`。〔v4.6 B12〕
1. **写单**(模板见 §5.1;事实 ≤3 条,多了给卷宗指针;目标 2–3 KB)。⛔ 不翻正本、不读模板、不查预算、不 `--help` —— `dispatch_gate` 那一格自含全部步骤,**路径照抄 `_beacons/bin/dispatch`**(cwd = 工作区根;实例 bin 在 `_beacons/bin/`,不在根下 `bin/`)。
2. **一条命令**:`_beacons/bin/dispatch <角色> --from - [--tmux | --bg] [--same-arc "<理由>"] <<'EOF' … EOF`(`--from <文件>` 亦可)—— 判闸 / 前置(开线:无活 · tmux 不撞名 · 目录已 trust)→ 验单(缺 档位 等必填 ⇒ 拒)→ 归档旧单 → 装新单 →(开线)→ 打印「SendMessage 照抄」块(`to` 此刻现算 · `notify_when_idle: true` · `message`)+ `log-*.md` 追一行。**判闸不过 ⇒ 磁盘零改动。**
   - 退出码:0 可投 · 2 已就位未派(类 A 没清:单已装好,报用户 /clear)· 3 两活 / 已有活 / tmux 撞名,停,报用户 · 4 用法 / 缺项 / 目录未 trust(装单前判出,log 记一行)· 5 自检失败(按 2.4 手动)。
   - **版本前提**(本区在哪版:`release-status`):**v4.86 起**开线失败的出口(预检未信任 · 撞信任框 · 45 轮未进花名册;**v4.87 起**再加窗格已退出 · `--bg` 45 轮超时)由 dispatch 自己 `notify.sh force` 叫用户(同原因 12 h 去重),stderr 多一行「已弹 / 去重未弹」,总控不重复弹、回报里转一句即可;更早版只写 stderr,总控得自己转告用户。**v4.87 起**旧单 state 不是终态 ⇒ 照常归档、照派,归档件首行标 `- superseded: 未核 …` ⇒ 核过交付的单,派下一单前先把 state 改 `delivered`。
3. **投递一次**:`SendMessage` 照抄那三项,**首行要一句回执**(角色 · title · 第一步),**带 `notify_when_idle: true`**(收方下次闲下来通知一次;不起回合、不耗 token、12 h 过期)。回执 = 送达证明 = 探针,三合一。
   - ⛔ **地址只用 dispatch / `sessions-here --addr` 此刻打印的,不从上下文取**(线重启 ⇒ socket 换了)→ #16、B11。
   - **投递失败**(`success:false` · ENOENT · `socket path is stale`;显式报错,不是静默丢)⇒ `sessions-here --addr <角色>` 一条命令取新地址,原 message 重发一次;退出 2 = 线不在 ⇒ 报用户或 `--tmux` 开新线。不 `pgrep`、不翻 `/proc`(10-02 实测手找 ≈80 s)。
4. **阻塞等回执**(§7 等待用阻塞式);**≥2 分钟无回执**才 `sessions-here` 看 state 列与 transcript 长没长(§4)。等交付靠 idle 通知,不轮询 transcript。回报已收到之后、或线已关之后才到的 idle 通知 ⇒ 总控不向用户转述、不解释、不记流水 → B322
- 量派工数字(调用数 / 说→发 / 投递 / 回执):`bin/line-metrics [--since 7d] [--project <子串>]`,只读 transcript,按需跑,不进 /boot /save。
- ⛔ 不登记 pid / bg id 进信标(§0 存命令不存值;pid 每次重启都变,`sessions-here` 就是注册表)。
- ⛔ 不先投探针再投工单(新线天然干净,回执兼任;探针只留给 §4「沉默的旧线判死前」)。
- ⛔ 派工路径不跑 `beacon-size` / `check-pointers`(它们关乎文件,不关乎这一刻)。
- **多条线并行派**(v4.85 B253;写法 12-07 按实测改):写集不相交的几条线 ⇒ **一条 Bash 命令里各线 dispatch 用 `&` 放后台、各自输出存各自的文件,末尾逐个 `wait` 收退出码再打印**;随后同一条回复里并行发各线的 SendMessage。⚠️ 「同一条回复里并行发多个 Bash 调用」实测仍是一个跑完再跑下一个(12-07:两个各 3 s 的调用,第二个在第一个结束后 0.08 s 才开始),省不了时间。不必一条派完再派下一条(开线类每条还要等进花名册,串行时一条卡住全等;12-07 沙箱:单条 2.18 s,两条用下面写法共 2.16 s,两份输出互不串)。
  ```bash
  O=$(mktemp -d)
  _beacons/bin/dispatch <角色1> --from - --tmux >"$O/1" 2>&1 <<'EOF' &
  <单 1>
  EOF
  p1=$!
  _beacons/bin/dispatch <角色2> --from - --tmux >"$O/2" 2>&1 <<'EOF' &
  <单 2>
  EOF
  p2=$!
  wait $p1; echo "<角色1> rc=$?"; cat "$O/1"
  wait $p2; echo "<角色2> rc=$?"; cat "$O/2"
  ```
  同一角色并发由 dispatch 的锁挡下(第二个退出 3,磁盘零改动;**锁 v4.85 起才有**,更早版同角色并发会丢单)。v4.85 起每派一条约 5–7 s(B256:sessions-here 一遍读注册表)。

### 2.1 类 A:用户指定已开会话 ⇒ 走闸
- 规矩:派**新交付物**前,先验目标会话已 `/clear`。判据是「不背着上一交付物的上下文」,不是字面「刚跑过 /clear」:新开做完 onboarding 的算干净;做完一个交付物的不算。
- **必须先查再判;每次派工那一刻都查**:「握手时干净」≠「派工时干净」→ #39
- **有草稿不派**(B185,11-16):目标线输入框里有用户没发的字 ⇒ `dispatch` 退出 9、磁盘零改动、打印草稿;没有越过开关 —— 换一条线,或问用户这段草稿还要不要,⛔ 不替用户清输入框。读不出输入框(非 tmux 线 / 对话框画面)⇒ 放行 + warn。与清线、关线、重开同一条规矩:idle ≠ 用户没在打字。 → B185 [bin]
- 读数:`bin/sessions-here` 每行给 transcript KB / 用户轮 / 助手回合;干净 ≈ 15–25 KB · 用户轮次只有 `/clear`、`/model` 类本地命令 · 助手回合 0。
- 盲区:desktop `/clear` 后新 transcript 要到第一条消息才出现 ⇒ 替代判据 = 旧进程消失 + 注册表非 running + 用户声明已清。
- **目标线被 daemon 回收**:`dispatch` 自己处理 —— `daemon.log` 有其 `bg retire` 行且有 transcript ⇒ 同一把尺子判脏:干净或 `--same-arc` ⇒ `claude attach` 唤醒原线再投(log 记「唤醒回收线」);脏 ⇒ 退出 4,提示 `--bg` 开新线。被 `claude stop` 的线不唤醒(agents 里同显示 `done`,只有 daemon.log 能区分)→ #37
- **回收线没唤醒而开了新线**(脏 / 总控直接 `--bg`):`dispatch` 打印「注意:旧线 … 已被 daemon 回收」⇒ 总控**必须转告用户一句**(网页旧页不会再回应;要旧对话 = 干净终端 `claude attach <id>`,别与新线同写一目录),新线工单「事实」列旧线未 /save 的去处 → #41
- 没清 ⇒ **不派**:工单先写进该线 `assignment.md`(§3;`dispatch` 退出 2 就是这个状态),报用户请其 `/clear`(或经用户同意由总控 `bin/line-clear <角色>` 代清);员工开机时接上,零损失。
- 不触发闸的:同一交付物中途的提示 / 纠偏 / 勘误。**同弧延续**(收尾单直接改上一交付物的产物)要么走闸、要么 `--same-arc "<理由>"` —— 理由进 log,收工时进 handoff;静默跳过就是违反。
- 闸失守的根因 = **控制器自己被 compact**,派工时只剩协议的有损摘要 → #1。结构性修复三条:
  - ① 闸的一行版进 `MEMORY.md` 索引;
  - ② `controller.md` 带 `dispatch_gate` 绊线 —— 写工单那一刻一定撞见;
  - ③ 闸在 `bin/dispatch` 里,装单那一刻自动跑,不靠记得。

### 2.2 类 B:用户未指定 ⇒ 控制器自己开新会话
- 做法:`dispatch <角色> --from <单> --tmux`(v4.3 起缺省;内部 = `tmux new-session -d -s <角色> -c <角色目录>` 跑 `umask 0002; unset CLAUDECODE $(compgen -v CLAUDE_); claude <同下参数>; exec bash`,等 `sessions-here` 认到;工作区有 `_beacons/staff-settings.json` 就缺省 `--settings` 它,`DISPATCH_SETTINGS=<文件|none>` 覆盖;tmux 名被占而 pane 里只有 shell(残留壳)⇒ 自清并记 log「清残留壳」,有 claude / 别的作业 ⇒ 退出 3 〔用户裁 10-02〕)。`staff-settings.json` 挂两个 hook(脚本从 skill 路径调用,不拷进实例;出错一律放行并写 `~/.local/state/controller-staff/hook-errors.log`):`reanchor`(§1.4)与 `guard-claim` —— PreToolUse 写闸,按 `controller.md`「线」节的 ```claims 块拦越出写权的 Write / Edit / NotebookEdit(Bash 只认 `>` `>>` `tee` `sed -i` `cp/mv` 目标,尽力而为);`<角色>: *` = 不设闸。旧做法 `--bg` 已弃(10-02,v4.3;会话名改按 §5.1 `name:`)。新会话天然干净,**不需要闸** —— 闸从「要记得查」变成「结构上不可能脏」。
- 前置现查(工具做):该角色目录**无活会话**。有 ⇒ 退出 3,不开第二个(§4 两活 ⇒ 停),报用户:「目录 X 已有活会话 pid N —— 派给它(走类 A)还是关掉重开?」
- 开完:回报里列出开了哪些(用户 `claude attach <id>` 随时接管;`claude agents` 列表 / stop / rm)。身份、pid、地址一律 `sessions-here` 现算,**不写信标**。
- ⛔ 不用 `Agent` 子代理当工作线(吃控制器上下文,控制器变工人)→ #14
- ⛔ 控制器层的小工具自己写自己测;编排只给工作线的代码任务且要用户明说 → #18

### 2.3 两条路共同的前置
- **写集不相交才并行**:两单会改同一文件(或同一产物目录)⇒ 不并行。「一目录一线」是它的平凡解;共享资产默认只读,要改就写变更记录并告知控制器 → #12
- **资源切片按线分**:共享机器上的 CPU 核 / 队列作业数 / 独占窗口由控制器排,线之间不重叠;谁先用完谁报。

### 2.4 手动序列(工具退出 5、或实例还没有 `bin/dispatch` 时;步骤相同,人做)
1. `sessions-here`:类 A 看该角色读数干净否 / 类 B 看该目录无活会话;两活 ⇒ 停。
2. `mv <角色>/assignment.md <角色>/archive/assignment-<日期>-<slug>.md`;写新单(必含 档位 / 智力档位 / 硬预算)。
3. 类 B:`cd <角色目录> && claude --bg --permission-mode bypassPermissions --name <会话名> --remote-control-session-name-prefix <目录名>`。
4. `sessions-here --addr <角色>` → `SendMessage`,首行要回执,并让它读 `~/.claude/skills/boot/SKILL.md` 开机(`dispatch` 打印的首行模板就是这句);`log-*.md` 追一行。
5. ≥2 分钟无回执 ⇒ `sessions-here` 看 transcript 长没长。

## §3 信标契约:文件 = 角色 = 稳定名;三容器三寿命

### 3.1 布局 〔用户裁 09-09:长短命分文件〕
```
_beacons/
  controller.md              总控长命信标(≤9 KB,不按区放宽;到 90% ⇒ 把 contract / dispatch_gate / on_boot / standing_orders 里最长的节全文搬 archive/<节>-<月>.md,正文每条留一行版 + 指针,实测能压回 87%,B242)
  staff-common.md            员工共享:铁则 / on_boot / 工作区级债坑 / inbox(≤12 KB)
  <角色目录名>/beacon.md      线级长命(≤10 KB):身份 · 铁则补充 · outstanding_debt · hazards · pending_rulings · inbox · completed · pointer
  <角色目录名>/assignment.md  短命工单:一个交付物一份,派工时【整文件替换】,旧份 → <角色>/archive/assignment-<日期>-<slug>.md
  handoff-YYYY-MM-DD.md      总控每轮收工的 delta 快照(≤6 KB);旧份 → archive/
  log-YYYY-MM-DD.md          流水:append-only 的派工 / 回执 / 事件日志;按日一份,旧份 → archive/
  archive/  bin/  _role-template/
```
- **三容器三寿命**:`beacon` 放契约与债(不因别人做完一件事就变假)· `handoff` 放这一轮的 delta(做了什么 / 悬账 / 校准)· `log` 放流水。流水没有自己的容器,就会挤进 handoff,再挤进信标 → #26
- **分文件的理由**:短命容器整块覆写时会顺手清掉长命数据,而「覆写前先扫」是又一条要记的纪律;寿命边界落在**文件**上,覆写就物理上碰不到别的东西 → #2
- 字节预算由 `bin/beacon-size` 守,**在 on_boot 与收工跑,派工路径不跑**;OVER ⇒ 搬家(叙事 → log/archive,数据 → README/NOTE)。
- `assignment.md` 整文件替换、不累积:超 6 KB 只 warn,不算 OVER;员工开机看到就在回执里报「工单过长」。

### 3.2 节(节名即字段名;谁写谁读;寿命)
| 节 | 含义 | 谁写 | 寿命 |
|---|---|---|---|
| 身份 | role / 认领目录 / 权限类;pid、地址**只写「用 sessions-here 现算」** | 各自 | 长命(不存值) |
| ⛔ 铁则_持久 | 档位 / 语言 / 锁定面 / 本区红线 —— **on_boot 第一条必读**(高频 clear 的线,教训随会话蒸发;写进顶层 + 自举必读才是结构性修复) | 员工 | 长命 |
| `on_boot` | /clear 后唯一自举清单(3.3) | 自己 | 长命 |
| `assignment.md` | 工单(§5 模板);状态变化员工写回 | 控制器整文件替换 | **短命** |
| `dispatch_gate` | 绊线文本,控制器写给自己 | 控制器 | 长命 |
| `dispatch_queue` | 每线三格表:工单指针 · 状态枚举(queued/active/blocked/delivered/frozen)· 下一闸 | 控制器 | 长命(值只许枚举) |
| `outstanding_debt` | what · facts_for_whoever_claims_it · registered · claim_now · provenance(现查/转述);**已兑现的当场销账** | 员工 / 总控 | 长命 |
| `completed` | 日期 + 一句话 + 证据位置 | 员工 | 长命 |
| `hazards` | 会咬人的环境事实(只收静默出错的;线级 vs 工作区级分开) | 员工 | 长命 |
| `inbox` | 控制器路由来的不急事实:date / topic / fact / why / boundary / source | 控制器写员工读 | 长命 |
| `pending_rulings` | 等用户裁定 / 验收 / 亲手做一步的事;看板左侧栏「Waiting for you」直接读这一节 ⇒ **当场记、当场划**,写法 `- MM-DD · 一句话问题?建议:X`(五条规矩见表后;B178) | 双方 | 长命 |
| `standing_orders` | **已裁决的长命指令——不要重新拿来问**;含「提醒义务」型条目(每次报盘面都要提,它靠重复才起作用) | 总控 | 长命 |
| `downstream`(可选) | 下游工作区 / 子控制器指针表(控制器有层级:项目级 → 工作区级 → 员工线) | 总控 | 长命 |
| `durable_findings_pointer` | 长期教训在 memory 哪个文件——只放指针 | 各自 | 长命 |

- **待裁清单五条**(B178,用户 11-14 定「对工作模式非常重要」;清单不可信 = 看板那一栏不是空的就是过期的):
  1. **当场记**:回复只要是「等你」情形(要用户裁定 / 验收 / 亲手做一步;**请用户代转一句 / 代做一步也算**,如「请你转告那边的总控」「请你在那个窗口点一下」),**同一轮**在 `pending_rulings` 加一行,再收口。谁记按第 4 条:总控记 `controller.md`;员工线只在用户正在该线直聊时记自己的 `beacon.md`,否则报总控、由总控记。
  2. **写法**:`- MM-DD · 一句话问题?建议:X`。一条只问一件事、只占一行;不用加粗、反引号、链接;问题 ≤24 个汉字,建议 ≤12 个汉字;数据与卷宗路径留在聊天或卷宗里,不进这一行。
  3. **当场划**:用户答了(或事情自己解决了),**同一轮**删掉那一行,往当日 `log-*.md` 追一句 `- HH:MM 裁:<问题> ⇒ <用户的答>`。
  4. **员工线**:待裁照旧先报总控,由总控记;只有用户正在那条线里直聊时,才由那条线自己记、自己划。用户在员工线窗格里直接答了的待裁(不论谁记的),由该线当场划掉并在回报里带一行「裁:<问题> ⇒ <用户的答>」;记在 `controller.md`、该线写不到的,当轮报总控,总控收到当轮划(B178-d)。
  5. **过期**:挂满 14 天没人理的条目,/save 时由该区总控重新问一次或删掉(删也记一句流水),不许原样留着。
- **重复口径**(D10,v4.20):铁则在 `CLAUDE.md` 与 `staff-common.md` **有意重复**;其它规则一处正本,别处**一句 + 链接**;每层带「不属于这里」节 → B58

### 3.3 `on_boot` 标准
- **通用步骤的正本是 skill `boot`**(`~/.claude/skills/boot/SKILL.md`):一条 `boot-report` 拿齐门禁、读数与信标原文 → 本区现查串成一批 → 盘面 ≤15 行 → 等派。收尾的正本是 skill `save`。本文不再抄全表。
- 实例信标的 `on_boot` 只写**本区专属**现查项(2–4 条,每条一条命令);本区收尾附加项写 `save_extras`。
- 总控盘面**必带项**:**「等你」在最前**(`boot-report` 的 `== 等你` 读数:各信标 pending_rulings 未裁条数 + 最老一条挂几天,按条内日期算 ⇒ 待裁条目写上提出日期 `MM-DD`);`standing_orders` 里的提醒义务;时间轴上最近的节点还剩几天(管家模式:节点到了主动报);`bin 漂移` 读数一行(实例 bin ≠ 正本,同步要用户点名;跨实例总览 `boot-report --drift-all`)。
- 总控开机还看:`staff-common.md` 的工作区级债 / 坑 / inbox;花名册与 `ListAgents` 对照(工具在会话侧,`boot-report` 打不了)。
- 员工两条习惯(不是步骤,所以留在这里):**先读顶层长命节**;**边做边写顶层,不等收工** → #21
- 员工在**另一 git 根**(worktree / 独立仓)启动 ⇒ 加载不到根分区 memory,不报错只是不知道 ⇒ 本区 on_boot 明读根分区 `MEMORY.md`,**只在 `git rev-parse --show-toplevel` ≠ 工作区根时**(同仓子目录已自动载入,再 cat 每次白付 ≈5 KB → B58 v4.21)(staff-common 模板已带)。

### 3.4 写回信标三步 + 热文件纪律
1. `cp` 备份;2. 只做追加或整块替换,**按引文 / 小标题定位,不写行号**;3. **回读断言**:diff 只有预期行,新条目字段齐全且不是空壳;再跑 `bin/beacon-size --against <备份> <信标>`:净减 >30% 字节或条目少 >5 ⇒ `SHRINK`(退出 3)= 疑整份重写丢了内容,对 diff 找回;确属搬家 ⇒ log 记一行搬到哪再放行 → N9
- JSON 信标另加往返比对:用能逐字节复现原文的序列化参数写回(`beacon_write.py` 的 `detect()` 示范;各文件尾换行约定不同)。
  - 推荐 `beacon_write.py` 的 `set_key` / `update`(原子写:先 detect、写 `.tmp` 再 `os.replace`,失败时原件不动;命令行 `python3 -I beacon_write.py set-key <fn> <key> <json值>`)。手写时用 `open(fn, encoding='utf-8')` 读 str(不是 `'rb'`)、先 detect 再打开写;⛔ 不把 `open(fn,'w'/'wb').write(...)` 写成一个表达式(参数求值前文件已截断)。`beacon-size` 对 0 字节 / 非法 JSON 信标报 `BAD`(v4.35 B99)→ #45
- **热文件纪律**:并行后两条线同改共享文件会互相覆盖且无提示 ⇒ 员工结论先落**本目录**(README / NOTE);共享正本(项目日志、staff-common 的债坑)**只由控制器收工时汇入**;员工要追加就写自己 `beacon.md`。唯一例外:用户在员工线直聊时点名要存工作区正本(`notes/` 等)⇒ 线照用户说的写,当轮向总控报一行写了哪几个文件;被 `guard-claim` 拦 ⇒ 不绕,内容先落本目录,同一行里请总控汇入 → B323

## §4 投递与寻址:角色 = 目录;地址现算

- **角色 = 启动目录** 〔用户裁 09-03〕:根 = controller;子目录 = 员工 = 其认领目录。
  - **工位放哪**(B214 / B218):新建的区员工线工位在 `<根>/_lines/<角色>/`(B222;v4.70 及以前开的区容器叫 `lines/`,表头 `# lines-dir:` 定名)、登记在 `_beacons/roles.tsv`;更老的区是根下第一级。整套目录规矩只此一页:`reference/workspace-layout.md`。
  - **壳根下未登记的子目录不是角色**(v4.27,v5 规则 6〔用户裁 10-24〕):代码仓(`<根>/appsim/`)、`issues/` 及其下、其它没有 `_beacons/<名>/` 的子目录 = 非角色目录。`boot-report` 退出 13、`sessions-here --whoami` 退出 6、`dispatch` 退出 13(名字带 `/`、叫 `issues`、或未登记且 `.git` 是目录的完整仓;worktree 线 `.git` 是文件,照常放行)。在代码仓里干活的会话不进花名册、不能被派工。
  - **壳包代码,不用 submodule**(v4.29 B87 成文;v5 规则终稿第 4 条〔用户裁 10-24/25〕,实现 v4.27):壳(工作区根;**git 可选,备份不靠它**〔用户裁 12-01,v4.81〕)里住代码仓(各有自己的远端)、worktree 线、`issues/`,它们**不进壳仓**。① 壳 `.gitignore` 默认忽略 `/<代码仓>/` `/line*/` `/issues/`(模板 `templates/shell/gitignore.fragment`,`# >>> shell-init` 块);② `.githooks/pre-commit` 拒 gitlink(index 里 mode 160000)与暂存单文件 > 10 MB(`SHELL_MAX_MB` 可调;确需放行 `--no-verify` 并在流水记为什么);③ **新壳一律 `bin/shell-init <根> [--repo <仓>]…`**,不手抄:缺省只写 ① 的 `.gitignore` 块,不 git init、不装钩子、不提交(非 git 工作区照常跑全流程);壳要当 git 仓用才加 `--git`(根不是仓 ⇒ git init;装 ②,`core.hooksPath .githooks`;index 已有 gitlink ⇒ 退出 3,不替人 rm;幂等);④ 不用 submodule;⑤ **代码仓里不写壳路径**(代码仓要能脱离壳单独克隆、单独跑;壳指向代码仓,反过来不行)。
  - 名字是给人看的标签(派生名每次启动重掷随机字节,宿主标题还会覆盖它);pid / socket / sessionId 每次启动都变 ⇒ 稳定键只有目录,稳定名只有信标文件名。
- **工具 `bin/sessions-here`**:无参 = 花名册(role · pid · 权限类 · uds · transcript KB / 用户轮 / 助手回合 / 闲置分钟)· `--addr <角色>` 给 `SendMessage` 的 `to` · `--whoami` 自认。活 = 注册表 + `kill -0` + socket + procStart 一致;认领的 `--bg-spare` 按注册表判。
- **派工前、转话前、写自己地址前都现算,不抄信标、不用上下文里记着的地址**(resume / 重启后 pid 与 socket 都变,旧地址 `SendMessage` 回 ENOENT / `socket path is stale`)⇒ `sessions-here --addr <角色>` 一条命令重取再发 → #16、B11(v4.6)
- ⛔ **`to` 永远是地址,不是角色名**(v4.33 B95):员工给总控、总控给员工、任何线之间,`to` 只能是 `sessions-here --addr <角色>` 的输出(`uds:…`)或派工消息里的 `from=` 原文;花名册第一列是角色不是地址;SendMessage 查无此名会在**全机**模糊匹配并推荐别的工作区的会话(`controller` → head 的 `controller-staff`),⛔ 不按推荐确认,被拒就重跑 `--addr`。PreToolUse hook `guard-sendmessage`(cs-guard)拒裸角色名 → #43
- ⛔ **同一角色目录两个活会话 ⇒ 停止、不做任何操作、报用户** 〔用户裁,原话〕(工具退出 3 并全列,绝不挑一个)→ #17
- **空壳不算活会话** 〔用户裁 09-11〕→ #31 #32。Claude Code 会把交互会话「续接到后台」(Remote Control / daemon;transcript 末行 `continued-in`);⚠️ 有 `continued-in` ≠ 空壳,续接可能从没被用、用户仍在旧进程里。
  - 空壳的定义 = **对话已证实搬走**,三条全成立:① 有 `continued-in` ② 后继活着、有自己的 transcript、其中有 marker 之后的对话 ③ 旧 transcript 在 marker 之后无对话(bridge-session / cost-state 元数据不算对话,mtime 不可信)。
  - 成立 ⇒ `sessions-here` 单列 `STALE→<后继 pid>`,`--addr` / `--pid` / `--whoami` 跳过它;否则照常算活,行尾注「continued-in 未生效」。
  - **总控可以自清**,唯一路径 `sessions-here --reap`;再加四条全成立才 SIGTERM:④ 后继不在旧 pid 的进程子树(杀父连子)⑤ 后继由 daemon 托管(argv `--bg-spare` / 祖先 `bg-pty-host`)⑥ 旧 pid 不在 `claude agents --json` ⑦ 旧 transcript 闲置 ≥10 min。
  - 杀后核后继仍活;不活 ⇒ ALERT 报用户(修复 `claude --resume <sessionId>`)。任一条不满足 ⇒ `keep` 并列原因,报用户。`REAP_AUTO=0` 把 `--reap` 降为只报告。
  - 「总控不自杀」仍成立:自己 = 后继,不在候选里。**员工侧兜底**:`--addr controller` 退出 3 时改用派工消息里的 `from=` 地址回报。
- **权限类同类才通**:bypass ↔ bypass、prompting ↔ prompting;不同类 ⇒ `hold`,缓冲满或对方关闭 ⇒ **静默 `expired`**。「跑了一堆 Bash 没弹框」不是证据(allow 规则能让 prompting 类无提示跑掉)→ #3
- **`SendMessage` 返回 success ≠ 送达。** 送达证明 = 对方的回执(工单首行要求的那一句);**≥2 分钟无回执** ⇒ `sessions-here` 看对方 transcript 长没长;没长 = 没送到,不许假设送到了 → #3
- `uds:` 寻址一次即通(尽管工具说明只提名字);`--bg` 开的线在第一条消息前 transcript 不存在、权限列显示 `bg?`,收到工单后变 `bypass(transcript)` —— 正常形态,不是故障。复验记录在维护者内部更新记录里(未随公开版发布)。
- **观察不打扰**:控制器经 transcript / 注册表 / 文件系统看员工在干什么,零打扰;交付物完成才收回执,中途不问进度。
- **信标那格会说谎**(对方死了没人改它)⇒ 判活用三仪器现查(进程 / socket / 注册表);**判死前先发一句探针**(「若卡在未决问题上一句话报我」)—— 「等用户回应」与「断气」在仪器面同形 → #4 #8
- **观察面盲区**:setsid 脱管的作业不在 session 进程树下,ps 面不可见;`SendUserFile` 直发不落文件系统痕迹。
- **假死三型**(判死前逐一排除;通用:看助手回合的**内容**,不只看数量)→ #19
  - ① 上游 529 —— transcript 有 user 记录、零助手回合、无 API 连接,或唯一回合是 `API Error: 529` ⇒ 投给它的工单随那回合作废,恢复后重发;拿一条正常线做对照;
  - ② `--resume` 后的会话对系统「Continue」只回「No response requested」⇒ 用户敲一下回车或开新会话,别反复 resume;
  - ③ 在等用户点头。
- **员工在子目录启动 ⇒ 加载不到根分区 memory**,不报错只是不知道 ⇒ on_boot 明读(§3.3)。
- 个性化配置(名字、模型)只落用户 `~/.bashrc` 与我们的 `bin/`,**不进 `.claude/`** 〔用户裁 09-04〕→ #20。员工线模型由 `bin/dispatch` 传参(§5.1),不落任何 settings 文件,与此一致(v4.18)
- ⛔ **找文件不从 `/` 起搜**:Claude 的 `find` 实为 bfs(8 线程),`find /`(或任何走进 `/run/user/<uid>` 的遍历)会钻进 kio-fuse 自镜像死锁成 D 态,杀不掉且让整机休眠失败(10-26 head 调研子代理一次 `find / -name` ⇒ 13 线程 D 态 20 h,4 次 hibernate 失败)。只在工作区 / scratchpad / 已知路径下搜;真要全盘用 `plocate` 或 `find <root> -xdev` 并排除 `/run /proc /sys`;起 Workflow / Agent 时这句原样带上。 PreToolUse hook `guard-blast`(cs-guard)拒遍历器从 `/` `/run/user…` `/proc` `/sys` 起搜(无 `-xdev`);D 态遗孤由 ws-sweep 每小时报(v4.34 B98)→ #44
- ⛔ **瘦身 / 清理只对运行记录**(信标 · handoff · log · archive · notes);计算案例与结果(issues/<单>/ 算例、pilot_*、场文件、其仓 git)不碰、不建议,只报大小。(v4.34 B96,用户裁 10-26)

### 4.1 员工之间的通信 〔用户裁 09-30〕
- ⛔ **员工线不给工作区外任何会话发消息**(head、别区总控、用户别的会话都算;本区线也只限工单 `协作方` 格列出的,以及附属线与它的父线):要问别区 / head 的事 ⇒ 写进回报或 `pending` 交自己总控,由总控按下一条办。由 PreToolUse hook `guard-sendmessage` 执行:员工 cwd 发给解析得到的非本区总控 / 非协作方 / 非父线或附属线 / 非 `main` 会话 ⇒ 拒(v4.36 B100;父线 ↔ 附属线放行 v4.97 B269,见 §1.5)→ #46
- **实例区与 head 少来往**〔用户裁 12-27〕:跨区的事,实例总控**先问用户**,不经 head 转;找 head 只限两种 —— 平台求助(平台毛病卡住了活)、出区危险(影响面出了本工作区,§0.1)。不卡活的平台毛病只记本区当日 `log-*.md`,行首固定写 `- 平台毛病 · HH:MM · <症状>`(head 体检时自己 grep),不逐条上报 → B321
- **别区的状态不转述、不推算**〔用户裁 12-27〕:head 只说「去那个区看」;实例区仍收到别区状态的转述 ⇒ 当快照,报用户前先请用户确认。员工线碰到别的区在办的事 ⇒ 只放指针,不推算、不催、不标「急」(反例 12-26:用户已办完的事被报了两次急)→ B321
- **总控收到别区员工线来信** ⇒ 只回一行「报你的总控,head/本区不直接回员工线」,把事实转给对方总控,不做活(v4.36 B100)。
- **head 派来的平台层的活,实例总控用 SendMessage 回 head**(v4.85 B255;v4.112 收窄):只限平台层的事(升级通知、规则广播、健康告警)。用户对 head 说的话要落到别区 ⇒ head 请用户到那个区说一句,不转达。来信 from 是 head 总控且属平台层 ⇒ 当上级派单:收到先 SendMessage 回一句回执,做完的回报、中途要用户拍板的事也 SendMessage 回来信的 from,终端照写一份给用户。用户不看实例终端,只看 head 转去的结果(12-07 demo_ws 5 条要回、0 条回到 head)。`guard-sendmessage` 按会话**启动目录**判身份(v4.85),总控 shell cd 进 `_beacons/` / 代码仓 / `issues/` 也不会被当成员工线拦下;真被拦 ⇒ 把拒信原文报用户,不改发给自己。
- **默认隔离**:工单没写「协作方」⇒ 不与其他员工通信。并行线本来就不需要;互相打扰会打断「一个会话一个交付物」。
- **总控声明连线**:哪些线有关联,派单那一刻总控最清楚 ⇒ 写进工单的 `协作方` 格(§5.1):`<角色> · 允许直发:<事实类型>`。
- **文件优先**:有关联的线优先共享一份卷宗或接口说明,异步读写 —— 不打断对方、有记录、对方不在线也不怕。
- **直发只传事实**:只用于「对方不知道就会白干」的事实(例:「接口改了,旧的别用」)。派活、改分工一律经总控或用户,否则全局视图失真。
- **抄送一行**:每直发一条,在当天 `log-*.md` 追一行 `HH:MM · A→B · <事实>`。总控收工时能看到全貌,又不占它在线的 context。
- **广播**(「通知其他相关 session」):总控按各线工单的协作方表逐个发,或写进 `staff-common.md` 的 `inbox`。
- 为什么不全经总控中转:总控的 context 是整个系统最贵的资源(它几乎每天因为太满而重启),每转一次都在加速这件事。为什么不放任自由互发:「两线认领同一格」(#10)和共享文件互相覆盖(§3.4 热文件纪律)都是横向协调失控。

## §5 工单纪律(控制器侧)

### 5.1 工单模板(`assignment.md`)
- **正本 = `templates/_beacons/_role-template/assignment.md`**(每格带一句填法),本文不再抄第二份。目标 2–3 KB;`bin/dispatch` 对 >6 KB 只警告。
- 缺 **档位 / 智力档位 / 硬预算 / 回报路由** 任一项,`bin/dispatch` 拒收 → #11
- **智力档位两态**:默认 ⇒ dispatch 开线一律 `--model claude-opus-5-6 --effort medium`(v4.111 起,用户 12-23 裁;工单写旧默认 claude-opus-5-5 ⇒ 按现默认开线 + warn)(两个都传:只给模型时 effort 取 settings 里该模型存的值),不继承总控、不继承全局 settings;非默认(写了别的模型 / effort)⇒ 单照装、不开线、退出 7,打印命令由**用户**手动开,线起来后类 A 投递;类 A 已开的线不改模型,不符只 warn。ultracode 默认不开(仍走 §1.3 `--ultracode`)→ B50(v4.18)〔用户裁 10-18〕
- **`能力:` 可选、走白名单**(现只有 `chrome` ⇒ 开线加 `--chrome`;`branch-line --cap chrome` 写同一格):白名单外 ⇒ dispatch 退出 4 拒派、单没装;不写 = 行为不变。不做任意参数透传,白名单永不放权限模式类参数。`claudeInChromeDefaultEnabled` 只认全局 `~/.claude.json`、不能按目录开 ⇒ 只走启动参数。类 A 已开的线不补,只 warn;要补 ⇒ `line-reopen <角色> --chrome`(线闲、输入框空:打 /exit → 原窗格 respawn,同会话号 `--resume` + 原参数 + `--chrome`)→ B236(v4.78)〔用户裁 11-24〕
- **`name:` 必填 = 会话显示名 = 任务名**(有 issue 号用 `issue<N>-<slug>`,无号用 `<对象>-<动作>`;git 区的分支名与它什么关系按区填,见 `appendix-git.md`);⛔ 不以 line 开头。开线 ⇒ `--name <name>`;已开会话换题 ⇒ dispatch 在线窗格打 `/rename <name>`(即时生效,寻址照旧按 cwd)。目录 / 角色 / tmux 名不动。新单缺 / 以 line 开头 ⇒ 拒收 → B33(v4.12)〔用户定 10-14〕;总控与员工对用户称线也用它(§6),角色名只作地址 → B37(v4.14)
- **`算力:` 默认句照抄**(模板那格;不写不拒收):本地并行 ≤ max(2, nproc/4)、批量 nice -n 19、开新批前算上自己在跑的、起 workflow / Agent 时提示词原样带上 —— 子代理按 nproc 自定并行,三批叠 40 路占满 20 核 → B29(v4.17)
- 格与格之间的两条 why:**工单是命令,不是卷宗**(事实 ≤3 条带 provenance,多了给指针)→ #29;**回执 = 送达证明**(§4)。

### 5.2 规矩
- **工单里的「事实」会变成执行者的禁区,所以不能有未自查的断言**:转述 ≠ 事实;写进去前自己跑一遍;每条事实回看原始输出(「动了文件」≠「动了那张表」;别处线的坑不当通则)→ #5 #9 #22
- **写工单前读完任务正文**的证据 / 判据 / 禁区三节;工单的设计倾向与带测量的正文冲突时正文优先,除非现查推翻 → #6
- **口径**:写「这条线此前交付过 X,记录在 <位置>,动手前自己读」,不写「你做过 X」—— 线持久、会话会 clear,「你做的」让接单人跳过阅读 → #7
- **接单侧镜像**:接手一个「已经想好怎么做」的条目,第一件事是把它的做法当**待验证假设**去测,不是去实现它。
- **控制阀**:工作线范围外的新发现默认不立项 —— 落档 = README「不做的」一节 + 报控制器台账;仅静默跑错物理类或用户点名才升格 → #15
- **补账不点名**:待填格由自然的下一辆车填,控制器不指定认领人 → #10
- **用户直派的单也要写进 `assignment.md`**(标「用户直派」),控制器只补录不重派 —— 它靠这一格看盘。
- **代裁授权**:用户可以用原话把某一范围的裁定权交给控制器(「你暂时代表我来做 X 的工作」);范围写进工单与交付物正文,范围外仍归用户。
- **主要矛盾优先**:每个新提议先问「主要矛盾变了它会不会作废」。
- **工单必有「主要矛盾」一格**:这单解决了哪些别的问题随之松动;松不动写为什么现在派它,或「不适用:<理由>」;`bin/dispatch` 缺 / 空 ⇒ 拒收(退出 4)→ B127(档 2,v4.45);13 条自问清单(维护者内部材料,未随公开版发布)
- **打扰人的门槛**(B51 v4.20;B244 降噪 K3 改口径〔用户裁 11-25:只有下一步在用户手上才弹横幅,员工回报不逐条弹〕):横幅由 `~/.claude/hooks/notify.sh` 的 hook 自动判,总控**不逐件 force** —— 员工回报首词「阻塞」、或总控本轮回复在问人(新待裁 / 要验收 / 请你代转一步)⇒ 自动弹横幅;交付(首词 完成 / 部分)⇒ 只进通知中心、不弹横幅;权限请求照弹。`notify.sh force "<会话名> · <一句>"` 只留给 hook 判不出的事:不由一条回报引出的系统级危险 / 事故(dispatch 开线失败 v4.86 起由它自己 force,见 §2.0)。⛔ 旧待裁复述不发〔用户裁 10-21〕
- **改系统行为的新功能(bin / boot / save / 协议)apply 前必做沙箱冒烟**:风险各一坑 + 基线,no-go 不上;发版另有 `release-smoke`(release 前置自动跑,不过拒发)与冻结清单 `reference/frozen.txt`(自改不许碰)〔用户裁 11-07〕→ B141 · B140(v4.52)

## §6 回报纪律(员工侧)

- **≤15 行,先结论**:一句过 / 没过(结果本身);接下来谁动只在需要时说:做完 ⇒ 只说结果,不挂「你不用动手」· 等你 ⇒「等你裁定 / 验收 · 对象」+ 建议 · 等线 ⇒「等 <线> 交付 · 时间」,不挂「你不用管」;不写每条回复都出现的固定套话(用户 11-17);再给小表 + 证据路径;证据落盘不贴日志;砍叙述不砍判据。**交付物完成才报,中途不报进度**(阻塞不算进度,见下文「卡住就中途问」)。第二句是「等你」⇒ 待裁按 §3.2 待裁清单第 4 条:报总控、由总控同一轮记;用户正在本线直聊时才自己记。(谁 ∈ 你 / 总控 / 外部 / 不等人;用「你」不用「用户」)
- **称呼 = 任务名**:回执 / 回报首行 = `任务名 · title · 第一步`(任务名 = 工单 `name:`;旧单无 name ⇒ 角色名);对用户只称任务名,首次可带(角色);角色目录名只进命令参数、路径、写权闸、tmux 定位 → B37(v4.14)〔用户网页侧栏认会话名〕
- **回报首词枚举**:`完成 / 部分 / 阻塞 / 放弃` 之一,总控原样引用。工单有 `验:` 行 ⇒ 先跑 `bin/verify-delivery`,总账一行进回报。
- **结论标来源**:入正本的结论标 `[读数]`(本次现量)/ `[文献]`(出自来源)/ `[判读]`(我的解释);要用户拍板的 `[判读]` 进 `pending_rulings` → N8(Kosmos 判读类准确率 57.9%)
- **引用要 HEAD 可解**:回报 / 信标 / 工单里每个引用,没看过本会话的人要能打开 —— 禁「方案 2」「刚才那个」、scratchpad 与 job tmp 路径;指路径就指工作区内的 → B4 B57(学 dsh-trim-cot-leakage;学 dsh(B58),v4.19)
- **结论 = 用户能读懂的那句**,不是仪器读数。**第一段写症状,不写结论**:哪个场景 / 出了什么事 / 这次做了什么 / 他以后会看到什么变化;判据与数字放第二段。抽象名词只在被一个场景锚定之后才可以用。判据:*他没读过卷宗的话,第一屏能不能说出这是在修什么?* → #25
- **理解负担是验收条件**:用户读不动的实现哪怕全绿也会被整份弃用 → #40。核心与配套分开;交付前给行数账(核心 N / 配套 M),M ≫ N 时主动给「最小版」。
- **验产物本身,别验一圈周边**:交付前对着产物问「它是不是我以为的那个东西」(栅格化比一下 / 数一下元素),比规格逐条比对便宜且更接近真相;36 个 agent 的对抗审查抓到的两个缺陷都能被分钟级直接检查抓到。
- **收尾永远是一次过档的机械三步**(归位 / 清理 / 一行回执)—— 交付物已过用户亲审即验证终点,收尾不是验证时刻。展示类交付不再验一遍。
- 语言:给用户拍板的段落中文;收尾句最易破功。
- **回报必写不同意之处**:不同意工单哪里 / 不确定哪里;没有写「无异议」。总控收到没有这行的回报 ⇒ 追问一句;v4.49 起工单也必有此格(`bin/dispatch` 缺 ⇒ 拒收,值可写「回报必写。」)→ B127(v4.45)
- **卡住就中途问,不等交付**:缺事实 / 缺裁定、往下做会做错 ⇒ 立刻回报首词「阻塞」+ 一句问题 + 你的建议,停在那一步等;总控回线后接着做(12-07 盘点:两个月 18 条「阻塞」16 条是这样往返的)。不另设首词;用户正在本线直聊时照常当面问。
- **带问句的不同意之处,总控当轮处理**(总控侧):回执 / 回报的「不同意之处」里有问句 ⇒ 总控**同一轮**二选一 —— 回线答复;或记进 `controller.md` 的 `pending_rulings`,并告诉线「已记待裁,先按工单做 / 先停」。⛔ 既不回也不记(12-07 同题对比赛的反例)。v4.86 起 dispatch 的派工消息末尾带这半句。
- **不主动弹桌面通知**:员工不调 `notify.sh force`,回报只走总控,弹不弹按 §5.2 门槛 → B51(v4.20)

## §7 作业与测量(通用四条 + 三条纪律)

- **恒真验证不跑**:「这个动作的哪个结果会让我改变行动?两个都不会 ⇒ 不做」;识别出恒真之后的正确动作是**跳过并说明**,不是照跑并标注 → #13。边界:自动钩子照跑 —— 问法是「不跑它我要付出什么」,手动验证不跑 = 零成本,绕过钩子 = 破一条硬规矩。
- **measured not inferred**:测试过 ≠ 证明;负控制必须能失败;「理由过期而结论恰好还对」的归因是坑 —— 单次异常记「未归因」挂起,连续两次才追查。
- **非 git 目录动手前**:全清单快照 + 记账 + undo 脚本;删 / 移前逐项看目标。
- **不热改正在运行的脚本**;**自述与现查不符时先查日志再判归因**,别急着判「凭记忆答题」。
- **等待用阻塞式**:一次挂住、完成时通知;别切成几十个轮询回合 —— 既烧 token,观感又与卡死相同。
- **进程清理只杀自己记录的 pid 及其后代**,⛔ 按进程名全机扫;判「自己的活跑没跑完」看自己输出里的成功分支,不看全机进程表。
- **开工自检:有在飞作业 ⇒ 该目录对你只读**(作业死了 ≠ 树空了,孤儿可能还在跑一棵改到一半的树)。

## §8 事后复盘:索引在此,叙事在 `postmortems.md`

每份 handoff 固定一节「校准:我判错被修正的」(模式:指令与现实冲突时现实赢);收进本索引时只留一行 —— **形态 · 改了哪条**;经过与日期在 `postmortems.md`。
- **员工把角色名当收件人**(`to="controller"`),SendMessage 全机模糊匹配推荐 head 总控:[bin] `guard-sendmessage` 拒裸角色名;[文字] boot / staff-common / §4「to 永远是地址」;花名册加表头 → #43
- **`find /` 钻进 kio-fuse 自镜像死锁**(bfs + kio-fuse 13 线程 D 态 20 h,四次 hibernate 失败):[bin] `guard-blast` 拒根起搜;[bin] ws-sweep `stuck_procs` + 看板黄条 #113;[bin] `kill-guard` D 态提示;[文字] §4 / staff-common → #44
- **JSON 信标被写成 0 字节**(bytes 传给 `detect()` 必 ABORT,而 `open(fn,'wb')` 已先截断):[bin] `detect` 拒非 str + 诊断;[bin] `set_key` / `update` 原子写;[bin] `beacon-size` 报 `BAD`、boot-report 透传;[文字] §3.4 → #45
- **员工线越级直发工作区外会话**(实例员工直发 head 总控问 _beacons 该装什么,10-22 / 10-27):[bin] `guard-sendmessage` 员工只发本区总控 / 协作方 / main;[文字] §4.1 两句 / staff-common / boot;总控侧一行口径 → #46
- **防线标签**(#42 起):「改了哪条」格开头标 `[bin]`(工具兜住)/ `[模板]`(格子兜住)/ `[文字]`(只靠读到、记住);`[文字]` 多的事故是下一轮该做成工具的候选 → N21

| # | 形态 | 改了哪条 |
|---|---|---|
| 1 | 派工闸三次失守(跳过查 / 自己被 compact / 同弧不写豁免) | §2.1 三条结构性修复 |
| 2 | 整块覆写工单格清掉长命数据 | §3.1 分文件 |
| 3 | 据 success 误报送达;权限类不同类静默过期 | §4 30 秒查 |
| 4 | 信标写 LIVE 两小时对方已死;未跑 ListAgents 就断定要重开 | §4 三仪器 |
| 5 | 转述事实写进禁区(不成立) | §5.2 自己跑一遍 |
| 6 | 按记忆写工单后才读正文,两次追勘误令 | §5.2 读正文三节 |
| 7 | 「你做过 X」致接单人跳过阅读 | §5.2 口径 |
| 8 | 两次误判「卡住」(在等用户点头) | §4 先探针 |
| 9 | 抄旧口径进工单(「先本地跑一趟」) | §5.2 现查线上口径 |
| 10 | 点名两条线认领同一格 | §5.2 补账不点名 |
| 11 | docs 单不写档位,执行者用最重档 | §5.1 档位必写 + 铁则进顶层 |
| 12 | 「互不依赖」未看共用产物目录 | appendix-hpc 每作业独占目录 |
| 13 | 识别出恒真仍照跑 | §7 |
| 14 | 控制器自己动手污染控制器 | §0 |
| 15 | 范围外发现自动立项 | §5.2 控制阀 |
| 16 | resume 后抄信标旧 pid | §4 现算 |
| 17 | 同一 transcript 两个进程、回执逐字相同 | §4 两活 ⇒ 停 |
| 18 | 用户提到 ultracode 就把小工具送进编排 | §2.2 |
| 19 | 把 529 错误回合当成「在动」 | §4 假死三型 |
| 20 | 往七棵树的 `.claude/settings.local.json` 写个性化 | §4 末条 |
| 21 | 员工死于深夜未写回执 | §3.3 边做边写顶层 |
| 22 | 总控看错自己的现查输出;别处线的坑当通则 | §5.2 |
| 23 | 逐相参数写成全域参数 | 设计稿逐相写明谁变谁不变(领域坑) |
| 24 | 上游公式转述当口径,量纲没自己推 | 公式类转述先自己推量纲(领域坑) |
| 25 | 用户问「存在与否」答「为什么」 | §6 先答问的那个问题 |
| 26 | 信标长成流水(controller.md 23.5 KB) | §3.1 三容器 + beacon-size |
| 27 | 关掉了被用户按暂停的线 | §1 五环 / 待命 ≠ 完成 |
| 28 | 仓改名后 4 处指针失效未被发现 | check-pointers 进 on_boot |
| 29 | 派工 344 s / 10 次工具调用(重读协议 + 6 KB 预算裁三轮 + 事实重复进单);投递本身 ≤1 s | §2.0 事务化 + `bin/dispatch` + 预算移 on_boot/收工 + §5.1 事实 ≤3 条 |
| 30 | 类 B 冷启动:`claude --bg` 先打印一行服务启动提示,工具截首行触发 SIGPIPE 误判失败;总控探路 `claude --bg --help` 又误开一线 | `dispatch` 不截管道、按退出码判、等 45 s;复现判据加冷 daemon 用例;⛔ 别用 `--bg --help` 探路 |
| 31 | 两总控同晚被 Claude Code 续接到后台,旧壳仍持 socket ⇒ 花名册 AMBIGUOUS,两个总控都把「去关终端」推给用户 | §4 空壳不算活 + `sessions-here --reap` 三条件自清 + 员工 `from=` 兜底 |
| 32 | v3.3 `--reap` 把「有 continued-in」当空壳,杀了用户仍在用的 worker2 线,后继是其子进程一起没了 | §4 空壳 = 对话已证实搬走(后继有 marker 后对话、旧无);杀前加 非子树 / daemon 托管;杀后核后继;`REAP_AUTO` |
| 33 | 总控被 `ctrl+b`(=/bg)送后台;助手把「后继无 transcript」当「没人用」建议 kill,杀了用户正在用的总控 | §1 重启 = 旧 /exit 再开、活会话 `attach` 不 `resume`;keybindings 解绑 ctrl+b;**会话进程一律不给 kill 命令** |
| 34 | 从 Claude 会话里拉的 konsole 继承 `CLAUDE_CODE_CHILD_SESSION`,新总控不写 transcript、不进注册表,relogin 后「总控起不来」;daemon 备用壳 `spare:true` 被花名册当 controller ⇒ 两实例 AMBIGUOUS | §1 环境标记纪律 + `.bashrc` 兜底;`sessions-here` 排除 `spare:true` |
| 35 | 帮手会话用网页 id `--teleport`「接回」总控:7 份空副本、网页一串同名、正主三次被 stop/exit;根因 = 重连记录从没跟上服务端换页(09-16 01D7Gb→01CfHRUm) | skill `recovering-claude-sessions` + `session-doctor`(改记录只追加 `bridge-session` 行);§1 加一行;**网页页只是镜像,正主永远是本地 transcript** |
| 36 | 对 daemon 托管的 bg 员工线发 SIGTERM,daemon 把它当事故 `--resume` 拉回,同目录双活 | §1 关 bg 线一律 `claude stop` |
| 37 | 休眠一夜醒来,员工与 bg 总控全被 daemon 回收(闲置 ≥8 h),网页首条消息无人接;帮手 `--bg --resume` 拉回又开出新 id 空副本;对 bg 会话 `/exit` 不退 | §1 总控 tmux 常驻、员工 bg + `dispatch` 按需 `attach` 唤醒;postmortems #37 |

| 38 | 带「⚠️ 快照,请现查」警告的盘面照样被当成事实报出去 | §0 存命令不存值 |
| 39 | 「握手时干净」≠「派工时干净」:查过之后 24 分钟 transcript 15 → 516 KB | §2.1 每次派工那一刻都查 |
| 40 | 用户读不动的实现哪怕全绿也被整份弃用 | §6 理解负担是验收条件 |
| 41 | 员工线被 daemon 回收,总控 `--bg` 开新线没告诉用户;用户在网页找旧页以为「断了没恢复」;/clear 后读数看错 transcript | §2.1 回收线没唤醒要转告;dispatch `--bg` 也查回收线、按 agentName 跟 /clear 链 |
| 42 | 总控凭命令行外观把看板采集单元 csb-refresh 判成「遗留循环」并杀掉,归属线索都已打印却被忽略,board.json 冻结 25 min | §1.2 kill 前列三项归属 + cs-guard kill-guard |

## §9 附录索引
- `appendix-git.md`:git / worktree / MR 区专属(常驻⟂短命分支、收尾 ff-only、rebase 时机、写集与 golden、开工先建分支、先拿号再建文件、控制器不在员工树上提交)。
- `appendix-hpc.md`:集群区专属(开发机不跑正演算、jobid 归属与只读、作业无事后追溯、squeue 的三种谎言)。
- `postmortems.md`:§8 每条的叙事与出处。
- `templates.md`:各文件骨架与实例登记;`bin/`:`boot-report`(`/boot`、`/save` 的门禁 + 开机读数 + 信标内联,从 skill 路径调用)· `dispatch`(派工事务)· `sessions-here` · `beacon-size` · `check-pointers` · `beacon_write.py`(JSON 信标换单写回)· `issue-titles`(GitLab 仓专用,见 `appendix-git.md`)· `reanchor` / `guard-claim`(hook,从 skill 路径调用,§1.4 / §2.2)· `line-metrics`(派工数字,按需,§2.0)· `verify-delivery`(跑工单 `验:` 行,§6)。以上 hook 与 `boot-report` `line-metrics` `verify-delivery` 不拷进实例。

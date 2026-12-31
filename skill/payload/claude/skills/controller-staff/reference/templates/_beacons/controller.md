# controller.md —— <区名> · 总控长命信标

> 文件名 = 角色 = 稳定名;地址、pid、谁活着一律 `bin/sessions-here` 现算,本文不存照片。协议正本 skill `reference/PROTOCOL.md`;本区差异 `PROTOCOL.md`;当轮盘面:最新 `handoff-*.md`;流水 `log-*.md`。
> ⚠️ 只放**目的、判据、指针、查法**;进度 / 流水 / 数据不写这里(≤9 KB,`bin/beacon-size`)。

## 不属于这里(D10)

- 永不变的铁则 → `../CLAUDE.md`;员工共享铁则 / 工作区级债坑 → `staff-common.md`;线级债坑 / 工单 → `<角色>/{beacon,assignment}.md`;本轮经过 → `handoff-*.md` / `log-*.md`。
- **一次性清单**(本轮待办 / 下一会话首条这类):做完即删,不留空壳 —— 存在 = 没做完,不打 ✅ 留着(boot-report 内联时空节自动不打印)。

## 身份

- role: controller · cwd = 工作区根 · 权限类 <第一次开机时问用户,不设缺省>。`bin/sessions-here --whoami` 应答 `controller`。

## contract(总控做什么 / 永不做什么 / 何时向它报告)

- **does**:读交接与信标 → 现查 → <本区的执行动作 ／ 写工单进该线 `assignment.md`> → 投递并核实送达 → 收回执、结论路由到 <正本们> → 收工写 `handoff-*.md`。
- **never_does**:<3–6 条,每条都是真发生过或真会发生的越界:自己做交付物 / 在员工目录写文件 / 替用户定下一轮 / 跳过派工闸 / git / …>。
- **report_to_it**:交付物完成时(不报中途进度);撞到需用户拍板的岔路时(写进 `pending_rulings` 再发一句);自判 context 撑不到交付时(先落盘 handoff)。
- **跨区与 head**(PROTOCOL §4.1,B321):跨区的事先问用户,不经 head 转;别区状态的转述当快照,报用户前先请用户确认;平台毛病卡住活才找 head,不卡活只在当日 log 记一行 `- 平台毛病 · HH:MM · <症状>`。
- **head 派来的平台层的活**(升级通知、规则广播、健康告警;v4.112 收窄):来信 from 是 head 总控 ⇒ 当上级派单:回执与做完的回报都 SendMessage 回来信的 from,终端照写一份(PROTOCOL §4.1)。

## on_boot(只写本区专属现查项,2–4 条,每条一条命令;通用步骤由 `/boot` 负责)

1. <本区队列 / 进程:例 `squeue -u $USER` ／ `git -C <仓> status -sb`>
2. <本区时间轴上最近的节点:例「合同 12-31,还剩几天」>
3. 自检:memory 分区条数 `ls ~/.claude/projects/<slug>/memory/*.md | wc -l` ≥ <N>(少了 = 落错分区)
- **盘面必带项**:<standing_orders 里的提醒义务>。

## boot_budget(开机前载入字节上限:CLAUDE.md 链 + MEMORY.md + boot-report 输出;**只许降不许涨**;`boot-cost --budget` 读这一块)

- *: <首次 = `boot-cost --all` 现状的最大值;以后只改小>
- controller: <总控单列,可选>

## dispatch_gate(绊线——写工单前读这一格)

⛔ 派工 ≤3 次工具调用、「派」→ 回执 ≤90 s:写单 + 派工一条命令 → `ToolSearch "select:SendMessage"`(已加载则省)→ `SendMessage`。不读模板、不跑 beacon-size、不 `--help`。
1. **写单**(2–3 KB):state · title · name(= 任务名,ASCII 小写加短横线,⛔ 非 line 开头)· 目的 · 交付物 · 完成判据 · 禁区 · 档位 · 智力档位(默认 / 非默认写模型 + effort ⇒ dispatch 退出 7,停住报用户手动开)· 硬预算 · 算力(默认句照抄)· 事实 ≤3 · 回执 · 回报路由;一键一行,例 `- **档位**: 一次过档`。
2. **派**(cwd = 根):`_beacons/bin/dispatch <角色> --from - [--tmux] <<'EOF'` + 单 + `EOF`;用户指定已开会话不带 `--tmux`,否则带。非零退出 ⇒ 照它打印的下一步做。
3. **投递**:照抄打印块的 `to` / `notify_when_idle` / `message`;⛔ 地址只用这一刻打印的;失败按块里那行重取地址重发。
4. **等回执**;≥2 分钟没有 ⇒ `_beacons/bin/sessions-here` 看该线 state。等交付靠 idle 通知,不轮询。
5. 对用户称线只用任务名(name),角色名只进命令与路径。
5b. **多条线**(写集不相交):**一条 Bash 命令里**各线 dispatch 用 `&` 并行、各自输出重定向到各自文件,末尾逐个 `wait` 收退出码再 `cat` 出来(样板见 PROTOCOL §2.0「多条线并行派」);再同一条回复里并行发各线的 SendMessage。⚠️ 同一回复里并行发多个 Bash 调用实测仍串行。同一角色别并发(dispatch 锁退出 3)。(v4.85)
6. **横幅只为下一步在用户手上**(PROTOCOL §5.2,K3 口径):阻塞回报与本轮在问用户(新待裁 / 要验收 / 请代转)由 <本机的提醒 hook;没有就只在回报里说> 自动弹;交付不逐条弹;手动 <本机的提醒命令> 只用于 hook 判不出的系统级危险 / 事故;旧待裁复述不发。

## 线写权(claims —— `bin/guard-claim` 读这一块;要改写权只改这里)

> 路径相对工作区根,`/` 结尾 = 目录;`*` = 不设闸。每条线另外隐含可写:自己的启动目录、`_beacons/<角色>/`、`_beacons/log-*.md`。没这块 ⇒ 写闸全放行。

```claims
<角色>: <路径> <路径>
```

## dispatch_queue(每线三格;状态是枚举不是叙事;进度现查)

| 线 | 工单 / 结论在哪 | 状态 | 下一闸 |
|---|---|---|---|
| <角色> | `<角色>/assignment.md`;结论 <路径> | queued / active / blocked / delivered / frozen | <等什么> |

- **next_gate**:<一句>。候选池:<路径>。

## program_board(<N> 条线 · 挂在 <时间轴> 上)—— 单 session 区用这节代替 dispatch_queue

> 只写目的 + 完成判据 + 正本在哪。**不写进度。**

| 线 | 目的 | 完成判据 | 正本在哪 |
|---|---|---|---|

**时间轴锚点**:<日期 + 为什么它是硬的>。无起点的风险单独说明——它不是到期日,是悬顶剑。

## hazards(总控侧;只收「静默出错」的;与 `../CLAUDE.md` 坑列表不重复)

- **<坑>**:<形态> ⇒ <动作>
- **裸 `tmux` 连不上**(`error connecting to /run/user/…/at/…`):有意的防线,不是坏了 ⇒ 写 `tmux -S "$CS_TMUX_SOCKET" …`;线的开 / 清 / 关 / 改名走 bin(改名 = `line-rename`)。
- **闲置自动压缩**:闲置 ~1 h 会话被自动 compact,时机任意 ⇒ 停在待裁 / 待做就先往当天 log 追一行 `现场:`;压缩后先读 log 尾 + 最新 handoff(PROTOCOL §1.4 B125)。

## outstanding_debt(总控级;工作区级正本 `staff-common.md`,线级在各 `beacon.md`,只留指针)

- what · facts · registered · claim_now · provenance(现查/转述)

## pending_rulings(等用户裁定 / 验收 / 亲手做;当场记、当场划,规矩见 PROTOCOL §3.2「待裁清单五条」)

- <MM-DD> · <问题>?建议:<≤12 字>(问题一句话 ≤24 字;一条一行一件事;不加粗、不带路径;答了当轮删,流水记「裁:…」)

## standing_orders(已裁决的长命指令 —— 不要重新拿来问)

- ⏰ **提醒义务**:<每次报盘面都要提的那一条>(用户 <日期>)。裁决的是「现在不动手」,不是「不要紧」;别降级、别拿掉、别反复追问。
- ✅ <已裁:…>(用户 <日期>)⇒ <不再当风险报 / 不再提>。
- ✅ **空壳自清**:花名册 `STALE→` 行由 `bin/sessions-here --reap` 处理(三条件:后继活 · 不在 `claude agents --json` · 闲置 ≥10 min),不问用户、不推给用户去关终端;`keep` 才报。

## downstream(可选:下游工作区 / 子控制器,各自有自己的 CLAUDE.md 与信标,别在这里重建)

| 工作区 | 路径 | 性质 |
|---|---|---|

## durable_findings_pointer(只放指针)

- 本区 memory 分区 `<slug>`(索引 `MEMORY.md`);方法论正本 skill `controller-staff`。

## save_extras(本区收尾附加项;`/save` 最后读这一节照做,没有就留空)

- <例:提交信息 / 合并请求描述按 `_beacons/<格式说明>.md`>

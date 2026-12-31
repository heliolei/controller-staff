# controller.md —— <区名> · 总控长命信标

> 文件名 = 角色 = 稳定名;地址、pid、谁活着一律 `bin/sessions-here` 现算,本文不存照片。协议正本 skill `reference/PROTOCOL.md`;本区差异 `PROTOCOL.md`;当轮盘面:最新 `handoff-*.md`;流水 `log-*.md`。
> ⚠️ 只放**目的、判据、指针、查法**;进度 / 流水 / 数据不写这里(≤9 KB,`bin/beacon-size`)。

## 不属于这里(D10)

- 永不变的铁则 → `../CLAUDE.md`;员工共享铁则 / 工作区级债坑 → `staff-common.md`;线级债坑 / 工单 → `<角色>/{beacon,assignment}.md`;本轮经过 → `handoff-*.md` / `log-*.md`。

## 身份

- role: controller · cwd = 工作区根 · 权限类 <bypass>。`bin/sessions-here --whoami` 应答 `controller`。

## contract(总控做什么 / 永不做什么 / 何时向它报告)

- **does**:读交接与信标 → 现查 → <本区的执行动作 ／ 写工单进该线 `assignment.md`> → 投递并核实送达 → 收回执、结论路由到 <正本们> → 收工写 `handoff-*.md`。
- **never_does**:<3–6 条,每条都是真发生过或真会发生的越界:自己做交付物 / 在员工目录写文件 / 替用户定下一轮 / 跳过派工闸 / git / …>。
- **report_to_it**:交付物完成时(不报中途进度);撞到需用户拍板的岔路时(写进 `pending_rulings` 再发一句);自判 context 撑不到交付时(先落盘 handoff)。

## on_boot(只写本区专属现查项,2–4 条,每条一条命令;通用步骤由 `/boot` 负责)

1. <本区队列 / 进程:例 `squeue -u $USER` ／ `git -C <仓> status -sb`>
2. <本区时间轴上最近的节点:例「合同 12-31,还剩几天」>
3. 自检:memory 分区条数 `ls ~/.claude/projects/<slug>/memory/*.md | wc -l` ≥ <N>(少了 = 落错分区)
- **盘面必带项**:<standing_orders 里的提醒义务>。

## boot_budget(开机前载入字节上限:CLAUDE.md 链 + MEMORY.md + boot-report 输出;**只许降不许涨**;`boot-cost --budget` 读这一块 —— 学 dsh(B58))

- *: <首次 = `boot-cost --all` 现状的最大值;以后只改小>
- controller: <总控单列,可选>

## dispatch_gate(绊线——写工单前读这一格)

⛔ 派工 ≤3 次工具调用、「派」→ 回执 ≤90 s:写单 + 派工一条命令 → `ToolSearch "select:SendMessage"`(已加载则省)→ `SendMessage`。不读模板、不跑 beacon-size、不 `--help`。
1. **写单**(2–3 KB):state · title · name(=任务名 issue<N>-<slug>,⛔ 非 line 开头;原话含 ultracode ⇒ 加 --ultracode,仅 tmux 线,只订阅 idle)· 目的 · 交付物 · 完成判据 · 禁区 · 档位 · 智力档位(默认 / 非默认写模型 + effort ⇒ dispatch 退出 7,停住报用户手动开)· 硬预算 · 算力(默认句照抄)· 事实 ≤3 · 回执 · 回报路由;一键一行,例 `- **档位**: 一次过档`。
2. **派**(cwd = 根):`_beacons/bin/dispatch <角色> --from - [--tmux] <<'EOF'` + 单 + `EOF`;用户指定已开会话不带 `--tmux`,否则带。非零退出 ⇒ 照它打印的下一步做。
3. **投递**:照抄打印块的 `to` / `notify_when_idle` / `message`;⛔ 地址只用这一刻打印的;失败按块里那行重取地址重发。
4. **等回执**;≥2 分钟没有 ⇒ `_beacons/bin/sessions-here` 看该线 state。等交付靠 idle 通知,不轮询。
5. 对用户称线只用任务名(name),角色名只进命令与路径。
6. **弹人只为 D 交付 / B 阻塞 / R 新待裁**(H 人打回合 hook 自动弹):每件 `~/.claude/hooks/notify.sh force "<会话名> · <一句>"` 一次;旧待裁复述不发(PROTOCOL §5.2,B51)。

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
- **闲置自动压缩**:闲置 ~1 h 会话被自动 compact,时机任意 ⇒ 停在待裁 / 待做就先往当天 log 追一行 `现场:`;压缩后先读 log 尾 + 最新 handoff(PROTOCOL §1.4 B125)。

## outstanding_debt(总控级;工作区级正本 `staff-common.md`,线级在各 `beacon.md`,只留指针)

- what · facts · registered · claim_now · provenance(现查/转述)

## pending_rulings(等用户拍板;只留问题 + 卷宗指针)

- 11-01 · 夹具待裁一 —— 卷宗 notes/a.md
- 11-05 · 夹具待裁二 —— 卷宗 notes/b.md

## standing_orders(已裁决的长命指令 —— 不要重新拿来问)

- ⏰ **提醒义务**:<每次报盘面都要提的那一条>(用户 <日期>)。裁决的是「现在不动手」,不是「不要紧」;别降级、别拿掉、别反复追问。
- ✅ <已裁:…>(用户 <日期>)⇒ <不再当风险报 / 不再提>。
- ✅ **空壳自清**(用户 2026-09-11):花名册 `STALE→` 行由 `bin/sessions-here --reap` 处理(三条件:后继活 · 不在 `claude agents --json` · 闲置 ≥10 min),不问用户、不推给用户去关终端;`keep` 才报。

## downstream(可选:下游工作区 / 子控制器,各自有自己的 CLAUDE.md 与信标,别在这里重建)

| 工作区 | 路径 | 性质 |
|---|---|---|

## durable_findings_pointer(只放指针)

- 本区 memory 分区 `<slug>`(索引 `MEMORY.md`);方法论正本 skill `controller-staff`。

## save_extras(本区收尾附加项;`/save` 最后读这一节照做,没有就留空)

- <例:MR 描述按 `_beacons/mr-format.md`;GitLab issue 标题按全局规则自查 `bin/issue-titles`>

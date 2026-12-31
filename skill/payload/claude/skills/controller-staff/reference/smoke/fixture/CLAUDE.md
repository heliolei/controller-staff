# <区名> —— <一句话:这里是什么>

本目录是 <范围>。这里**不做 <明确排除的事>** —— <排除的事发生在哪>。

## 开机与收尾(两条命令;忘了命令也可以直接说)

- **开机**:打 `/boot`,或说「on boot 拉起」「重启拉起」—— 说了没打命令 ⇒ 读 `~/.claude/skills/boot/SKILL.md` 照做(boot / save 两个 skill 对模型隐藏,只认命令和这一行)。重启拉起 = 开一个新会话开机,**不是**找回旧会话;只有用户说旧会话找不回 / 网页 asleep 才走 `recovering-claude-sessions`。它先判断这里是不是总控员工工作区,再一条命令拿齐读数、内联信标、报盘面 ≤15 行、**等派**。
  <多 session 区加:角色由启动目录决定 —— 根 = 总控;`<角色目录>` = 员工。员工线由 `dispatch --bg` 开出,没人替它打命令:收到派工消息 ⇒ 回执后读 boot 的 SKILL.md 照做,收尾同理读 save 的。>
- **收尾**:打 `/save`,或说「开始收尾」「做 clear 前准备」—— 说了没打命令 ⇒ 读 `~/.claude/skills/save/SKILL.md` 照做。它把值得留的写回信标和 handoff,总控最后会打印重启步骤。**写完停下,用户说了才关。** 用户看线在看板(Controller-Staff Board)侧栏点开,不叫用户 tmux attach。
- 本区开机时额外要现查的 2–4 条,写在 `_beacons/controller.md` 的 `on_boot` 节;本区收尾的附加项写在 `save_extras` 节。
- ⚠️ **信标是快照,现状一律现查**。

## ⛔ 铁则

- **一次过档是默认**。<文档/归档/排期/写作>类交付:能用即交,不做变异检验、不做对抗审查、不做多轮大纲审批。 → #11 #13 [文字]
  重炮只留给「<本区真正需要判读的东西>」,且需用户明令。
- **只用中文**。给用户拍板的段落尤其。收尾那一句最容易漂,写完扫一眼末尾。 → 〔用户裁,正本 `~/.claude/CLAUDE.md` §语言;10-15 产出写成英文被纠正〕 [文字]
- **先给结论**:一句「结论 + 等谁 · 双字动作 · 对象」开头(等你裁定 · 9 条 / 等总控转发 · work2 / 等外部回信 · X / 不等人 · 已收口),再给证据。回报 ≤15 行,细节落盘写路径。 → #25 [文字]
- ⛔ **<正本规则>**:`X` 是唯一事实源,别处要它就引用,不抄第二份。两份会漂,漂的那份会被相信。 → B18 [文字]
- ⛔ **<git 红线:永不 git ／ 推远端必须私有>**。 → 实例填 [文字]
- ⛔ **<本区最危险的那一条>**(隐私 / 不改下游 / 不在此跑仿真 / 不隔空下诊断)。 → 实例填 [文字]
- **信标里存命令不存值**。手写进度必然腐坏;带警告的快照照样被当事实 —— 信标只写目的、判据、指针、查法;进度现查。 → #38 [文字]
- **主要矛盾优先**。判据:「主要矛盾变了它会不会作废?」会 ⇒ 记录,不做。 → 〔用户裁 08-08,appsim 分区 memory `feedback_main-contradiction-first`〕 [文字]

## 不属于这里(一句 + 链接;D10)

- 派工 / 信标 / 回报的规矩 → skill `reference/PROTOCOL.md`(本区差异 `_beacons/PROTOCOL.md`);当轮盘面与进度 → `_beacons/controller.md` + 最新 `handoff-*.md`,**本文不写进度**;领域知识 → `KNOWLEDGE.md` / 卷宗。

## 本区特有的三到五个坑

- **Bash 里 `tmux ls` 说没有 server**:是设计(head B46 hook 把会话 Bash 的 `TMUX_TMPDIR` 改到空目录),不是 tmux 坏了 ⇒ 看真实 server 用 `tmux -S "$CS_TMUX_SOCKET" ls`;关线 / 清线 / 找线一律走 `_beacons/bin` 的 `line-close` / `line-clear` / `sessions-here`(PROTOCOL §1.3,B114)
- **<坑>**:<它怎么静默地咬人> ⇒ <动手前做什么>
(每条都要过「不做会不会有报错」这一关;不会 ⇒ 才配写在这里)

## 开工自检(动文件之前)

- 要动 X ⇒ 先 <一条命令/一个检查>,因为 <不查会怎样>
<HPC 区:有在飞作业 ⇒ 该目录两侧只读,见 skill `reference/appendix-hpc.md`;git 区:先 `git branch --show-current`,见 `appendix-git.md`>

## session 生命周期

- **一 session 一交付物**。换交付物用 `/clear`(默认动作);`/compact` 只用于同一交付物的下半截。
- 「担心 context 爆炸」这个念头本身就是到边界的信号,**别按百分比管理**。
- **`/clear` 之前先写回信标**:spec 之外的活知识 + 未兑现的债,写进 <`controller.md` ／ 自己 `beacon.md`> 的长命节。
  ⚠️ 长命的东西**不要**放进短命容器(handoff / assignment),否则下次覆写时静默消失。动手前问:*这个 session 现在死掉会丢什么?*

## 收工

由 `/save` 负责(写 handoff、写回长命节、memory 只记仓库记不下的)。本区特有的收尾附加项写进 `controller.md` 的 `save_extras`,不写在这里。

**memory 三层判据**:每回合自动加载的只有本文和 memory 索引 ⇒ memory 只放 feedback(用户怎么要求做事)与指针,索引 ≤50 行 / ≤8 KB;开机读一次的是信标与最新 handoff;领域知识与项目事实住工作区(`KNOWLEDGE.md` + `knowledge/`、卷宗、仓内文档),用到才读。写 memory 前问:*这条离开这个目录还成立吗?* 不成立 ⇒ 是信标或 knowledge。

## 本区不派工 ／ 多 session 协调纪律(二选一)

<单 session:>本区目前 1 个 session,不建 `PROTOCOL.md`、不建员工信标 —— 那是为多 session 造的,这里没有读者。
真要开的时候不用重新设计:协议正本在 skill `~/.claude/skills/controller-staff/reference/PROTOCOL.md`。

<多 session:>协议正本 = skill `reference/PROTOCOL.md`,本区差异表在 `_beacons/PROTOCOL.md`。一行版:
1. 角色 = 启动目录;地址 `sessions-here` 现算;同目录两活 ⇒ 停、报用户。
2. 派工两条路:用户指定已开会话 ⇒ 过闸(已 /clear);未指定 ⇒ 总控 `--bg` 开新会话。
3. 一 session 一交付物;边界 `/clear` 不 `/compact`;五环收尾,**用户说了才关**。
4. `assignment.md` 短命整文件替换;`beacon.md` 长命;流水进 `log-*.md`;`beacon-size` 守预算。
5. 只动自己认领的目录;共享正本只由总控收工汇入;结论先落本目录。
6. 工单必带档位 / 智力档位 / 硬预算;回报 ≤15 行先结论,第一段写症状。

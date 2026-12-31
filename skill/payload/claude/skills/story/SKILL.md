---
name: story
description: "Storyline for a controller-staff workspace line — what this line/session/project did and when, how it got here, which issues it links. Use when the user comes back after days and says 故事线 / 帮我接上 / 回忆下(最近几天)/ 按时间回忆 / 时间线 / 这个 session 做了什么 / 这个会话是干什么的 / 我忘了这条线在做什么 / B47 怎么回事 / #230 的来龙去脉, or types /story [line|topic-名|题号] [--days N] [--v1]. Read-only: mines transcripts on demand with `story-mine` plus the day logs, reads old chapters in `_beacons/story/` as history, pulls one issue's thread with `story-thread`, answers in one screen as a time table or 「一题五句」. Writes no files. Not for writing a storyline INTO a GitLab issue body (that is ordinary work; story-mine can still supply the material), and not for booting (/boot) or wrapping up (/save)."
---

# /story — 用户开口时现整理:按时间回忆,或一屏讲清一张单的来龙去脉(v3.0,2026-12-10)

一句话:**定位 → 现挖素材(story-mine + 当日流水)→ 旧章当历史翻 → 现查 1–2 次 → 按问法给「时间表」或「一题五句」。** 预算 ≤7 次工具调用,回复 ≤25 行(时间表可到 40 行),中文。

⛔ **只读**:不建、不追加、不改任何文件 —— 包括 `_beacons/story/` 下的一切(2026-12-10 用户裁:收尾不再写章,`/story` 改为按需现整理)。不派工、不改信标。

## 1. 定位(1 次调用)

```bash
~/.claude/skills/controller-staff/reference/bin/boot-report --gate boot
```
拿 `role=` `root=` `beacons=`。退出非 0 ⇒ 不是工作区:直接用 `story-mine <当前目录> --dir "$PWD" --days 7` 的素材口头回答。

参数:
- `/story` —— 缺省:最近 7 天;总控讲全区,员工讲本线。问法决定形式(见 §4)。
- `/story <线>` —— 换线:`--dir <该线启动目录>`(旧章文件 `<beacons>/story/<线>.md`)。
- `/story topic-<名>` —— 旧主题文件 `<beacons>/story/topic-<名>.md`(只读)。
- `/story <题号>`(`B47` · `#230` · `230` · `看板#134`)—— 只讲这一题。
- `--days N` 改窗口;用户说的时间段(「上周三到周五」「12-09 那天」)换成 `--since 'YYYY-MM-DD[ HH:MM]'`,窗口尾在回答里自己截。`--v1` 退回旧的按线按时间一屏(格式见文末)。

## 2. 现挖素材(1–2 次调用)

```bash
~/.claude/skills/controller-staff/reference/bin/story-mine <root> --dir <该线启动目录> --days 7 --max-msg 1500 --no-files
ls <beacons>/log-*.md   # 再读窗口内的当日流水(cat / grep 时刻),补 story-mine 没抽到的派工、交付、提交
```
- `story-mine` 抽好了用户原话、当轮回答首句、线间消息;流水 `log-*.md` 给时刻和产出文件。两样合起来就是全部素材 —— **别逐条读 transcript**。
- 素材 >150 KB ⇒ 缩窗口或分天挖,不整段贴。

## 3. 旧章当历史(按需,0–1 次调用)

`<beacons>/story/<role>.md` 与 `story/archive/` 是 2026-12-10 之前收尾写下的章节,**原样保留、只读**。问到这个日期之前的事 ⇒ 先翻它们,再用 `story-mine --since '<旧章最后结束时刻>'` 补其后的时间段。按题捞旧章:

```bash
~/.claude/skills/story/bin/story-thread <story文件>              # 活跃题 ≤3:最近两章 + 信标 pending_rulings
~/.claude/skills/story/bin/story-thread <story文件> B47 '#230'   # 只这几题:每章命中的 ★ / ✅ 行、否掉的路、卡在哪、关联 + backlog 该条
```
别整读故事线文件;捞出来不够(一题只有一两行)才回去读那几章。12-10 之后的事旧章里没有,全靠 §2 现挖。

## 4. 现查(1–2 次调用,写「现在」用)

「现在」必须是**现在的事实**,不是文件里的快照。允许的查法(挑 1–2 条,不超):
- 本区读数:`~/.claude/skills/controller-staff/reference/bin/boot-report`(信标 / 健康 / 版本一屏);
- 线在不在、忙不忙:`<beacons>/bin/sessions-here`;
- 这题的裁定正本:`grep -n '^- \*\*B47\*\*' <root>/plans/backlog.md`(head 区);GitLab 单只在用户点名时读(`mcp__gitlab-com__get_issue`);
- 作业 / 服务 / 文件:handoff 里「怎么看进度」给的那条命令(`squeue`、`systemctl --user is-active`、`ls -lt <目录> | head`、`git -C <仓> log -1`)。
查不了(集群连不上、没有命令)⇒ 写「快照 <文件里的时刻>」,别装成现查。

## 5. 给一屏:按问法选形式

### A. 按时间表(用户说「按时间回忆 / 这个 session 做了什么 / 时间线 / 回忆下这几天」,或 `/story` 不带题号)

一张表,不写叙事:

```
<窗口:YYYY-MM-DD HH:MM → HH:MM · 哪条线 / 全区>

| 时刻 | 线 | 做了什么 | 产出的文件或结果 |
|---|---|---|---|
| 12-09 09:14 | 总控 | ★ 用户裁:B264 先做睡眠再做唤醒(理由是…) | plans/…md |
| 12-09 10:02 | fix1 | v4.89 发版 | CHANGELOG v4.89 · release-smoke 过 |

现在(现查 / 快照 <时刻>):<一两句>
球在谁:<编号,每条谁动>
> 素材:story-mine 窗口 · log-<date>.md(+ 翻了哪几章旧章)
```
- 一行一件事;★ = 用户的判断改了方向,带「理由是…」(≤20 字)。「看看进展」类的回合合一行。
- 「做了什么」写动作和结论,「产出」写路径 / 版本号 / 单号 / 数字;没有产出写 `—`。
- 一天 >25 行 ⇒ 同一件事的连续回合并行,保留 ★ 行。

### B. 一题五句(用户问「B47 怎么回事」「#230 的来龙去脉」这类按题的问法)

```
目的:<主线单号 + 它要回答的问题>

<题号 题名> 的来龙去脉,五句话版:
1. 起因(时刻 · 谁):什么症状 / 问题把它叫出来的;服务哪条主线(没有就不写)。
2. 对策(时刻 · 谁裁的):当时决定怎么做,分几步;裁定带「理由是…」。
3. 走到哪:做完的 ✅、停下的写谁停的 + 理由;只写改变方向的 ★ 转折,小事合一句。
4. 现在(现查 / 快照 <时刻>):服务活着没、作业到哪、文件最后改动、日志几条。
5. 今天要裁:一句问题 + 两三个选项各一句后果;球不在用户 ⇒ 「球在 <谁>,等 <什么>」。

<其余题各一行:题号 · 一句现状 · 球在谁>
> 素材来源(story-mine 窗口 / 旧章路径)
```
- 活跃题 >3 ⇒ 展开最新两题 + 用户上次问过的那题,其余一行;用户点名一题 ⇒ 放宽到 8 句,多出来的放第 3 句。

写法规矩(两种形式都适用):
- **五句按因果不按时间**:句与句用「⇒」接起因 → 对策 → 现状;时刻只当锚点。时间表则严格按时间。
- **术语当场括号一句**:缩写 / 代号 / 算例名 / 论文简称第一次出现就在括号里说它是什么(「R6(#229 的求解器修法,按过冲回缩步长)」);不出屏末术语表。查不到出处的词只在末行写「未查实:X」。
- **裁定带理由**:「你 10-25 裁推到 11-01,理由是 10-23 刚改过规则」。
- **否掉的路**只留用户否的;Claude 自己撤回的不占篇幅。

## 别做

- ⛔ 别写任何文件:不补章、不建 `story/` 文件、不改旧章 / 文首 / 地图 / topic 文件;也别把故事线写进 handoff / beacon / memory。
- 别逐条读 transcript —— `story-mine` 已经抽好。
- 别整读故事线文件 —— `story-thread` 已按题捞好;别把捞出来的行原样贴给用户,要改写。
- 别在回答里贴整章;路径给了,用户要再看。

## 附 1:`--v1` 旧一屏(≤30 行,按线按时间;10-12 → 11-05 的格式,留作退路)

1. 目的一句。2. 最近的 ★ 转折 ≤5 条(时刻 · 线 · 一句)。3. 关联:在跑的作业、开着的单、停放的单。4. 卡在哪 · 球在谁,编号。5. 末行文件路径。

## 附 2:章节格式(历史格式,2026-12-10 起收尾不再写)

原 `/save` 节 D(v4.9 2026-10-12 → v4.101)每次收尾自动追加一章到 `<beacons>/story/<role>.md`,读旧章时按这个格式理解:

```
## 第 N 章 · YYYY-MM-DD HH:MM → YYYY-MM-DD HH:MM · <一句标题>
| 时刻 | 线 | 题 | 发生了什么 |   ← key turns; ★ = the user's judgement changed direction; merge "看看进展/plot" turns into one row
                                 ← 题 (v2.0, 2026-11-05) = the issue / backlog id this row belongs to (B47 · #230 · 看板#134; several ⇒ `B128 · B129`; none ⇒ `—`). A ★ row that records a user ruling carries the reason (「理由是…」, ≤20 字). Old chapters without this column: `story-thread` falls back to ids found in the row text.
**否掉的路**:…                  ← rejected options + who rejected them
**关联**:线 · 在跑作业 · 文件 · #单(only ones new in this chapter)
**卡在哪 · 下一步**:numbered, each with whose move it is
```
- 挖素材用的是 `story-mine <root> --dir "$PWD" --since '<上章结束时刻>' --max-msg 1500 --no-files`;0 句用户话不写章(流水记「无新章」)。
- 文件头:`# 故事线 · <role> · <workspace>` + `> 目的:…` + `> 关联单:#…`(+ mermaid 地图,只由旧 /story 更新);章 ≤60 行 / ≤6 KB;标题里的结束时刻 `/boot` 仍在机读(开机「== 故事线」那一行)。
- 主题文件 `<beacons>/story/topic-*.md` 每章追一行指针;单文件 >48 KB 时旧章搬 `story/archive/<role>-<YYYY-MM>.md`。

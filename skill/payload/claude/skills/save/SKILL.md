---
name: save
disable-model-invocation: true
description: Wrap up a session inside an existing controller-staff workspace (recognized by the gate) — 收尾 / 开始收尾 / 做 clear 前准备 / 准备重启控制器 — write everything worth keeping to disk before /clear, closing, or restarting the controller; the controller ends by printing the restart steps. Hidden from the model; reached by /save or by the workspace CLAUDE.md.
---

# /save — wrap up: put everything worth keeping on disk before clear, close, or restart

In one line: **what would be lost if this session died right now? Write that into files.** Then stop and let the user decide whether to close.

## 0. Gate (always the first step, and only this command)

```bash
~/.claude/skills/controller-staff/reference/bin/boot-report --gate save
```

The controller may chain its readings after the gate in the same call (see «Two commands» below); the gate still comes first and its exit code still decides.

- Exit 0: keep `role=`, `root=`, `beacons=`, `tmux=`, `in_tmux=` (v4.40; may be absent on older pinned releases) and follow the branch for your role below. `tmux=` is the controller's tmux session name (= the registered name: `<project>-<root dir name>` under `~/workspace/<project>/`, else the root dir name; PROTOCOL §1, v4.27); step B.7 copies it. `name=` (v4.46 B128; absent on releases older than v4.46 ⇒ use `tmux=`) is the controller's Claude session name: the root dir name (shell name), or the registered name when two registered workspaces share that dir name; step B.7 passes it to `--name`.
- Exit 10 / 11 / 12 / 13:
  - **The user typed `/save`** ⇒ relay the printed line verbatim, **then stop**.
  - **You are reading this file because the workspace `CLAUDE.md` or `staff-common.md` sent you here after the user said to wrap up** (this skill is hidden from the model: `disable-model-invocation: true`, so only `/save` or those lines lead here; a `--bg` staff line has nobody to type the command) ⇒ output nothing, drop this file, and handle the request as an ordinary wrap-up. The word "收尾" is common outside workspaces too, where it just means finishing up.

## Two commands (controller)

Do the controller wrap-up in **two Bash calls**, not a dozen small ones:
- **First call: every reading at once** — the gate, then (chained after it with `&&`, so a refused gate stops everything) the read-only items of `save_extras`, `beacon-size`, `app-drift` if the workspace has one, and `boot-cost` for this role (B.5). Put `echo '== <name>'` before each and join the readings with `;`, so one failing reading does not hide the others.
- Then think and compose: rulings review (C.1), the handoff, the beacon edits.
- **Last call: every write at once** — handoff, beacon edits, log line, git — as one script under `set -e` (or one `&&` chain), so the first failing step stops the rest and its exit code shows; read that output, and name any failed or skipped step in the final message.

Why: each extra tool round-trip costs a few seconds of model latency, and in the 12-09 measurement the wrap-ups with ≤8 calls all finished within 151 s while those with ≥15 calls took 207–374 s. This is how to do it, not a hard budget: a step that needs a look in between (a `SHRINK` diff, a failed write) takes its own call.

## Wrap-up is not a verification moment

Wrap-up is always **single-pass and mechanical**: no re-running tests, no long reports, no reviews. A deliverable the user has already reviewed is at its verification endpoint.

## A. Staff line (`role` ≠ controller) — rings ② and ③ of the five-ring wrap-up

The five rings (PROTOCOL §1, order never skipped): ① deliverable done → ② **report to the controller** → ③ wrap-up (mechanical) → ④ **the user says close** → ⑤ close. This skill does ② and ③; ④ and ⑤ are the user's.

1. **Report to the controller** (≤15 lines, verdict first; the first paragraph states the symptom: which scenario, what happened, what was done, what the user will see differently). **The first word is one of `完成 / 部分 / 阻塞 / 放弃`** (done / partial / blocked / abandoned), so the controller can quote it as is. Conclusions headed for a source of truth carry a tag: `[读数]` (measured here), `[文献]` (from a source), `[判读]` (my interpretation) — a `[判读]` the user must rule on also goes into `pending_rulings` (PROTOCOL §6). If the order has `验:` lines, run `~/.claude/skills/controller-staff/reference/bin/verify-delivery` first and put its summary line in the report. Address: `<beacons>/bin/sessions-here --addr controller`; on exit 3 use the `from=` address in the dispatch message.
2. **Write back the long-lived sections**: live knowledge gained, unpaid debts, new hazards, pending rulings — into the matching sections of `<beacons>/<role>/beacon.md`. **Never into `assignment.md`**: it is replaced whole at the next dispatch.
   **Collapse check** (PROTOCOL §3.4): `cp` the beacon before writing, then `<beacons>/bin/beacon-size --against <backup> <beacon>`; `SHRINK` (exit 3) ⇒ diff and restore what was lost, or, if it really moved elsewhere, log one line saying where.
   **Then section C** (rulings review + compress below the line) on `beacon.md`.
   **JSON-beacon instances** (`<beacons>/<role>.json` instead of `beacon.md`, e.g. wt): never hand-edit the JSON text. Load → change only the intended keys → dump with the serializer settings that reproduce the original byte-for-byte (the `detect()` in `<beacons>/bin/beacon_write.py` shows how; that script itself only does the controller's `current_assignment` swap) → `diff` old/new to confirm nothing else moved.
3. **Update the work order state**: set `state` in `assignment.md` to `delivered <date>` or `paused <date>`, with the deliverable path — use the Edit tool on the state line, not sed or a redirect (the guard blocks Bash writes to assignment.md from v4.108).
4. **Three mechanical steps**: put outputs where the order says · clean up temp files and this line's processes · send the controller a one-line receipt ("written back: beacon.md sections · deliverable path").
5. **Workspace extras**: if the beacon has a `save_extras` section, do what it lists (e.g. the MR description format `mr-format.md`, GitLab issue title rules).
6. **Stop.** Tell the user it is written back and they may /clear or close. **Close only when the user says so.** A paused line is not a finished line: the user may come back to talk to it directly. Do not exit or `claude stop` on your own.

## B. Controller (`role` = controller) — prepare for /clear or a restart

1. **Route conclusions**: file this round's conclusions into their sources of truth (the beacon's pointers say where). Write pointers, not copies.
2. **Write the handoff**: create `<beacons>/handoff-<YYYY-MM-DD>.md` (template: `~/.claude/skills/controller-staff/reference/templates/_beacons/handoff-YYYY-MM-DD.md`; an instance that names its handoffs differently, e.g. `controller-handoff-*.md`, keeps its own name) with only this round's delta, a "calibration: where I was wrong and got corrected" section, and open items. **Fill its top section 「下一会话首条」 first**: three lines — 目标 (the next session's goal) / 先读 (≤5 paths) / 别做 (what not to do) — ≤600 characters in all; `/boot` puts them on the board verbatim. In its section 7 the line `本轮主要矛盾 → 下轮主要矛盾` is mandatory (B127, v4.45): name this round's main contradiction and the next one, or `未变:<reason>`. Move the previous one into `archive/`. Narrative goes to `log-<date>.md`, not here: its section 2 (「本轮做了什么」) is **one pointer line** — `→ log-<date>.md` — never a retelling, because the day log already holds that narrative. Sections 0, 1, 4, 5, 6 and 7 keep their full content, with no length cap.
3. **dispatch_queue**: change only state enums and pointers; no narrative. A JSON `controller.json` follows the same byte-for-byte round-trip rule as in A.2.
4. **Memory**: only lessons that cross sessions and that the repository itself cannot record; add one pointer line to `MEMORY.md`. **Three layers** (user ruling 2026-09-30): the memory index is paid every turn, so it holds only *feedback* (how the user wants things done) and pointers — target ≤50 lines / ≤8 KB; the beacon and newest handoff are read once at boot; domain knowledge and project facts live in the workspace (`KNOWLEDGE.md` + `knowledge/`, `reports/`, the repo's own docs) and are read on demand. Before writing a memory, ask: *would this still hold outside this directory?* If not, it is a beacon or knowledge entry, not a memory.
5. **Rulings review + size**: section C on `controller.md` (or `.json`). If `controller.md` was rewritten this round, also `beacon-size --against <backup> controller.md` (SHRINK ⇒ restore, or log where it moved). **Boot cost** (learned from dsh, B58): measure **this role only** — `~/.claude/skills/controller-staff/reference/bin/boot-cost` with no arguments (~5 s); compare its total with this role's line in the `boot_budget` section of `controller.md` (the `*` line if the role is not listed; no section ⇒ write 「未设」) and put `boot-cost <total> / <budget>` into the handoff's calibration section (§5) as one line; over ⇒ one line under open items — the `boot_budget` section only goes down, never raise it to make the overrun go away.
   The all-roles check (`boot-cost --budget`, ~20–30 s because it runs one `boot-report` per role) is not part of wrap-up: it belongs to a health check or to the user asking for it.
6. **Workspace extras**: the `save_extras` section.
7. **Always finish by printing the restart steps** (verbatim; `<tmux>` = the `tmux=` line from the gate, `<name>` = the `name=` line (missing ⇒ `<tmux>`), nothing else; tmux name and session name may differ since v4.46). Pick the branch by the gate's `in_tmux=` line (v4.40 B115: running `tmux attach` from inside a tmux pane fails with a nesting error):
   - `in_tmux=` is a session name (this controller already runs inside a tmux pane) ⇒ print, with `<in>` = that value:
     ```
     已写回。下一步(在看板里 ⇒ 点侧栏本线即可,下面是终端备用步骤):
     ① 在这里 /exit
     ② 你已在 tmux 窗格 <in> 里,/exit 后直接在同一窗格起 claude(不要 attach):claude --permission-mode bypassPermissions --name <name> --remote-control-session-name-prefix <name>
     ③ 打 /boot(或说「on boot 拉起」)
     ```
   - `in_tmux=no`, or the line is missing (instance pinned to a release older than v4.40) ⇒ print:
     ```
     已写回。下一步(在看板里 ⇒ 点侧栏本线即可,下面是终端备用步骤):
     ① 在这里 /exit
     ② tmux attach -t <tmux>(没有就 tmux new -s <tmux>)
     ③ 在总控目录起 claude:claude --permission-mode bypassPermissions --name <name> --remote-control-session-name-prefix <name>,打 /boot(或说「on boot 拉起」)
     ```
   Why every time: the user restarts every day or every few days and should not have to remember the steps.

## C. Beacon hygiene (both roles; v4.8, B16 + B17) — the beacon must leave smaller than it would grow

Principle: **compress, never delete text.** Long text moves to `<beacons>/archive/` and leaves a one-line pointer; the only deletions allowed are the three ruling kinds in C.1, each logged.

1. **Review `pending_rulings`, item by item** (the inbox only ever grows otherwise):
   - already ruled — the ruling is in its dossier or today's / an earlier `log-*.md` ⇒ delete the item; log `已裁→删 <item head> · 裁决在 <where>`;
   - duplicate of another item (here or in another beacon) ⇒ merge into one, log it;
   - placeholder (`(空…)` / `无(…)`) ⇒ delete;
   - everything else stays. One item per line, `- MM-DD · <question>?建议:<X>` (PROTOCOL §3.2 待裁清单五条: recorded and struck in the same turn, not only here); split compound lines (`1–7.` style) into one line each, each with its date; **an item ≥14 days old may not stay as is: the controller re-asks it once in this /save's report or deletes it (log `过期→删 <item head>`)**. Never decide a ruling yourself.
2. **Compress below the line**: `<beacons>/bin/beacon-size`. If it says OVER **or any beacon is ≥ 90% of its budget** (the percentage is at the end of each line; `≥90% ⇒ /save 压线` marks it) — or you are writing anyway — every item in every section is at most one line (≤160 characters):
   - **first candidates = flow lines** (B134 v4.50): `<beacons>/bin/beacon-size --lint -v` lists them as `flow  <file>:<line>:<section>:<text>` (dated lines outside `pending_rulings` / `standing_orders` / `hazards`). Move the ones that are history, not current state, to `<beacons>/archive/<section>-YYYY-MM.md` and leave a one-line pointer in place. You decide per line; nothing is moved automatically;
   - longer text ⇒ append it verbatim to `<beacons>/archive/<section>-YYYY-MM.md` (e.g. `rulings-2026-10.md`, `standing-2026-10.md`), keep a one-line **plain-language summary written by you** (人话摘要: what the item says and still demands, readable on its own at boot) + `→ archive/<file>#<anchor>` — **never a truncation** of the original (a cut-off standing order reads as a different order);
   - an `outstanding_debt` item that has a tracker (backlog row / issue) ⇒ only the pointer stays;
   - `dispatch_queue` ⇒ only the current state per line; history to archive;
   - order while still OVER / ≥ 90% (after the flow lines): `standing_orders` → `outstanding_debt` → `hazards` → the rest; rerun `beacon-size` after each section, stop as soon as every beacon is under 90%.
   - ⛔ `standing_orders` and `hazards` are **never dropped for age** — a dropped order gets asked again, a dropped hazard gets repeated. Compress their wording only.
   - Still OVER after all sections ⇒ stop and tell the user (the budget is theirs to change, not yours).
3. **Check**: every moved body is `grep`-able in its archive file; `beacon-size --against <backup> <beacon>` SHRINK is expected here — log one line `压缩 <section>: N 条 → archive/<file>`.

## Do not

- Close the session, `/exit`, or `claude stop`. Closing is the user's call (ring ④).
- `/compact`. After a wrap-up comes /clear or a restart, not compression.
- Read `PROTOCOL.md` end to end; look up §1 (lifecycle) or §6 (reporting) by section.

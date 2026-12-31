---
name: boot
disable-model-invocation: true
description: "Boot this session inside an existing controller-staff workspace (recognized by the gate — a `_beacons/` directory above, or listed in a `roles.tsv`) — 开机 / 拉起总控 / on boot 拉起 / 重启拉起. Not for 拉起某员工 or 拉起 #issue (that is dispatching) and not for recovering a lost session (that is recovering-claude-sessions). Works for the controller (cwd = workspace root) and a staff line (cwd = its role directory). Hidden from the model; reached by /boot or by the workspace CLAUDE.md."
---

# /boot — bootstrap a session in a controller-staff workspace

In one line: **one command gives you the gate, the readings and your beacons; run the workspace's own live checks as one batch; report the board; wait to be dispatched.** The procedure lives here; the workspace's own data lives in its beacons.

**Budget: 2 tool calls before the board** — `boot-report`, then one batch of `on_boot` checks. A third call is allowed only for a beacon the command reports as 未内联 (not inlined).

## 1. One command: gate + readings + beacons

```bash
~/.claude/skills/controller-staff/reference/bin/boot-report
```

It gates first — do **not** run `--gate` separately, that form is for `/save`.

- **Exit 10 / 11 / 12 / 13**: it printed exactly one line (13 = a non-role directory under the root, e.g. a code repo or `issues/`; v4.27).
  - **The user typed `/boot`** ⇒ relay that line verbatim, **then stop**. No file reads, no memory lookups, no suggestions.
  - **You are reading this file because the workspace `CLAUDE.md` or a dispatch message sent you here** (this skill is hidden from the model: `disable-model-invocation: true`, so only `/boot`, that CLAUDE.md line, or the controller's dispatch message lead here) ⇒ output nothing, drop this file, and handle the user's message as an ordinary request. Outside a workspace, words like "拉起" or "on boot" almost always mean something else.
  - Why this strict: role = launch directory. Booting in the wrong directory makes the session mistake who it is, and every later step builds on that wrong identity.
- **Exit 0**: ≤60 lines of readings (identity · environment · newest handoff · roster · each line's work-order state · pending rulings · beacon sizes and dead pointers), followed by **your beacons inlined in full**:
  - controller ⇒ `controller.md` (or `.json`) + the newest handoff;
  - staff ⇒ `staff-common.md` + your own `beacon.md` (or `<role>.json`) + `assignment.md`.
  A file marked **未内联** (over 16 KB, or 24 KB in total) is the only thing you still read yourself — by section, not whole.

**Do not re-run any of these checks one by one** — they have just been run. Lesson from v3: boot and dispatch time went into repeated looking.

## 2. Workspace-specific live checks: one batch

The beacon's `on_boot` section (controller: `controller.md`; staff: `staff-common.md`) lists the 2–4 commands only this workspace knows — cluster queue, `git status`, memory-partition count, the root partition's `MEMORY.md` for staff started in a subdirectory. **Run them chained in one Bash call** (`a; b; c`), never one call each.

Beacons are snapshots. Anything about "how things are now" comes from the readings and these checks, not from beacon text.

- **Controller**: also take the "open items" and "calibration" sections of the inlined handoff as this round's starting point, and skim `staff-common.md`'s workspace-level debt / hazards / inbox sections in the same batch (it is not inlined for the controller).
- **Staff**: an empty work order means no work: wait. **When a dispatch message arrives, send a one-line ack first (role · title · first step), then boot, then start** — the ack does not wait for booting to finish. A `--bg` line has nobody to type `/boot` for it: the dispatch message tells it to read this file, and that is the normal path. **Addressing the controller (B95, v4.33):** `to` in `SendMessage` is only ever the literal `from=` of the dispatch message or the output of `<beacons>/bin/sessions-here --addr controller` — never the role name (`controller`, `fix1`…: the roster's first column is a role, not an address), and never a name SendMessage suggests back ("did you mean controller-staff" is another workspace's controller). Refused ⇒ rerun `--addr`. A staff line never messages any session outside its workspace (the head controller, another workspace's controller, the user's other sessions) nor a line its order's `协作方` does not name: put it in the report and let its own controller forward it (B100, v4.36; `guard-sendmessage` refuses).

## 3. Readings you must act on

- Roster looks off (a line you expect is missing, `AMBIGUOUS`, or a `bg?` you did not dispatch) ⇒ cross-check with `ListAgents` before acting; `boot-report` cannot call that tool.
- A `STALE→` row in the roster ⇒ run `<beacons>/bin/sessions-here --reap` yourself and mention it in one line of the board. Never ask the user to go close a terminal.
- Two live sessions for the same role ⇒ stop, report to the user, touch nothing.
- `闲置 >1 天的线` row (controller) ⇒ carry it to the board as one line and ask the user whether to retire those lines; tmux staff lines are never reaped by the daemon, so nobody else will notice. Never close them yourself.
- `TMUX=[]` for the controller ⇒ one line on the board: the controller should live in tmux (tmux session name = the registered name, printed as 应为), otherwise the daemon retires it after 8 h idle (PROTOCOL §1). The Claude session name is separate: the shell name (root dir name), or the registered name on a dir-name clash — `boot-report --gate` prints it as `name=` (v4.46 B128).
- `CHILD_SESSION=[1]` or `注册表=[no]` ⇒ this session writes no transcript; say so on the first line of the board (PROTOCOL §1, postmortem #34). `boot-report` reads the claude process's own environment for this, never the shell's — inside any Bash tool the variable is always 1, so do not check it yourself.
- OVER / dead pointers ⇒ one line on the board, record as debt; do not fix during boot.

## 4. Report the board, then wait

- **≤15 lines, verdict first**: one sentence of "state + whose move it is", then a small table.
- Carry the reminders from `standing_orders` (they work by repetition).
- Controller: the `== 等你` reading (pending rulings, count + age of the oldest) is the board's **first** row after the verdict; a `bin 漂移` reading is one row (sync only when the user names it). If your board's second sentence is the 「等你」 case, the item goes into `pending_rulings` in the same turn (PROTOCOL §3.2 待裁清单五条).
- **故事线** (`== 故事线` reading, v4.9): carry it as one board row. If it says 未建 or the reading's next line says 「帮我接上」, add: 说「帮我接上」可回顾这几天(/story). Do not read the story file during boot.
- Controller: if the inlined handoff has a 「下一会话首条」 section, put its three lines verbatim just above the last line.
- Do not pick work; do not decide the user's next round.
- **Always end with this line**: `收尾时打 /save(或说「开始收尾」)`

## Do not

- Run `boot-report --gate` and then `boot-report` again — the second already gates.
- Read a beacon the command already inlined, or run its checks a second time.
- Read `PROTOCOL.md` end to end. Look rules up by section (table of contents at the top).
- Read the `controller-staff` SKILL.md. It is for building workspaces, not for booting.
- Dispatch work or fix beacons during boot.

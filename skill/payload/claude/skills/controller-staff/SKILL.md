---
name: controller-staff
description: Use when building, promoting, porting, or revising a controller-staff workspace for this user — creating `_beacons/` in a new directory; promoting an ad-hoc working directory that has grown into ongoing work (the user says 做着做着发现要长期做 / 要规整成总控员工 / 升格); growing a one-session workspace into controller + staff lines; migrating an instance to a new protocol version or a new directory layout; or changing the general protocol / templates / bin themselves (the user says 建主控器 / 规整成 workspace / 学 X 那边的做法搬过来 / 控制器这套要更新). Not for booting, wrapping up, or dispatching inside an existing workspace — those are /boot, /save and the instance's own dispatch_gate. Carries the protocol (reference/PROTOCOL.md), templates (reference/templates/) and tools (reference/bin/).
---

Base directory for this skill: `~/.claude/skills/controller-staff`

# controller-staff — the controller/staff system: build, promote, migrate, change the protocol

The user runs several directories on one pattern: a **controller** session that boots itself from files on
disk, reports a ≤15-line board and waits to be dispatched; with more than one session it **dispatches work
orders to staff sessions**, one directory each. This skill is for **making or changing** such a workspace.
Running one is not here: booting is `/boot`, wrapping up is `/save`, dispatching is the instance's
`dispatch_gate` + `bin/dispatch`. **Building an instance must not require reading another instance.**

**Core principle: a beacon carries purpose, criteria, pointers and how-to-query — never values that rot.**
Progress, HEAD, who is running, what is due: looked up live, every time. A written status is a photograph;
a photograph with a "⚠️ stale" label is still read as fact.

## What's where

| Path | Holds | Read when |
|---|---|---|
| `SKILL.md` | six questions · the hazard test · five disciplines · promoting · second session · migration · reproduction test | building / changing |
| `reference/PROTOCOL.md` | the multi-session protocol §0–§9 (the source of truth; table of contents at the top — read by section) | any workspace with ≥2 sessions |
| `reference/templates/` | `CLAUDE.md` + `_beacons/{README,PROTOCOL,controller,staff-common,handoff,log}.md`, `_role-template/`, `roles.tsv.example` — **cp, then tailor** | building or revising |
| `reference/templates.md` | index of templates + cells to fill + existing instances + per-instance personalization registry | same |
| `reference/bin/` | `boot-report` (gate + boot readings + inlined beacons; `/boot` runs it once, `/save` runs `--gate`; called from this path, never copied) · `dispatch` · `sessions-here` · `beacon-size` · `check-pointers` · `beacon_write.py`; `issue-titles` is GitLab-only (appendix-git) — copy byte-for-byte into `_beacons/bin/` | multi-session; size/pointer checks for all |
| `reference/appendix-hpc.md` / `appendix-git.md` | domain rules for cluster / repo workspaces | only if the instance is one |
| `reference/postmortems.md` | narrative behind PROTOCOL §8's one-line index | when something breaks |
| `CHANGELOG.md` | version numbers and dates only (the detailed history, the five-step iteration method and open items are kept in the maintainers' internal change log, not published) | — |
| `~/.claude/skills/{boot,save}/` | the runtime commands; thin, they call `reference/bin/boot-report`. **Hidden from the model** (`disable-model-invocation: true`): reached only by the user's `/boot` `/save`, or by the workspace `CLAUDE.md` line that says to read the file after "on boot 拉起" / "开始收尾" | when changing boot or wrap-up behaviour |

## Not here (不属于这里)

- Day-to-day multi-session rules (dispatch, beacons, reporting) → `reference/PROTOCOL.md`; booting / wrapping up → `~/.claude/skills/{boot,save}/SKILL.md`.
- An instance's own deviations → its `_beacons/PROTOCOL.md`; what happened and when → the maintainers' internal change log and incident notes (not published).

## The three containers (every instance has the first two)

| File | Lifetime | Holds |
|---|---|---|
| `CLAUDE.md` | forever, auto-loaded every turn | ⛔ standing rules · how to boot (`/boot`) and wrap up (`/save`) · this workspace's hazards · pre-work self-check |
| `_beacons/controller.md` | long-lived, read on boot | contract · on_boot (workspace-specific live checks only) · dispatch_gate · board/queue · debt · hazards · pending_rulings · standing_orders · save_extras · pointers |
| `_beacons/handoff-YYYY-MM-DD.md` | one round | last round's delta + calibration; older → `archive/` |
| `_beacons/log-YYYY-MM-DD.md` | one day | append-only running log — **the only place narrative is allowed** |

`CLAUDE.md` is paid every turn, so it holds only what never changes; `controller.md` costs one read per boot,
so it holds the board. Narrative without its own container leaks into handoff, then into the beacon
(a controller beacon grew 5.6 → 23.5 KB in five days). Do not merge them.

## Tailoring: six questions, asked in this order

1. **How many sessions?** One ⇒ **stop at the two-file spine** — no PROTOCOL pointer, no staff-common, no role
   directories, no log. Two or more ⇒ "Growing a second session". **No cap on the number of staff lines**
   (user ruling 2026-11-16, replacing the 08-21 "≤ 3"): the workspace's controller decides how many, and the test is
   that it can still manage them — at any moment it can say what each line's work order is and which items are
   waiting on the user. If it cannot, stop a line (directory and beacon kept) before opening another. The user's
   attention is protected by ≤15-line reports and the pending-rulings list, not by a line count.
2. **Where is the source of truth?** Name it in a ⛔ standing rule: *"X is the only source of truth; elsewhere, link to it — never keep a second copy."* Two copies drift and
   the drifted one gets believed. The instance's `_beacons/PROTOCOL.md` is a pointer + difference table only.
3. **git or never-git?** git is optional — the workflow and backups never depend on it (v4.81); a new workspace is not `git init`ed. Flips a red line; the most-copied mistake. Synced folder ⇒ a ⛔ "never git this directory" rule. Real repo ⇒
   a ⛔ "confirm the remote is private before pushing" rule, plus `appendix-git.md`.
4. **What is the time axis?** A contract end, an appointment, a release — every board line hangs off it. A risk
   with no start date is not a deadline; say so.
5. **What deserves heavy artillery?** Everything else ships in a single pass. Name the exception in the domain's words
   (e.g. physics interpretation · real bugs · conclusions that affect safety). Cluster workspaces also get `appendix-hpc.md`.
6. **What are the 3–5 hazards?** Selection criterion below — most of the value is here.

## The hazard test: does it bite *silently*?

A hazard earns a line only if getting it wrong produces **no error message**. Real ones:
- the wrap-up ritual itself deleted a file (`--ff-only` still runs a checkout; git does not protect ignored files)
- a golden-hash manifest silently expires when the base commit moves
- two LyX↔TeX pipelines run in opposite directions; `make lyx` overwrites hand edits
- `squeue` says RUNNING while the log's mtime stopped eight hours ago
- a renamed repo left four path pointers dead and nothing complained (⇒ `check-pointers`)
- worktrees each read *their branch's* `CLAUDE.md`; a line that hasn't merged main boots on old rules

If you can't say what breaks and why nothing warns you, it isn't a hazard — it's a preference.

## Five disciplines that transfer everywhere

1. **Always look progress up live — beacons store the command, not the value.** A block that contains no value cannot be misread.
2. **Long-lived data never goes in a short-lived container — enforce it with files, not care.** `assignment.md`
   (replaced whole) sits beside `beacon.md` (long-lived) so an overwrite physically cannot take anything else;
   anything durable also needs an `on_boot` step that reads it — moved but unread = not moved.
3. **Pre-work self-check before the first write**: one command for the environment fact that makes this edit destructive
   (a job in flight, a hand-edited `.lyx`, `git status` not clean).
4. **Beacons have a byte budget**, because everyone parks "what I'm afraid to lose" in the one file read after
   `/clear`: `controller.md` ≤ 9 KB · `beacon.md` ≤ 10 KB · `assignment.md` ≤ 6 KB (soft) · `staff-common.md` ≤ 12 KB
   · handoff ≤ 6 KB. `beacon-size` runs at boot and wrap-up, **never on the dispatch path** (trimming an order cost
   three round-trips to save ~400 tokens). OVER ⇒ move: narrative → log/archive, data → README.
5. **Pointers rot silently; audit mechanically** — `check-pointers` at boot.

## Promoting an ad-hoc directory

Signals — two or more: the same topic has been restarted or `/clear`ed ≥2 times and continues; support
material keeps piling up and gets hard to find; the user wants two things in parallel; the user says "last time we…"
and the session no longer has it.

Do it **while the long session is still alive** — what is in its head is the most valuable input:
1. **Harvest first.** Have that session write the first `handoff-<date>.md`: live knowledge, debts, hazards,
   open questions. This is what distinguishes promoting from building.
2. **Put the root where the records will live, not where the first session happened to start.** Ask: *where
   will the notes, beacons and reports go from now on?* The controller sits there. (appsim: records grew in
   `wt/` while the controller stayed in the repo checkout — boot entry forced into memory, memory split 201 : 0,
   the repo's 19.5 KB `CLAUDE.md` paid every turn. Details are in the maintainers' internal change log.)
3. **Two files only**: `CLAUDE.md` (six questions) + `_beacons/controller.md`. Staff come later, with a real
   second reader.
   **The mechanical half is one command** (B182, 2026-11-16): `reference/bin/promote <dir>` previews, and with
   `--apply` copies the templates, links `bin/`, merges the project hooks via `upgrade`, registers the name and
   checks the gate — add-only, refuses a directory that already has `_beacons/`, rolls back on failure. It fills
   only `<区名>` / date / `<角色>`; **the judgment half stays yours**: the six questions, the hazards, how many
   lines and what they are called (`--role` only creates what you already decided), merging into an existing `CLAUDE.md`.
4. **Don't move existing files** — index them from README or `controller.md` pointers. Mass moves create dead
   paths with no error.
5. `/exit` → new session in the root → `/boot`. The first board is the acceptance test.
   One command does this step for a caller that is not a person at a terminal (the board, v4.60):
   `reference/bin/start-controller <root>` opens the tmux session, starts `claude --name`, and sends `/boot` once the
   input box is empty. It never answers Claude Code's trust question by itself: it returns `stage=trust` so the
   caller asks the user, and presses Yes only when called again with `--user-trusts`.

## Growing a second session (only when a real second reader exists)

Read `reference/PROTOCOL.md` §0–§6 first; then add from `reference/templates/_beacons/`: `PROTOCOL.md` (pointer +
difference table) · `staff-common.md` · one directory per line `_beacons/<role>/{beacon,assignment}.md` ·
`log-YYYY-MM-DD.md` · `bin/` (all tools, byte-for-byte) · `roles.tsv` only if line directories live outside the root.
**Where a line's working directory goes** (B218): a workspace built by `promote` is born with the lines layout — never `mkdir <root>/<role>`;
run `reference/bin/lines-layout --add <root> <role>` (creates `_lines/<role>/` and registers it; areas opened before v4.71 still call the container `lines/`, see `lines-layout --rename-container`). One page: `reference/workspace-layout.md`.
**Where the gate can find a `roles.tsv`**: walking up from cwd to `$HOME`, or — for a controller that sits outside the beacon tree — by scanning `~/workspace ~/notes ~/Desktop` (depth ≤5, cached). A table-mapped controller anywhere else fails the gate *silently* ("not a workspace"); put it under those roots or widen `BOOT_REPORT_SCAN` in the user's shell.

**Naming.** Role directories are neutral and stable — `line1..`, or a fixed purpose (`docs`, `study`) — never the
current issue (that is a value; it rots, and renaming a directory breaks paths silently). Session names follow
`<role>@<HHhMM>-<DDMon>·<workspace>` (e.g. `line1@10h30-30Sep·appsim-dev`): the most distinguishing part first,
because the web list truncates. `bin/dispatch` applies it; the user's `claude-no-permission` should match.

## Migrating an instance (new protocol version, or a new layout)

Only when the user names the instance. **All sessions `/save`d and closed first** — running sessions do not
survive a directory move (their cwd and transcript partition are path-keyed); continuity comes from the files.
Steps: tar backup (instance + its memory partition + transcript partitions) → path-map table (old → new) →
dry-run listing every hit → apply → `git worktree move`/`repair` where relevant → move the memory partition →
leave a compatibility symlink for historical logs → `check-pointers` → `/boot`, first board = acceptance.
Instance personalization files registered in `templates.md` are never overwritten.
**Renaming this skill** is the same procedure in miniature: instances point at `~/.claude/skills/<name>/…` by absolute path, so sed those pointer lines in each instance's next closed window (`/save` → close → sed → `/boot`) and re-point the `_beacons/bin/` symlinks (`find _beacons/bin -xtype l` lists the broken ones); never leave a symlink under `~/.claude/skills/` (it may be listed as a second skill and hides the dead pointers from `check-pointers`).

## Reproduction test (definition of "the skill is done")

In an **empty directory, reading only this skill**: copy templates, tailor with the six questions, symlink `bin/` (`ln -s ~/.claude/skills/controller-staff/reference/bin/<tool> _beacons/bin/`; v4.7.3, never copy),
create two role directories, `sessions-here --list` shows controller + both, `beacon-size` and `check-pointers`
pass. Then:
- `/boot` in the root: **≤4 tool calls, ≤60 s** to the board (nominal: `boot-report` + one `on_boot` batch = 2).
- dispatch one order to each line with `bin/dispatch … --bg`: **≤3 tool calls per line, ack ≤90 s** — class-B leg
  with a **cold** background service (stop every `--bg` line first).
- `/save` on one line and on the controller; the controller prints the restart steps.
- Gate cases: a random directory ⇒ one line, nothing else; a non-role subdirectory ⇒ one line; a table-mapped
  controller (root outside the beacon tree) ⇒ passes.
- Fake one continued-into-background shell: roster shows `STALE→`, `--addr controller` not AMBIGUOUS.
Any step that needs another instance to look something up = the skill is missing that piece; any number over
its limit = ceremony crept back in.

## Common mistakes when building

| Mistake | What it costs |
|---|---|
| Progress or values written into a beacon (with or without a "stale" warning) | Read as fact |
| No `log-*.md`, so narrative goes to handoff / beacon | Beacon grows to 10⁴ tokens of boot cost |
| Durable debt parked in `assignment.md` | Silently deleted at the next replacement |
| PROTOCOL / staff-common / role dirs for a one-session dir | Ceremony with no reader |
| Instance `PROTOCOL.md` copies the source of truth | Two copies drift; the drifted one is believed |
| Copying the original instance's ⛔ rules unchanged | A "never git" rule landing in an actual git repo |
| Hazard list padded with general advice | The two that bite get skimmed past |
| Controller placed where the first session started, not where records live | Boot entry, memory and CLAUDE.md end up in three places |
| Controller-only instructions put in a git-tracked `CLAUDE.md` | Every worktree line reads them every turn |
| Role directory named after the current issue | Stale in a week; renaming breaks paths silently |
| Rename / move without `check-pointers` | Dead pointers, discovered days later |
| Runtime rules copied into the instance beacon | They drift from `/boot`/`/save`; point at the skill instead |

Runtime mistakes (ctrl+b, `--resume` on a live session, `CLAUDE*` env inheritance, SIGTERM on bg lines,
controller left in `--bg`) live in PROTOCOL §1 and §8, where the sessions that make them look.

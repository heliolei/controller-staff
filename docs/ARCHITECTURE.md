# Architecture

How the parts fit, for an engineer reading the code. Why each part exists is in [PHILOSOPHY.md](PHILOSOPHY.md).

## Four layers, dependencies point down only

```
4  Board app        reads layer 3, draws it                 (optional)
3  Workspaces       project folders with a _beacons/ directory
2  The skill        rules as text + small scripts + guard hooks
1  Claude Code      every session is a Claude Code session
```

Layers 1–3 are enough for the work to run. Remove layer 4 and nothing breaks: once (October 2026) the board's collector was
killed by mistake; the board froze for 25 minutes and every session kept working. The reverse does not hold:
without the skill there is no workspace for the board to show. The board finds workspaces two ways: from each
running Claude Code session it walks up from the session's folder to the nearest `_beacons/`; and it adds every
folder in the skill's workspace registry that still has a `_beacons/`. tmux sessions outside any workspace are
listed under *Other sessions*.

## Files are the state

Nothing important lives only in a session's context. A session can be cleared, crash or be retired by the
system; the next session in the same folder types `/boot` and reads the files back.

```
<project>/
  _beacons/
    controller.md            the controller's long-lived notes: standing orders, decisions waiting for you, lines
    staff-common.md          rules every staff session in this workspace shares
    <role>/beacon.md         one staff line's long-lived knowledge (outlives any one work order)
    <role>/assignment.md     the current work order, replaced whole each time
    handoff-YYYY-MM-DD.md    what the controller leaves for the next session: open items, first moves
    log-YYYY-MM-DD.md        the day's log, append only
    roles.tsv                role → launch directory
  _lines/<role>/             the directory a staff session is started in; role = launch directory
```

Three kinds of file, never mixed: knowledge that lasts (beacons), the current job (assignment, replaced whole),
history (logs, append only). A *beacon* is one of the long-lived note files (`controller.md`, `staff-common.md`,
`<role>/beacon.md`), named for what it does: the first thing a new session reads to find its bearings.
`beacon-size` enforces a size budget so boot stays cheap.

## A round of work

1. **Boot.** `/boot` runs one script, `boot-report`, which checks it is in the right directory, then prints
   about 60 lines of readings (identity, newest handoff, which sessions are alive, each line's work-order
   state, decisions waiting for you, file sizes, dead pointers) followed by the session's own beacons in full. Two tool
   calls and the session knows who it is and where things stand.
2. **Dispatch.** The controller writes a work order (purpose, completion criteria written as commands to run,
   what is off limits, budget) and runs `dispatch`, which refuses an order with a missing field, installs it
   in the staff line's `assignment.md` and messages the line's live session, or opens a new one if none is running.
3. **Work and report.** The staff session acknowledges in one line, boots, works, and reports back in at most
   15 lines, verdict first. The controller checks the report against the criteria before passing it on.
4. **Decisions.** Anything only the person can decide goes into the controller's list of decisions waiting for you the same
   turn, with a recommendation. The board shows that list with how long each item has waited.
5. **Save.** `/save` writes the handoff and the beacons' long-lived sections, then stops. The next `/boot`
   starts from there.

Sessions find each other with `sessions-here`, which works out each role's live session and its message
address from Claude Code's session registry; addresses are computed, never stored.

## What the skill ships

| Part | What it is |
|---|---|
| `skills/controller-staff/SKILL.md` | how to build or change a workspace |
| `skills/boot`, `skills/save`, `skills/story` | `/boot`, `/save`, and a storyline view built from transcripts |
| `reference/PROTOCOL.md` | the protocol: roles, addressing, dispatch, reports, decisions, wrap-up |
| `reference/templates/` | the files a new workspace starts with |
| `reference/bin/` | about 45 scripts: `boot-report`, `dispatch`, `sessions-here`, `line-clear`, `line-close`, `beacon-size`, `check-pointers`, `release`, `upgrade`, `rollback`, … |
| `tools/cs-guard/` | guard hooks and wrappers (below) |

Scripts are bash and Python 3 standard library only.

**Releases.** A new version of the skill is used first in the workspace that develops it, then each workspace
is upgraded on its own. `release` keeps a read-only copy per version; `upgrade <workspace> [version]` pins a
workspace to one, `rollback` goes back, `release-status` shows who is on what. A change to the scripts is
smoke-tested in a sandbox before it ships.

## Guards

Rules written as text get broken; the ones that matter are also enforced by hooks that run before a tool call.

| Guard | Hooked on | Refuses |
|---|---|---|
| `guard-sendmessage` | SendMessage | a staff session messaging anything other than its own controller or a named collaborator |
| `guard-blast` | Bash | commands that would take down every session at once: killing the tmux server, killing Claude Code, tmux or Node processes by name, stopping the user's service manager |
| `kill-guard`, `tmux-guard` | wrappers on PATH | killing a process, a tmux session or a window that belongs to another session or service; typing into a tmux window without naming it exactly |

If the tmux server dies anyway, a small watcher (`cs-outage-watch`) raises an alert and `cs-restore` rebuilds the
sessions from a snapshot taken every 30 seconds.

## What it needs from Claude Code

The skill uses four things Claude Code provides, which is why it runs only on Claude Code today:

1. **Messages between sessions**, for dispatch, receipts and reports.
2. **Hooks**, for the guards.
3. **Skill commands**, for `/boot` and `/save`.
4. **The session registry and transcript files**, to tell which sessions are alive and what they have done.

Another agent tool could host the same workflow if it can run sessions in the background and resume a given
conversation by id; all four points would have to be rewritten. That is not planned for now.

## The board app

A collector reads processes, tmux and `_beacons/` every 30 seconds into `board.json`; a local server
(`127.0.0.1` only) serves it to a React front end in an Electron window, with a live terminal per session
through ttyd. Details, APIs and the security model are in [BOARD.md](BOARD.md).

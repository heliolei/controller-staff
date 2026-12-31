# Design philosophy

controller-staff is a workflow for one person running several Claude Code sessions at once; the board app is a
window onto it. This page says what that workflow is for and the nine principles behind it, so
that a feature of the app can be traced back to a reason.

## The problem

One person, several Claude Code sessions, and it gets messy fast. You lose track of who is doing what. A
session that was cleared or restarted no longer knows what it was. The same job is done twice. A session
reports an old note as the current state. And you are asked to "take a look" at everything, so the few things that really need you get lost.

Controller-staff is plain text files plus small scripts. In each project folder (a *workspace*), one
**controller** session only schedules, and a few **staff** sessions each do one task. Every handoff is
written to a file in a fixed place under `_beacons/`, so any session can be cleared or reopened at any time,
and one command (`/boot`) picks the work up again.

You are above every controller. Each workspace has its own controller and each one reports straight to you;
you make the calls and do not manage the staff sessions under them. The whole design exists to keep that many
reports manageable for one person.

![You at the top; one controller per project reports straight to you; each controller opens staff sessions; the work is recorded in Markdown files on disk](intro-chart.png)

## Nine principles

Each one: the rule in a sentence, what it guards against, and where you can see it in the app.
"Today" means it is in the current build; "planned" means it is not.

### 1. The controller schedules; it does not produce deliverables

- **Guards against:** a controller that starts doing the work is both doer and scheduler, and the details
  of the work push the cross-session picture out of its context.
- **In the workflow:** the controller collects, checks, dispatches, takes receipts, relays conclusions and
  writes the handoff. It may discuss and analyse with you; anything to be built is dispatched.
- **In the app (today):** every workspace shows one controller and its staff sessions, each with its role. The
  board displays the split; it is the controller's own rules that keep it.

### 2. Identity follows the folder, not the session

- **Guards against:** a session's memory is gone the moment it is cleared. Staff sessions that addressed a message
  to a role name from memory nearly delivered it to another workspace's controller, more than once.
- **In the workflow:** a session started in the workspace root is the controller; one started in
  `_lines/research/` is the research staff session. Clear or restart it as often as you like: start again in the same
  folder and it is the same role reading the same notes. Message addresses change at every restart, so they
  are never written down, only looked up.
- **In the app (today):** a workspace is a folder that contains `_beacons/`, found through the sessions running
  in it or the skill's workspace registry; sessions are listed under the workspace they run in, with the role that place gives them.

### 3. Notes record how to check, not what was found

- **Guards against:** a status table marked "snapshot, check before use" was still reported as fact. A note
  said a session was live two hours after it had died. A cell with no value in it cannot be misread.
- **In the workflow:** anything that describes current state (which session is alive, whether the backup
  runs, an address) is stored as a command. At boot the session runs the commands; the output is the state.
- **In the app (today):** the board keeps no state of its own about sessions. `board.json` is rebuilt from
  live sources (the process list, tmux, the files) every 30 seconds.

### 4. One session, one task; notes are split by lifetime

- **Guards against:** several tasks in one session leak context into each other. One controller's note file
  grew from 5.6 KB to 23.5 KB in five days (September 2026), and it is read at every boot.
- **In the workflow:** a staff session takes one work order, delivers, is cleared, then takes the next. Three
  files, never mixed: `beacon.md` (knowledge that outlives a work order), `assignment.md` (the current work
  order, replaced whole each time) and a dated log (append only). A script enforces a size budget.
- **In the app (today):** each session row shows its current task. A session's *Check* button runs the workspace's
  own scripts as a dry run and shows whether the session can be cleared or closed right now, and if not, which
  of the scripts' checks says no.

### 5. Handoffs are fast; a work order states purpose, criteria and limits

- **Guards against:** early on (September 2026), dispatching one job took 344 seconds and 10 tool calls, spent re-reading the
  protocol and copying background. "Facts" retold in a work order turned out false when checked, and the staff session
  had followed them anyway.
- **In the workflow:** one command installs the work order and one message wakes the staff session; from "go" to
  the staff session's receipt the target is 90 seconds (measured median 46 s over 5 dispatches, October 2026). The order carries its purpose, its
  completion criteria written as commands to run, and what is off limits; the dispatch script refuses an
  order with a missing field. It never carries progress.
- **In the app (today):** the task of each session is shown. **Planned:** dispatching from the app; today
  it happens inside Claude Code.

### 6. Every rule cites where it came from; what a script can block is not left to memory

- **Guards against:** a rule that lives only in prose is forgotten, and a rule without an origin cannot be
  safely deleted later because nobody knows what it prevents. A sub-agent once ran `find` from the
  filesystem root, deadlocked on a mount point and kept the machine from suspending; a hook now blocks it.
- **In the workflow:** each hard rule names the incident or the decision behind it, and how it is held:
  prose, a template field, or a script or hook. Rules move up that ladder when they can.
- **In the app (today):** a workspace's Overview lists what currently breaks the rules. This repository
  follows the same habit: its rules cite the issue that caused them.

### 7. The human is the bottleneck: reports are sized to reading speed

- **Guards against:** the AI can open many sessions and write long reports; you can read and decide only so
  much in a day. An implementation with all tests green was once thrown away because it could not be read.
- **In the workflow:** a report opens with what happened, then whether you need to act: done, waiting for
  your decision (with a recommendation), or in progress and not your concern. Fifteen lines at most, details
  in a file. There is no fixed cap on staff sessions; the limit is what the controller can keep straight.
- **In the app (today):** the decisions waiting for you, listed in the sidebar (labelled *Waiting for you*) and on
  the Overview (labelled *Pending rulings*), each item with how long it has waited;
  a count of decisions waiting for you at the top of Home; a mark on every session that replied since you last looked.

### 8. Decide on checked facts, not on appearance or agreement

- **Guards against:** a controller described a process as "looks like a leftover test loop", you agreed,
  and it was killed. It was the board's own collector; the board froze for 25 minutes (October 2026). You
  had agreed with the session's description, not with a fact.
- **In the workflow:** before killing a process or stopping a service, list the facts: which unit owns it,
  who started it, whether real code refers to it. A guard blocks kills aimed at other units, other sessions
  and the tools themselves.
- **In the app (today):** workflow actions started from the board are dry runs: the board asks the
  workspace's own script and shows its verdict, it does not decide by itself.

### 9. One source of truth; smoke-test before changing it

- **Guards against:** copies drift, and then nobody knows which one is real. A broken shared script breaks
  every workspace at once, with no error arriving first.
- **In the workflow:** rules, scripts and templates exist in one place and workspaces point to a version of
  it, which can be upgraded or rolled back. A change to system behaviour is first run in a sandbox with one
  trap per known risk; if a trap is hit, it does not ship.
- **In the app (today):** the board reads the workspace's files and calls the workspace's scripts. It
  stores no copy of the workflow, and deleting the board loses no work. The app also carries the workflow
  skills and installs them when you click Install.

## What it is not

- **Not an unattended system.** Direction, and whether a job is finished, are your decisions. Only small
  repairs inside a scope you set in advance may be dispatched and verified without you.
- **No polling, no blind retries, no automatic merges.** Dispatch and delivery travel by messages between
  sessions; only read-only readings and the board itself are collected on a timer. A stuck task stops and
  comes to you. Closing an issue needs your confirmation.
- **Not one throwaway copy per task.** A staff line is a standing line of work; sessions in it come and go. Its knowledge accumulates in its
  notes while its sessions come and go, and the controller reads its transcript instead of interrupting it.

See [ROADMAP.md](ROADMAP.md) for what works today and what is planned.

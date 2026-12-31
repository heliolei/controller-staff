# How it works

A guided tour of the protocol, for someone deciding whether to use it. The full protocol ships with the skill
(`skill/payload/claude/skills/controller-staff/reference/PROTOCOL.md`); it is still in Chinese and will be
replaced by an English canonical version. This page is the English entry point until then. How the code is laid
out is in [ARCHITECTURE.md](ARCHITECTURE.md); why the rules are what they are is in [PHILOSOPHY.md](PHILOSOPHY.md).

## The cast

- **You.** You talk to one controller per project and make the calls. You do not manage staff sessions.
- **The controller** runs in the project's root folder. It gathers facts, writes work orders, dispatches them,
  checks what comes back and keeps the list of decisions waiting for you. It does not produce deliverables
  itself: a controller that starts doing the work fills its context with that work's details and loses track
  of the other lines.
- **Staff lines and staff sessions.** A *line* is a standing kind of work in a project (`fix`, `research`,
  `docs`, …), with its own folder `_lines/<role>/` and its own notes; it outlives any session. A *staff session*
  is the Claude Code session currently working in that line: it takes one work order, delivers it, is cleared,
  and the line takes the next. Its knowledge stays in the line's `beacon.md`, not in the session.

**The launch directory is the identity.** A session started in the root is the controller; one started in
`_lines/research/` is the research line. Nothing else decides it, so a restarted session can never be confused
about who it is.

## Two commands

- **`/boot`** at the start of a session. One script checks the folder, prints the readings (who is alive, each
  line's work order, decisions waiting, the newest handoff) and the session's own notes. The controller then
  reports in at most 15 lines and waits for you.
- **`/save`** before you stop. It writes the handoff (open items, the first moves for next time) and the
  long-lived sections of the notes, then stops. It never closes anything on its own; you say when.

Between the two, you just talk to the controller.

## A work order

The controller writes one file per dispatch, `_lines/<role>/assignment.md`, replaced whole each time.
An example:

```
state: assigned
title: Export to CSV drops rows whose name contains a comma
name: csv-export-comma-fix
purpose: The weekly report exported from the app loses 3–5 rows each week; users noticed.
main problem: quoting in the exporter; fixing it also unblocks the import tests.
steps: reproduce with tests/fixtures/comma.json · fix the writer · add the fixture to the test suite
deliverable: a commit on branch fix/csv-comma, plus a two-line note in CHANGELOG.md
done when:
  - the fixture round-trips · check: python -m pytest tests/test_export.py -k comma
  - no other test changes state · check: python -m pytest -q
off limits: the import side; the file format itself
tier: one pass
model: <model id>
budget: 45 min
disagreements: write them in the report, or "none"
report to: the controller
```

Every field above except `steps` is required: `dispatch` refuses an order where `state`, `title`, `purpose`,
`main problem`, `deliverable`, `done when`, `off limits`, `tier`, `model`, `budget`, `report to` or
`disagreements` is missing, or a new order without a `name`. (In today's build these keys are written in Chinese;
the English names here are their translations.) What the less obvious ones mean:

- `name` is the session's display name, the same as the task; `state` is `assigned`, then `delivered` (or
  `blocked`).
- `main problem` says which problem this order solves, and what else it loosens.
- `done when` lines each carry a `check:`, a command anyone can run. (Not to be confused with the board's
  *Check* button, which asks whether a session can be cleared.)
- `tier` is how much verification the job deserves: *one pass* (usable is done; the default for notes,
  write-ups, routine fixes) or *heavy* (an evidence chain, only when you ask for it).
- `steps` is optional: the order of work, one action each.

How the order reaches the staff session: `dispatch` writes the file, then either sends the line's live session a
message through Claude Code ("new order, read assignment.md") or, if the line has no session running, starts a
new Claude Code session in the line's folder (in tmux, or in the background) with the same instruction. A new
order always gets a fresh session. Waking a sleeping line from the board is different: it resumes that line's
last conversation, for when you want to continue where it stopped. The session's first reply is
the acknowledgement.

Rules the controller keeps by itself:

- **An order is a command, not a dossier.** Purpose, criteria, limits; at most three facts, each one checked
  before it is written down. Facts copied from elsewhere tend to be wrong when checked, and the staff session will
  follow them anyway.
- **No progress in the order.** Progress lives in logs and reports; the order only says what "done" means.
- **Completion criteria are commands.** "Done when" lines carry a `check:` that anyone can run.

From your "go" to the staff session's acknowledgement the target is 90 seconds; the measured median was 46 s
over 5 dispatches (October 2026).

## A report

A report is a message back to the controller through Claude Code, not a file; what must last is written into
the line's beacon or the workspace's notes before the report is sent.


- **At most 15 lines, verdict first.** The first word is one of *done / partial / blocked / dropped*; the
  first paragraph says what happened in terms you can follow, the numbers come after.
- **Who moves next, only when it matters:** finished → just the result; needs you → "waiting for your decision
  on X", with a recommendation; waiting on another line → which line and when.
- **Disagreements are mandatory.** Where the staff session disagrees with the order or is unsure; "none" if
  none. A question in there is answered by the controller in the same turn or put on your list.
- **Stuck means ask now.** If going on would mean guessing, the report is "blocked" plus the question and a
  suggested answer, and the session waits.
- **Every reference must open for someone who was not there:** paths inside the workspace, no "option 2" or
  "the thing above".

## Decisions waiting for you

Anything only you can decide goes on the controller's list the same turn, with a recommendation and the date
it was raised. The board shows the list per project with how long each item has waited, and a total on Home.
You can also hand a range of decisions to the controller in plain words ("you decide X for now"); the range is
written into the order.

## Files

Three kinds, never mixed:

- **Beacons** (`controller.md`, `staff-common.md`, `<role>/beacon.md`): knowledge that outlives a work order.
  A beacon stores *the command that reads a status*, never the status itself: a stored value goes stale and
  misleads; a command cannot.
- **The current job** (`<role>/assignment.md`): replaced whole.
- **History** (`log-YYYY-MM-DD.md`, `handoff-YYYY-MM-DD.md`): appended, never rewritten.

## Lines and addresses

Sessions message each other through Claude Code. Addresses are computed when needed (`sessions-here`), never
stored. A staff session talks only to its own controller (or a collaborator named in its order); a guard hook
refuses anything else. A controller talks only to you and its own staff.

There is no fixed limit on the number of lines. The test is whether the controller can say, at any moment, what
each line's order is and what is waiting for you. If it cannot, it stops a line before opening another.

## Changing the workflow itself

The workflow is developed in a workspace of its own, with the same roles. Changes to the scripts or to
`/boot` and `/save` are smoke-tested in a sandbox first; a release is used there first, then each project is
upgraded on its own and can be rolled back. Every rule in the protocol carries the incident or decision that
produced it.

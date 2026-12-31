# Roadmap

Where the project stands, for someone new to it. No dates are promised. The reasons are in [PHILOSOPHY.md](PHILOSOPHY.md).

## Works today

For a person who already has controller-staff workspaces on a Linux machine:

- **One screen for everything.** Home shows a card per workspace with its sessions, their roles, tasks,
  status and last activity.
- **Every session, live.** A tab per session with the real terminal (you type into the tmux window) and a
  rendered transcript with a send box.
- **What waits for you.** A standing list of the decisions waiting for you in each workspace, with how long each has waited,
  and a total on Home. Sessions that replied since you last looked are marked.
- **Rule checks.** A workspace's Overview lists what currently breaks the workflow's rules. A session's
  *Check* button runs the workspace's own scripts as a dry run and shows whether that session can be cleared
  or closed right now.
- **Survives restarts.** Work orders, notes and the decisions waiting for you are files on disk. Close every session,
  reboot, start a session in the folder, type `/boot`, and the work continues.
- **Local only.** Both ports bind to `127.0.0.1`; nothing leaves the machine.
- **Workspaces without a running session.** A folder made into a workspace is recorded in the skill's
  registry, so it keeps its card on Home with nothing running; lines with no session are shown as asleep, and
  *Wake* resumes a line's last conversation.
- **Skills shipped with the app.** The desktop package carries the workflow skills; the app installs
  them, or a newer version, only when you click Install the workflow skills under Setup
  status. `skill/install.sh` in this repository does the same
  from a terminal.
- **From a folder to a controller.** The app always opens on its home page. What this machine still lacks
  (Claude Code signed in, tmux, the workflow skills) is listed under Setup status, with what to do. With no
  workspace yet, one button creates the first: you choose a folder in the system's folder dialog, see the list of
  files that will be added, confirm, and the folder becomes a workspace. If Claude Code is signed in, its
  controller starts and asks what the folder is for; if not, the workspace's card has a Start controller button
  for after you sign in. Needs the desktop window; "+ New workspace" on Home does the same later.

Dispatching work, opening staff sessions and wrapping up are done by the controller inside Claude Code, not by
buttons in the app.

## In progress

- **Workflow actions from the app.** Dry-run checks, creating a workspace and starting its controller are
  in. Further actions that change something come one at a time, each tested in a sandbox first.

## Planned

A controller that schedules, opens staff sessions, tracks what waits for you and comes back after a reboot is
built. What is still thin is the way in: the steps that take a newcomer from nothing to a first controller.

- **English as the canonical language.** The skill's text, templates and scripts' output in English, with
  Chinese as a setting.
- **Templates for other people.** The rules in a new workspace split into two layers: the workflow's own
  rules, which come with it, and personal preferences, which stay with each user.
- **A tested first run.** Someone other than the maintainer installs it on a fresh machine and sets up a workspace
  from the README alone; whatever they trip on is fixed.

## Known gaps a newcomer would hit today

- Creating a workspace needs the workflow skills installed first (one click under Setup status).
- The scripts' own messages (why a folder was refused) and the controller's first question are not in
  English yet.
- A freshly created workspace still contains unfilled template fields.
- A new workspace can show one decision waiting for you at its first boot when there is none.
- Some boot output and template text assume the maintainer's own machine and language.
- A new release can only be made on the maintainer's machine: on any other machine `release` refuses, because its
  pre-release smoke test still expects files from that machine. You get the version the package carries, and later
  ones by pulling this repository.
- Two of the guard regression tests fail on machines other than the maintainer's; the guards themselves work, the
  tests still assume that machine's layout.
- The list of decisions waiting for you has two names in the board: *Waiting for you* in the sidebar and *Pending
  rulings* on the Overview.
- The board reads some keys of the workflow's notes by their Chinese names; it will move to English together with
  the skill's English text.

## Not on the roadmap for now

Support for AI tools other than Claude Code, and measured comparisons with other workflows.

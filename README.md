# controller-staff

**Many Claude Code agents work in parallel; only what needs your decision reaches you.**

controller-staff is a workflow for one person running several Claude Code sessions at once, plus a desktop board
that shows all of it. In each project folder there is one **controller** session: it plans, writes work orders,
hands them out and reports to you. **Staff** sessions each take one work order, do it, and report back to their
controller. You sit above every controller and only make the calls.

Sessions send each other messages through [Claude Code](https://docs.claude.com/en/docs/claude-code)'s own messaging between sessions; this project does
not add a transport. What it adds: a fixed format for work orders and reports, a script that refuses an incomplete
work order, hooks that stop a staff session from messaging anyone but its controller, and notes on disk that let a
cleared session pick up where it was.

![You at the top; one controller per project reports straight to you; each controller opens staff sessions; the work is recorded in Markdown files on disk](docs/intro-chart.png)

> **What it did for me is not a promise.** *I built this for my own daily work: research, preparing papers, organizing and developing code. It has made that work clearly better for me. That says nothing about whether it will for you. Try it on something small first, check what the sessions hand back, and keep the judgment yours: you are responsible for how you use it and for what it produces, and it should not do your thinking for you.*

## A quick tour

For example, say you have three things on the go today: a web app, a paper draft and a data pipeline. Here is how that day looks. (The screenshots use made-up demo projects; see [demo/](demo/).)

**Open the board, see everything.** Every project and every session sit on one screen, each with its role and
current task. The header tells you how many decisions are yours; nothing else asks for you.

![Three projects on one screen, and exactly three decisions that are yours; nothing else asks for you.](docs/img/01-home-three-workspaces.png)

**Make the calls that are yours.** Each controller lists what it needs you to decide, with how long it has waited
and what it recommends, so no decision sits forgotten. You answer in a line; the controller does the rest.

![Each decision waiting for you carries its age and a recommendation, so none sits forgotten.](docs/img/02-overview-decisions-waiting.png)

**Let the staff work.** The controller turns your answer into a work order and hands it to a staff session. Here
the staff acknowledged in 41 seconds and reported back 34 minutes later with the checks it ran. Staff sessions work
side by side while you talk to one controller per project; handing out a job took a median of 46 s over 5
dispatches measured in October 2026.

![A job handed out, acknowledged 41 seconds later, reported done 34 minutes after that with the checks it ran.](docs/img/03-chat-staff-report.png)

**Stop, and pick up tomorrow.** Type `/save` and close everything. Work orders and notes are plain files on disk,
so a session can be cleared or crash and nothing is lost: next time `/boot` brings the controller back to where
things stood, and it wakes or reopens the staff lines it needs.

![Every session closed and started again: the project's orders and decisions come back unchanged.](docs/img/04-restart-nothing-lost.png)

## Install

**Usage adds up.** Every staff session is a full Claude Code session and draws on your plan like one; three
running side by side draw about three times as fast.

You need Linux and [Claude Code](https://docs.claude.com/en/docs/claude-code) 2.1.229 or later. Sign in to
Claude Code before you start a controller; installing the app and creating workspaces work without it. There are
two ways to install.

### A. The desktop app (Debian / Ubuntu, recommended)

1. Download `controller-staff-board_<version>_amd64.deb` from [Releases](../../releases). In a terminal, go to the
   folder it was saved in (usually `~/Downloads`) and install it:
   ```bash
   cd ~/Downloads
   sudo apt install ./controller-staff-board_<version>_amd64.deb
   ```
2. Open **Controller-Staff Board** from your app menu. Anything this machine still lacks is listed under
   **Setup status** at the top of the home page. Click **Install the workflow skills**; the dialog shows what will
   change in `~/.claude`, then click **Install**.
3. Click **Choose a folder to create your first workspace** (later: **+ New workspace**), pick a project folder,
   check the list of files, then click **Create workspace**.
4. If Claude Code is not signed in yet, run `claude` once in a terminal and sign in, come back to the window, and
   click **Start controller** on the workspace's card. (If you are signed in already, the button in step 3 reads
   **Create workspace and start controller** and does both.) Talk to the controller; type `/save` before you stop.

### B. From this repository (any Linux; for developers)

You also need tmux 3.x, Python ≥ 3.10, [ttyd](https://github.com/tsl0922/ttyd) and Node.js with npm
([details](docs/BOARD.md#requirements)). On Debian / Ubuntu, install them and turn off the ttyd package's own
service, which holds the port the board needs:

```bash
sudo apt install tmux ttyd nodejs npm
sudo systemctl disable --now ttyd
```

Clone the repository, then in it install the skills, start the board's server, and open its window:

```bash
skill/install.sh --dry-run && skill/install.sh
./board up
./board open
```

The first `./board open` prints the one command that installs Electron, the board's window (about 130 MB; on
newer Ubuntu it ends with two `sudo` steps for Electron's sandbox). Run it, then `./board open` again. The window is
the same app as in A: go on from its step 3 (the skills are already installed). `./board down` stops the board.

## Uninstall

Remove the skills first, then the app: the script that removes the skills is part of the package and goes with it.

1. Type `/save` in your controllers and close your Claude Code sessions. Removing the app does not end them: they run on
   in tmux.
2. Remove the skills. `--dry-run` only shows what would go; the second line does it:
   ```bash
   /opt/controller-staff-board/app-root/skill-bundle/install.sh --uninstall --dry-run
   /opt/controller-staff-board/app-root/skill-bundle/install.sh --uninstall
   ```
   This takes the skills and their hooks out of `~/.claude` and puts back any file of yours the install had replaced.
   If you installed from this repository, run `skill/install.sh --uninstall` there instead.
3. Remove the app: `sudo apt remove controller-staff-board`. It stops the board and closes its window. If you installed
   from this repository: `./board down`, then delete the clone, and
   `~/.local/share/applications/controller-staff-board.desktop` if you had made that launcher.

**Removed the app first?** Clone this repository and run `skill/install.sh --uninstall` in it. It goes by the record the
install left in `~/.claude/.cs-install/`, so it also removes skills that the app installed.

**What stays, for you to keep or delete:**

- **Your project folders**, with the work orders and notes in `_beacons/`. A workspace's `.claude/settings.json` also keeps
  two hooks, `reanchor` and `compact-mark`, whose scripts are now gone: delete those two entries if you go on using
  Claude Code in that folder.
- **In `~/.claude`**: the list of your workspaces and its log, in `skills/controller-staff/releases/`, and copies of
  installed files you had edited, in `.cs-install-backup-<time>/`. The rest of `~/.claude` belongs to Claude Code: do not
  delete the whole folder.
- **The board's settings, window data and logs**, and the skills' own logs. To delete them all:
  ```bash
  rm -rf ~/.config/controller-staff-board ~/.local/share/controller-staff-board \
         ~/.local/state/controller-staff-board ~/.cache/controller-staff-board
  rm -rf ~/.config/controller-staff ~/.local/state/controller-staff ~/.local/state/cs ~/.local/state/tmux-guard.log
  ```

## Good to know

- **Early software.** Used daily since September 2026, but not yet tried on a fresh machine by
  anyone but the maintainer. It runs only on Claude Code. The full list of gaps is in
  [docs/ROADMAP.md](docs/ROADMAP.md#known-gaps-a-newcomer-would-hit-today).
- **Language.** The documentation is in English; most of the skill's own text and its scripts' messages are still
  in Chinese. The plan is to make English the canonical language, with Chinese as a setting.
- **What is in this repository.** [`skill/`](skill/) is the workflow itself: Claude Code skills (`/boot`, `/save`,
  scripts that dispatch work orders and open, clear or close staff lines), the protocol, templates and guard hooks.
  Everything else is the board, a desktop app (Python back end, React front end, Electron window). The board is
  optional: delete it and no work is lost.
- **Read more.** [Philosophy](docs/PHILOSOPHY.md) (why it is built this way) ·
  [How it works](docs/HOW-IT-WORKS.md) (roles, a work order, a report) ·
  [Architecture](docs/ARCHITECTURE.md) (layers, files as state, guards) ·
  [Board](docs/BOARD.md) (screens, commands, security model) · [Roadmap](docs/ROADMAP.md).
- **Contributing.** Open a GitHub issue first, titled with the problem; then send a pull request with `Fixes #N`
  that describes the symptom, the cause, the fix and how you checked it.

## License

controller-staff is free and open source under the [MIT License](LICENSE).
The third-party software the package carries is listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

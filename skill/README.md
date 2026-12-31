# skill/ — the controller-staff workflow skills

Copy of the controller-staff suite for Claude Code. The canonical source is `~/.claude` on the
development machine; `payload/` here is an **export** of it. Do not edit `payload/` by hand.

## What is inside

- `payload/claude/skills/{controller-staff,boot,save,story}` — skill text, protocol, templates, `reference/bin` scripts
- `payload/claude/tools/cs-guard` — guard hooks and the `tmux` / `kill` wrappers
- `payload/settings-hooks.json` — the three cs-guard hook entries (nothing else from `settings.json`)
- `payload/MANIFEST`, `payload/VERSION` — file list with sha256, and what was exported when
- Not included: earlier pinned releases, the instance registry and release log (`releases/` except the release
  `current` points at), the detailed change history (`CHANGELOG.md` is replaced by a list of versions and dates; the newest 6 carry their heading's sentence when nothing private is found in it),
  two test scripts whose test data come from the development machine's real sessions, internal design notes and
  incident write-ups, timers, the board app, notification hooks, any credential
- Scrubbed on export: paths, account and project names of the development machine are replaced with neutral
  placeholders (`export.sh` reads the rules from a table kept outside this repository)

## Install (target machine)

Needs `python3` (3.9+) and `bash` (3.2 is enough). `tmux` and `claude` are checked and reported, never installed.

```bash
./install.sh --dry-run     # show what would change
./install.sh               # install into ~/.claude
```

Existing files that differ are copied to `~/.claude/.cs-install-backup-<time>/` first. `settings.json` is merged
(entries appended if missing), never overwritten; `--no-hooks` leaves it alone. On macOS the `SessionStart` hook is
left out unless `--all-hooks` is given (its kill / tmux wrappers are Linux-only for now).
What was installed is recorded in `~/.claude/.cs-install/state.json`.

## Update

On your machine: `git pull` (or `git checkout skill-vX.Y` for one version), then `skill/install.sh` again — only
changed files are rewritten, dropped files are removed.

### Maintainers only: making an export

`export.sh` and `sync.sh` are the maintainer's release tools; you do not need them to install or update.
On the development machine every `release` runs `skill/sync.sh` (export, commit only `skill/`, tag `skill-vX.Y`, push);
the export needs the scrub table (`$CS_EXPORT_SCRUB`, default `~/.config/controller-staff/export-scrub.tsv`) and
refuses without it, when a rule of the table did no work (a regex rule that replaced nothing, or a literal rule
whose text is in the source but was not replaced), or when a `deny` pattern is still found in the payload. A refused
export keeps the previous payload.
It also refuses when the live files are no longer the current release: another version at the head of the CHANGELOG,
`reference/bin/` differing from the pinned release, or a file written after the release was made. `sync.sh` names the
changed files that have no release snapshot behind them (everything but `reference/bin/` and the pinned release).
Before publishing an export, the maintainer also runs a directory-name sweep (a maintainer tool, not in this
repository): it lists the names that exist on this machine — directories (home and data disk 2 levels, work roots
from `~/.config/controller-staff/sweep-roots`), the line and workspace names of every registered workspace, and the
tmux session names — and still occur in the payload; each hit is either a real name (add a scrub rule and a
`deny`, re-export) or a generic word (add it to the sweep's keep list).
`./sync.sh --check` previews. It skips (and says why) when the checkout is not on `main`, when `skill/` has
uncommitted edits, or when a rebase or merge is in progress; it never pushes someone else's unpushed commits.
The payload carries the release `current` points at, so `promote` works right after the first install.
Known gap: `release` on a machine other than the development machine refuses (its pre-release smoke test still expects files of the development
machine), so a new release can only come from the development machine for now.

## Uninstall

```bash
./install.sh --uninstall   # add --dry-run to preview
```

Removes the installed files and hook entries, puts back files that were replaced at first install, and removes
`~/.claude` itself only if the installer created it and it is empty again.

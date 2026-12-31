# demo/ — synthetic workspaces for screenshots

The screenshots in the README show the real board rendering invented data: three workspaces that match the
chart (web-app, paper-draft, data-pipeline), nine staff lines, three decisions waiting. Nothing in them comes
from a real project.

## Rebuild the data

```bash
demo/make-demo.sh --root /tmp/projects --home /tmp/demo-home
```

`--root` is where the workspaces go; the board shows that path under each title. `--home` is a sandbox HOME: the
script registers the three workspaces there (so the board lists them with nothing running) and writes one staff
report as a transcript for the Chat view. It refuses your real HOME. `--dry-run` lists what it would write.

## Retake the screenshots

Everything runs in a sandbox; nothing touches a real board, a real tmux server or a real Claude Code account.

1. Run the data script as above.
2. Start one tmux server on its own socket, and in it one placeholder process per line, each in that line's folder
   (`<root>/<workspace>` for the controller, `<root>/<workspace>/_lines/<role>` for staff).
3. Put a stand-in `claude` first on `PATH` that answers `claude agents --json` with one entry per placeholder
   process (pid, cwd, name from the line's `assignment.md`, status `idle`, or `busy` for the line that should
   look active) and never calls the real CLI. Use the transcript's session id for web-app's `fix` line so its
   Chat view opens.
4. Start the board from a clean checkout with that sandbox HOME, its own port, socket and runtime directory, and
   let the collector run a round.
5. Take the shots with a headless browser at 1600 px wide: Home; web-app's Overview; the `fix` line's Chat view;
   web-app's Overview before and after closing and restarting its four sessions.

What the script cannot set: "last activity" for a running line comes from tmux's window activity, so lines started
together show the same minute.

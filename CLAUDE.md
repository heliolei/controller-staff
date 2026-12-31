# CLAUDE.md

Rules every change to this repo follows.

1. Reuse before adding: search the repo for an existing helper before writing a new one; no `utils`/`helpers` catch-all files.
2. Shared files are written atomically: tmp in the same directory → flush + fsync → `os.replace`; never `open(path,"w")` on a file another process reads. (#99)
3. No silent `except`: every handler reports to `swallowed()` with the site and exception class; never change a return value under the name of logging. (#100)
4. Styles come from the token file only (colour roles, 3 font sizes, 3 radii); a new value needs a token first.
5. Front-end edits go to `web/src` → `npm run build` → commit `dist/`; never edit `dist/` by hand.
6. Binds 127.0.0.1 only; no external URL in served files.
7. Before killing or restarting a unit, `systemctl --user status` it first; `board up` disconnects every terminal tab — warn the user first.
8. Bug workflow: issue first → fix (`Fixes #N`) → CHANGELOG entry → user closes.

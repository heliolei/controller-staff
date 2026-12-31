#!/bin/bash
# install.sh — run on the target machine (macOS bash 3.2 or Linux). Installs ./payload into ~/.claude:
#   skills/{controller-staff,boot,save,story} · tools/cs-guard · the cs-guard hook entries merged into settings.json.
# Usage: ./install.sh [--dry-run] [--no-hooks] [--all-hooks] [--json]   install or update (safe to repeat)
#        ./install.sh --uninstall [--dry-run]       remove what was installed, restore what was replaced
# Files that already exist and differ are first copied to ~/.claude/.cs-install-backup-<time>/.
# An update keeps the earlier releases (skills/controller-staff/releases/v*/: workspaces run from the one they are
# pinned to); --uninstall removes them too.
# Nothing is installed with a package manager; missing tools are only reported.
# --json: one JSON object on stdout instead of the lines ({ok, dry, version, target, files, changes: [[what, path]],
# settings: "create" | "merge" | null}, or {ok: false, reason, rolled_back, left}); for a program that shows the plan.
# An install that fails part-way puts back everything it had written (files, settings.json, its own state).
# On macOS the SessionStart hook unset-tmux-for-bash is NOT registered unless --all-hooks is given: it puts the
# cs-guard kill / tmux wrappers on PATH, and those are Linux-only for now (/usr/bin/kill, realpath -m, /run/user).
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
TARGET=${CLAUDE_HOME:-$HOME/.claude}
MODE=install; DRY=0; HOOKS=1; ALLH=0; JSON=0
for a in "$@"; do
  case $a in
    --dry-run) DRY=1 ;;
    --uninstall) MODE=uninstall ;;
    --no-hooks) HOOKS=0 ;;
    --all-hooks) ALLH=1 ;;
    --json) JSON=1 ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "install.sh: unknown option $a (see --help)" >&2; exit 64 ;;
  esac
done

if ! command -v python3 >/dev/null 2>&1; then
  echo "install.sh: python3 is required (macOS: xcode-select --install, or brew install python)" >&2; exit 69
fi
[ -f "$HERE/payload/MANIFEST" ] || { echo "install.sh: $HERE/payload/MANIFEST not found" >&2; exit 66; }

if [ "$MODE" = install ] && [ "$JSON" = 0 ]; then
  case $(uname -s) in Darwin) T="brew install tmux" ;; *) T="sudo apt install tmux" ;; esac
  command -v tmux >/dev/null 2>&1 || echo "note: tmux not found — staff lines need it; install with: $T"
  command -v claude >/dev/null 2>&1 || echo "note: claude not found — install Claude Code before using the skills"
fi

CS_MODE=$MODE CS_JSON=$JSON CS_DRY=$DRY CS_HOOKS=$HOOKS CS_ALLH=$ALLH CS_OS=$(uname -s) exec python3 - "$HERE/payload" "$TARGET" <<'PY'
import hashlib, json, os, shutil, sys, tempfile, time

payload, target = sys.argv[1], sys.argv[2]
mode, dry, want_hooks = os.environ["CS_MODE"], os.environ["CS_DRY"] == "1", os.environ["CS_HOOKS"] == "1"
src_root = os.path.join(payload, "claude")
state_dir = os.path.join(target, ".cs-install")
state_file = os.path.join(state_dir, "state.json")
settings_file = os.path.join(target, "settings.json")
stamp = time.strftime("%Y%m%d-%H%M%S")
backup_dir = os.path.join(target, ".cs-install-backup-" + stamp)
tag = "[dry-run] " if dry else ""
as_json = os.environ.get("CS_JSON") == "1"
changes = []

def say(what, rel):
    changes.append((what, rel))
    if not as_json: print("%s%-8s %s" % (tag, what, rel))

def note(text):
    if not as_json: print(text)

def die(msg, **more):
    """stop with a sentence: on stderr, or as the one JSON object of --json"""
    if not as_json: sys.exit(msg)
    print(json.dumps(dict({"ok": False, "reason": msg}, **more), ensure_ascii=False)); sys.exit(1)

undo, keep = [], [None]      # what this run has written, oldest first; keep[0]: a directory of pre-run copies
def remember(dst):
    """call before writing or removing dst: a failed run puts it back as it was"""
    if dry: return
    if not os.path.lexists(dst): undo.append(("rm", dst, None)); return
    if keep[0] is None: keep[0] = tempfile.mkdtemp(prefix=".cs-install-undo-", dir=target)
    c = os.path.join(keep[0], str(len(undo)))
    if os.path.islink(dst): os.symlink(os.readlink(dst), c)
    else: shutil.copy2(dst, c)
    undo.append(("put", dst, c))

def ident(p):
    """What is at p: None, ('l', target) or ('f', sha256)."""
    if os.path.islink(p): return ("l", os.readlink(p))
    if os.path.isfile(p): return ("f", hashlib.sha256(open(p, "rb").read()).hexdigest())
    if os.path.lexists(p): return ("?", "")
    return None

def load_json(p, what):
    try:
        with open(p, encoding="utf-8") as f: return json.load(f)
    except ValueError as e:
        die("install.sh: %s is not valid JSON (%s) — nothing was changed" % (what, e))

def backup(rel):
    """Copy target/rel into the backup dir; returns the backup path relative to target."""
    dst = os.path.join(backup_dir, rel)
    if not dry:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        p = os.path.join(target, rel)
        if os.path.islink(p): os.symlink(os.readlink(p), dst)
        else: shutil.copy2(p, dst)
    return os.path.relpath(dst, target)

def mkparents(path, created):
    """makedirs for path's parent; remember which directories did not exist before (relative to target's parent)."""
    missing, d = [], os.path.dirname(path)
    while d and not os.path.isdir(d):
        missing.append(d); d = os.path.dirname(d)
    if not dry and missing: os.makedirs(os.path.dirname(path), exist_ok=True)
    for m in missing:
        if m not in created: created.append(m)

def prune_empty(d):
    for sub, dirs, files in os.walk(d, topdown=False):
        try: os.rmdir(sub)
        except OSError: pass

def write_settings(data):
    with open(settings_file + ".cs-tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False); f.write("\n")
    os.replace(settings_file + ".cs-tmp", settings_file)

def unhook(s, entries):
    """Remove the [event, matcher, command] entries from a settings dict; drop groups / events left empty."""
    hooks = s.get("hooks", {})
    for ev, matcher, cmd in entries:
        for g in hooks.get(ev, []):
            if g.get("matcher") == matcher:
                n = len(g.get("hooks", []))
                g["hooks"] = [h for h in g.get("hooks", []) if h.get("command") != cmd]
                if len(g["hooks"]) != n: say("unhook", "%s[%s] %s" % (ev, matcher or "*", cmd))
        if ev in hooks:
            hooks[ev] = [g for g in hooks[ev] if g.get("hooks")]
            if not hooks[ev]: del hooks[ev]
    if "hooks" in s and not s["hooks"]: del s["hooks"]

DARWIN_SKIP = ("unset-tmux-for-bash",)      # see the header; drop a name here once that script runs on macOS
state = load_json(state_file, state_file) if os.path.isfile(state_file) else None

# ------------------------------------------------------------------ uninstall
if mode == "uninstall":
    if state is None:
        print("nothing to uninstall: %s not found" % state_file); sys.exit(0)
    for rel in sorted(state["files"]):
        e = state["files"][rel]; p = os.path.join(target, rel); now = ident(p)
        if now is not None:
            if list(now) != e["id"]:
                say("keep-mod", "%s (changed since install; copy saved to %s)" % (rel, backup(rel)))
            if not dry: os.remove(p)
            say("remove", rel)
        if e.get("orig"):
            if not dry:
                os.makedirs(os.path.dirname(p), exist_ok=True)
                shutil.move(os.path.join(target, e["orig"]), p)
            say("restore", "%s (from %s)" % (rel, e["orig"]))
    for rel in state.get("seeded", []):          # the list of workspaces install started: gone only if nothing was ever registered
        p = os.path.join(target, rel)
        if os.path.isfile(p) and os.path.getsize(p) == 0:
            if not dry: os.remove(p)
            say("remove", rel)
        elif os.path.lexists(p): say("keep", rel + " (it lists your workspaces)")
    # hooks
    added = state.get("hooks_added", [])
    if added and os.path.isfile(settings_file):
        s = load_json(settings_file, settings_file); unhook(s, added)
        if state.get("settings_created") and not s:
            if not dry: os.remove(settings_file)
            say("remove", "settings.json (created by install, now empty)")
        elif not dry:
            write_settings(s)
    if not dry:
        for d in sorted(state.get("dirs_created", []), key=len, reverse=True):
            try: os.rmdir(d)
            except OSError: pass
        for b in state.get("settings_backups", []):          # pre-merge copies; the live file has just been un-merged
            try: os.remove(os.path.join(target, b))
            except OSError: pass
        for n in os.listdir(target) if os.path.isdir(target) else []:
            if n.startswith(".cs-install-backup-"): prune_empty(os.path.join(target, n))
        shutil.rmtree(state_dir, ignore_errors=True)
        if state.get("home_created"):
            try: os.rmdir(target)
            except OSError: print("note: %s kept (it now holds other files)" % target)
    print("%suninstall: %d change(s)" % (tag, len(changes))); sys.exit(0)

# ------------------------------------------------------------------ install / update
manifest = []
for line in open(os.path.join(payload, "MANIFEST"), encoding="utf-8"):
    typ, fmode, val, rel = line.rstrip("\n").split("\t")
    if ident(os.path.join(src_root, rel)) != (typ, val):
        die("install.sh: payload is damaged (%s does not match MANIFEST) — nothing was changed" % rel)
    manifest.append((typ, fmode, val, rel))
settings = load_json(settings_file, settings_file) if os.path.isfile(settings_file) else None
if settings is not None and not isinstance(settings, dict):
    die("install.sh: %s is not a JSON object — nothing was changed" % settings_file)
fragment = load_json(os.path.join(payload, "settings-hooks.json"), "payload/settings-hooks.json")["hooks"] if want_hooks else {}

settings_change = None
new = {"version": 1, "files": {}, "dirs_created": [], "hooks_added": [], "settings_created": False, "home_created": False}
if state:
    for k in ("dirs_created", "hooks_added", "settings_created", "home_created"): new[k] = state.get(k, new[k])
    new["settings_backups"] = state.get("settings_backups", [])
else:
    new["home_created"] = not os.path.isdir(target)
old_files = state["files"] if state else {}

def on_fail(etype, e, tb):
    """anything that goes wrong from here on: put back what this run wrote, newest first, then say so"""
    left = []
    for what, dst, c in reversed(undo):
        try:
            if os.path.lexists(dst): os.remove(dst)
            if what == "put": shutil.move(c, dst)
        except OSError: left.append(os.path.relpath(dst, target))
    try: os.remove(settings_file + ".cs-tmp")
    except OSError: pass
    for d in sorted(set(new["dirs_created"]) - set(state.get("dirs_created", []) if state else []), key=len, reverse=True):
        try: os.rmdir(d)
        except OSError: pass
    for d in [keep[0], backup_dir] + ([state_dir] if state is None else []):
        if d: shutil.rmtree(d, ignore_errors=True)
    if not left: tail = "everything this run had written was removed again"
    else: tail = "not everything could be put back: " + ", ".join(left)
    msg = "install.sh: stopped at a failed step (%s: %s) — %s" % (etype.__name__, e, tail)
    if as_json: print(json.dumps({"ok": False, "reason": msg, "rolled_back": "dirty" if left else "clean", "left": left}, ensure_ascii=False))
    else: sys.stderr.write(msg + "\n")
    sys.stdout.flush(); os._exit(1)
sys.excepthook = on_fail

for typ, fmode, val, rel in manifest:
    src, dst = os.path.join(src_root, rel), os.path.join(target, rel)
    now, prev = ident(dst), old_files.get(rel, {})
    entry = {"id": [typ, val], "orig": prev.get("orig")}
    same = now == (typ, val) and (typ == "l" or (os.stat(dst).st_mode & 0o777) == int(fmode, 8))
    if not same:
        if now is not None and list(now) != prev.get("id"):
            # a file we did not put there (or one edited since): keep a copy; the first such copy is what uninstall restores
            b = backup(rel); say("backup", "%s -> %s" % (rel, b))
            if rel not in old_files and not entry["orig"]: entry["orig"] = b
        mkparents(dst, new["dirs_created"])
        if not dry:
            remember(dst)
            if os.path.lexists(dst): os.remove(dst)
            if typ == "l": os.symlink(val, dst)
            else:
                shutil.copyfile(src, dst); os.chmod(dst, int(fmode, 8))
        say("update" if now is not None else "add", rel)
    new["files"][rel] = entry

KEEP_REL = "skills/controller-staff/releases/v"     # an earlier release's files: kept on update (board #163)
CUR_REL = next(("skills/controller-staff/releases/%s/" % v.rstrip("/").split("/")[-1] for t, _, v, r in manifest
                if t == "l" and r == "skills/controller-staff/releases/current"), None)   # the payload's own release is not "earlier"
for rel in sorted(set(old_files) - set(new["files"])):          # dropped from the payload since the last install
    p = os.path.join(target, rel); now = ident(p); e = old_files[rel]
    if rel.startswith(KEEP_REL) and "\0" not in rel and not (CUR_REL and rel.startswith(CUR_REL)):
        # workspaces are pinned to a release (their _beacons/bin links into releases/<version>/bin) and are not upgraded
        # with the skills: the release they run from stays, as does `upgrade` / `rollback` back to it. It stays in the
        # state, so a later update keeps it again and --uninstall removes it with everything else.
        if now is not None:
            new["files"][rel] = dict(e, kept=True)
            if not e.get("kept"): say("keep-release", rel)
        continue
    if now is not None:
        if list(now) != e["id"]: say("backup", "%s -> %s" % (rel, backup(rel)))
        if not dry: remember(p); os.remove(p)
        say("remove", rel + " (no longer in payload)")
    if e.get("orig"): new["files"][rel + "\0orig"] = e          # never lose the pointer to a user's original

# a machine that never had the skills has no list of workspaces, and promote refuses to work without one: start an
# empty one. An existing list is never touched (it is not in the MANIFEST); uninstall removes it only while still empty.
REG = "skills/controller-staff/releases/instances.tsv"
new["seeded"] = state.get("seeded", []) if state else []
if any(rel == "skills/controller-staff/releases/current" for _, _, _, rel in manifest) and not os.path.lexists(os.path.join(target, REG)):
    mkparents(os.path.join(target, REG), new["dirs_created"])
    if not dry:
        remember(os.path.join(target, REG)); open(os.path.join(target, REG), "w").close()
    if REG not in new["seeded"]: new["seeded"].append(REG)
    say("add", REG)

if want_hooks:
    if os.environ["CS_OS"] == "Darwin" and os.environ["CS_ALLH"] != "1":
        for ev in list(fragment):
            for g in fragment[ev]:
                for h in g["hooks"]:
                    if os.path.basename(h["command"]) in DARWIN_SKIP:
                        note("note: not registered on macOS: %s %s (Linux-only for now; --all-hooks forces it)" % (ev, h["command"]))
                g["hooks"] = [h for h in g["hooks"] if os.path.basename(h["command"]) not in DARWIN_SKIP]
            fragment[ev] = [g for g in fragment[ev] if g["hooks"]]
            if not fragment[ev]: del fragment[ev]
    s = settings if settings is not None else {}
    before = json.dumps(s, sort_keys=True)
    wanted = [[ev, g.get("matcher"), h["command"]] for ev, gs in fragment.items() for g in gs for h in g["hooks"]]
    stale = [e for e in new["hooks_added"] if e not in wanted]      # registered by an earlier install, no longer wanted
    if stale:
        unhook(s, stale); new["hooks_added"] = [e for e in new["hooks_added"] if e not in stale]
    hooks = s.setdefault("hooks", {})
    for ev, groups in fragment.items():
        for g in groups:
            matcher = g.get("matcher")
            for h in g["hooks"]:
                have = any(x.get("command") == h["command"] for eg in hooks.get(ev, []) if eg.get("matcher") == matcher
                           for x in eg.get("hooks", []))
                if have: continue
                slot = [eg for eg in hooks.setdefault(ev, []) if eg.get("matcher") == matcher and
                        any([ev, matcher, x.get("command")] in new["hooks_added"] for x in eg.get("hooks", []))]
                if slot: slot[0]["hooks"].append(h)
                else:
                    ng = {"matcher": matcher, "hooks": [h]} if matcher is not None else {"hooks": [h]}
                    hooks[ev].append(ng)
                new["hooks_added"].append([ev, matcher, h["command"]])
                say("hook", "%s[%s] %s" % (ev, matcher or "*", h["command"]))
    if not s["hooks"]: del s["hooks"]
    if json.dumps(s, sort_keys=True) != before:
        settings_change = "create" if settings is None else "merge"
        if settings is None:
            new["settings_created"] = True; mkparents(settings_file, new["dirs_created"])
        else:
            b = backup("settings.json"); say("backup", "settings.json -> %s" % b)
            new.setdefault("settings_backups", []).append(b)
        if not dry: remember(settings_file); write_settings(s)

if not dry:
    os.makedirs(state_dir, exist_ok=True)
    new["payload"] = open(os.path.join(payload, "VERSION")).read()
    remember(state_file)
    with open(state_file, "w", encoding="utf-8") as f: json.dump(new, f, indent=1)
    if keep[0]: shutil.rmtree(keep[0], ignore_errors=True)
ver = open(os.path.join(payload, "VERSION")).read().split("\n")[0]
if as_json:
    print(json.dumps({"ok": True, "dry": dry, "version": ver, "target": target, "files": len(manifest),
                      "changes": [list(c) for c in changes], "settings": settings_change}, ensure_ascii=False))
else:
    print("%sinstall: %d change(s), %d file(s) in payload (%s) -> %s" % (tag, len(changes), len(manifest), ver, target))
PY

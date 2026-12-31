#!/usr/bin/env python3
"""Restart one Claude Code session onto the installed build and resume the SAME conversation (#36).

check(pid, target, ws) says whether a board line can be restarted, and why not. A restart runs as its own detached
process (`restart.py --job <jid> <target> <pid> <ws>`), so `board up`/`down` cannot cut it off half-way; it writes its
progress and result to STATE/jobs/<jid>.json, which the server serves to the page. Steps:
  global lock → re-check → record sid (from ~/.claude/sessions/<pid>.json, which follows /clear), original arguments
  and the resume command (in the job file, before anything is touched) → keep the pane open (remain-on-exit, for good: #94)
  → type /exit, confirm the input box reads exactly "/exit" and the session is still idle, press Enter
  → wait for the process to leave by itself (up to 10 min; never killed) → copy the transcript
  → respawn the SAME pane with a clean environment + original arguments + --resume <sid>
  → verify: the new process holds that sid, runs the installed build, sits in that pane, and the old transcript is a
    prefix of the new one.
Any failed check stops before /exit. Every failure after /exit reports the resume command and the launch script.
Scope: ALLOWED_WS (None = every workspace on the board).
CLI: python3 csb/restart.py <pid>   (check only, for a board line) · csb/restart.py --dry-run <sid> [cwd]   (print the launch script)
     · csb/restart.py --prune [--dry-run]   (apply the copy retention rule once, #120)"""
import fcntl, glob, json, os, re, shlex, shutil, subprocess, sys, time
from tmuxsock import TMUX, tmux_dir
H = os.path.expanduser("~")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # the repo root, where board.json lives (#116)
SESS = f"{H}/.claude/sessions"
CLAUDE = f"{H}/.local/bin/claude"
STATE = f"{H}/.local/state/controller-staff-board/restart"
JOBS = f"{STATE}/jobs"
ALLOWED_WS = None                            # every workspace (#39); a set of names limits it (the #36 trial was {"controller-staff"})
PROMPT = "❯"
EXIT_WAIT = 600                              # s to wait for /exit to finish (hooks, MCP shutdown); never killed
FORCE = os.environ.get("CSB_RESTART_FORCE") == "1"   # tests only (CLI runner): restart even when already on the latest build
RECENT = 900                                 # s a finished job stays visible to the page (moved pids, failures)
KEEP_COPIES, KEEP_DAYS = 10, 7               # restart copies kept: the 10 newest restarts plus every one from the last 7 days (#120)
COPY = re.compile(r"(?:launch-)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{8}-\d{6})\.(?:jsonl|sh)$")
# arguments a relaunch may carry over: flag -> takes a value. Anything else ⇒ refuse (restart by hand).
FLAGS = {"--permission-mode": 1, "--name": 1, "-n": 1, "--settings": 1, "--remote-control-session-name-prefix": 1,
         "--plugin-dir": 1, "--model": 1, "--add-dir": 1, "--mcp-config": 1, "--effort": 1, "--agent": 1,
         "--append-system-prompt": 1, "--dangerously-skip-permissions": 0, "--verbose": 0, "--ide": 0,
         "--strict-mcp-config": 0, "--remote-control": 0}
DROP = {"--resume": 1, "-r": 1, "--session-id": 1, "--continue": 0, "-c": 0, "--fork-session": 0}
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

def _sh(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k)
def _sess(pid):
    try: return json.load(open(f"{SESS}/{pid}.json", encoding="utf-8"))
    except Exception: return None
def alive(pid):
    try: return bool(pid) and os.path.exists(f"/proc/{int(pid)}")
    except Exception: return False
def ppid(pid):
    try: return int(open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()[1])
    except Exception: return None
def children(pid):
    out = []
    for f in glob.glob(f"/proc/{pid}/task/*/children"):
        try: out += [int(x) for x in open(f).read().split()]
        except Exception: pass
    return out
def cmdline(pid):
    try: return open(f"/proc/{pid}/cmdline").read().split("\0")[:-1]
    except Exception: return []
def latest():
    p = os.path.realpath(CLAUDE)
    return os.path.basename(p) if os.path.isfile(p) and "/claude/versions/" in p else None
def build_of(pid):
    """(version, binary deleted from disk?) of a running claude process.
    Deleted only when no file is left at its path: Claude Code may rewrite versions/<v> in place (new inode, same
    build), which leaves the older processes on '… (deleted)' while that build is still installed (#208)."""
    try: exe = os.readlink(f"/proc/{pid}/exe")
    except Exception: return None, False
    gone = exe.endswith(" (deleted)")
    path = exe[:-len(" (deleted)")] if gone else exe
    return os.path.basename(path), gone and not os.path.isfile(path)
def pane_of(target): return target.rsplit(".", 1)[1] if ".%" in (target or "") else None
def pane_info(pane):
    r = _sh(*TMUX, "display", "-p", "-t", pane, "#{pane_pid} #{pane_dead} #{pane_in_mode}")
    if r.returncode: return None
    a = r.stdout.split(); return {"pid": int(a[0]), "dead": a[1] == "1", "in_mode": a[2] == "1"}

DIM = re.compile(r"\x1b\[2m.*?(?:\x1b\[(?:0|22)?m|$)")   # the placeholder hint (Try "edit …") is drawn faint
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
def input_box(pane):
    """text in Claude Code's input box, or None when the box cannot be found. The box is the last pair of
    full-width ─── rules on screen; its first row starts with ❯. The faint placeholder counts as empty, and so does
    nothing else: every row of the box must be blank for an empty result (a draft may start on its second row)."""
    r = _sh(*TMUX, "capture-pane", "-p", "-e", "-t", pane)
    if r.returncode: return None
    raw = r.stdout.split("\n"); plain = [ANSI.sub("", l) for l in raw]
    rules = [i for i, l in enumerate(plain) if l.strip().startswith("──") and len(l.strip()) > 20]
    if len(rules) < 2: return None
    top, bot = rules[-2], rules[-1]
    if bot - top < 2 or PROMPT not in plain[top + 1]: return None
    first = raw[top + 1].split(PROMPT, 1)[1]
    rows = [ANSI.sub("", DIM.sub("", first))] + plain[top + 2:bot]
    return "\n".join(x.replace("\xa0", " ").rstrip() for x in rows).strip()
def agent_view(pane):
    """the pane shows Claude Code's session list (agent view): what a parked frontend falls back to once its
    background job has stopped (#38, seen on fix-standby). Its input box dispatches a NEW session, so /exit must
    never be typed there; ctrl+c twice quits it."""
    r = _sh(*TMUX, "capture-pane", "-p", "-t", pane)
    return "describe a task for a new session" in r.stdout
def transcript(sid):
    hits = glob.glob(f"{H}/.claude/projects/*/{sid}.jsonl")
    return hits[0] if len(hits) == 1 else None
_SCAN = {}
LAUNCH = re.compile(r"Task ID: ([A-Za-z0-9_-]+)|running in background with ID: ([A-Za-z0-9_-]+)|agentId: ([A-Za-z0-9_-]+)")
DONE = re.compile(r"<task-id>([A-Za-z0-9_-]+)</task-id>")
def scan(path):
    """(continued-in chain?, background tasks launched in this conversation with no completion notice yet); cached"""
    k = (path, os.path.getsize(path))
    if k not in _SCAN:
        with open(path, "rb") as f: b = f.read()
        tail = b[-4_000_000:].decode("utf-8", "replace")
        launched = {next(g for g in m.groups() if g) for m in LAUNCH.finditer(tail)}
        finished = set(DONE.findall(tail))
        _SCAN.clear(); _SCAN[k] = (b'"continuedInSessionId"' in b, sorted(launched - finished))
    return _SCAN[k]
def holders(sid, but):
    out = []
    for f in glob.glob(f"{SESS}/*.json"):
        try: d = json.load(open(f))
        except Exception: continue
        if d.get("sessionId") == sid and d.get("pid") != but and alive(d.get("pid")): out.append(d["pid"])
    return out
def own_children(pp):
    """children(pp) without the pane script's own subshells: a pane respawned by a restart before #174 runs
    launch-<sid>.<stamp>.sh, whose WAKE loop is a subshell with the same command line next to claude (#94), and a
    line opened by dispatch with a line-hold before v4.75 (B91) forks the same way. A fork with the pane shell's exact
    command line is the script itself, never a tool shell (#117)"""
    me = cmdline(pp)
    return [c for c in children(pp) if not (me and cmdline(c) == me)]
def shells(pid):
    """the session's child processes other than its MCP servers: tool shells (Bash, background jobs, Monitor), and
    the `sh -c` runs of its status line and hooks"""
    out = []
    for c in children(pid):
        a = cmdline(c); s = " ".join(a)
        if "shell-snapshots" in s or (a and os.path.basename(a[0]) in ("bash", "sh", "zsh", "dash")): out.append(c)
    return out
def busy_children(pid, settle=2.0):
    """shells(pid) that are a tool's work: a tool shell (it sources a shell snapshot), or any other shell still there
    after <settle> s. The status line command runs every 5 s for ~0.1 s, and a hook for about as long (#65)"""
    out = shells(pid); t0 = time.time()
    while time.time() - t0 < settle and any("shell-snapshots" not in " ".join(cmdline(c)) for c in out):
        time.sleep(0.1); now = shells(pid); out = [c for c in now if c in out or "shell-snapshots" in " ".join(cmdline(c))]
    return out
def relaunch_args(pid, name):
    """original arguments minus earlier resume/continue/fork flags, with the CURRENT name; None + why if unknown"""
    argv = cmdline(pid)[1:]; out = []; i = 0; named = False
    if argv[:1] == ["attach"]: return None, "an attach client carries no launch arguments"
    while i < len(argv):
        a = argv[i]; f, eq, v = a.partition("=")
        if f in DROP:                                         # its value (a uuid or a transcript path) goes too
            if DROP[f] and not eq and i + 1 < len(argv) and not argv[i + 1].startswith("-"): i += 1
            i += 1; continue
        if f not in FLAGS: return None, f"argument {a!r} is not one the board knows how to carry over"
        if FLAGS[f] and not eq:
            if i + 1 >= len(argv): return None, f"{a} has no value"
            v = argv[i + 1]; i += 1
        if f in ("--name", "-n"): v = name or v; named = True  # /rename since launch: keep the current name
        out += [f, v] if FLAGS[f] else [f]
        i += 1
    if name and not named: out += ["--name", name]
    return out, ""
def bg_engine(job):
    """the live background session (kind bg) that runs job <job>, or None. <job> may also be what a `claude attach`
    was given instead of the id: the session id, or the name or a unique part of it (#50)"""
    live = []
    for f in glob.glob(f"{SESS}/*.json"):
        try: d = json.load(open(f))
        except Exception: continue
        if alive(d.get("pid")): live.append(d)
    for d in live:
        if job in (d.get("jobId"), d.get("sessionId")): return d
    hit = [d for d in live if d.get("kind") == "bg" and job.lower() in (d.get("name") or "").lower()]
    return hit[0] if len(hit) == 1 else None
def attach_job(pid):
    a = cmdline(pid)
    return a[2] if len(a) >= 3 and a[1] == "attach" else None
def umask_of(pid):
    try: return re.search(r"Umask:\s*(\d+)", open(f"/proc/{pid}/status").read()).group(1)
    except Exception: return "0022"

def check(pid, target, ws):
    """{ok, reason, version, latest, deleted, scope, chain, ...}: ok=True only when a restart would go ahead.
    pid is the claude process in the pane. Usually it holds the conversation itself. In a background chain (#38) it
    is only the frontend: a parked session (parkedJobId) or a `claude attach <job>` client, and the conversation
    lives in the background session that runs that job (the engine, kind bg, no pane). The engine's build is the
    one that matters there; the restart stops it (`claude stop`, which keeps the conversation), lets the frontend
    go, and resumes the conversation in the pane as an ordinary session."""
    r = {"ok": False, "scope": ALLOWED_WS is None or ws in ALLOWED_WS, "latest": latest(), "chain": None}
    def no(why): r["reason"] = why; return r
    if not alive(pid):
        r.update(version=None, deleted=False); return no("the session's process is gone")
    front = _sess(pid); job = (front or {}).get("parkedJobId") or (attach_job(pid) if not front else None)
    eng = bg_engine(job) if job else None
    hold = eng or front                                   # the session that holds the conversation
    v, gone = build_of(hold["pid"] if hold else pid); r.update(version=v, deleted=gone, chain=job)
    if not r["scope"]: return no(f"restart is only enabled in {', '.join(sorted(ALLOWED_WS or ()))} for now")
    if not r["latest"]: return no(f"cannot tell the installed build ({CLAUDE})")
    if job and not eng: return no(f"its background job {job} has no live session; use session-doctor")
    if not hold: return no(f"no ~/.claude/sessions/{pid}.json")
    if v == r["latest"] and not FORCE: return no(f"already on {v}")
    if eng:
        if eng.get("kind") != "bg": return no(f"job {job} is held by a {eng.get('kind')} session, not a background one")
    else:
        if front.get("kind") not in (None, "interactive"): return no(f"not an interactive session ({front.get('kind')})")
        if front.get("jobId"): return no("this is a background session without a frontend; use session-doctor")
    if hold.get("status") != "idle": return no({"shell": "a background shell job is running"}.get(hold.get("status"), f"session is {hold.get('status')}") + "; wait until it is idle")
    pane = pane_of(target)
    if not pane: return no("no tmux pane")
    pi = pane_info(pane)
    if not pi or pi["dead"]: return no(f"tmux pane {pane} not found")
    if pi["in_mode"]: return no("the pane is in tmux copy mode; press q in it first")
    pp = pi["pid"]
    if pp != pid:
        if ppid(pid) != pp: return no("the session is not directly under its pane's shell")
        if own_children(pp) != [pid]: return no("the pane's shell runs something else besides this session")
    if busy_children(hold["pid"]) or (eng and busy_children(pid)): return no("a tool shell or background job of this session is still running")
    box = input_box(pane)
    if box is None: return no("cannot find the input box on screen (a dialog or menu open?)")
    if box: return no("the input box is not empty (a draft would be lost)")
    sid = hold.get("sessionId"); p = transcript(sid) if sid else None
    if not p: return no(f"transcript of {sid} not found (or more than one)")
    chain, bg = scan(p)
    if chain: return no("transcript has a continued-in chain: use session-doctor")
    if bg: return no(f"background task(s) {', '.join(bg[:3])} started in this conversation have not reported back")
    if holders(sid, hold["pid"]): return no(f"conversation {sid[:8]} is also held by pid {holders(sid, hold['pid'])}")
    name = hold.get("name") or (front or {}).get("name"); note = ""
    args, why = relaunch_args(pid if front else hold["pid"], name)
    if args is None and eng and not front:                # attach client on a daemon spare: no launch line to copy
        args, note = (["--name", name] if name else []), "launch arguments unknown (background spare): resumed with --name only"
    if args is None: return no(why)
    r.update(ok=True, reason="", sid=sid, pane=pane, panepid=pp, cwd=hold.get("cwd"), transcript=p,
             name=name, args=args, args_note=note, engine=eng and eng["pid"])
    return r

# ---- jobs: one file each, written atomically; the page polls them through the server
def job_path(jid): return f"{JOBS}/{jid}.json"
def job_read(jid):
    try: return json.load(open(job_path(jid)))
    except Exception: return None
def job_write(j):
    os.makedirs(JOBS, exist_ok=True); t = job_path(j["jid"]) + ".tmp"
    with open(t, "w") as f: json.dump(j, f, ensure_ascii=False)
    os.replace(t, job_path(j["jid"]))
def recent_jobs(age=RECENT):
    out = []
    for f in glob.glob(f"{JOBS}/*.json"):
        try:
            if time.time() - os.path.getmtime(f) < age or not json.load(open(f)).get("done"): out.append(json.load(open(f)))
        except Exception: pass
    return sorted(out, key=lambda j: j.get("started", 0))
def prune(state=None, keep=KEEP_COPIES, days=KEEP_DAYS, now=None):
    """drop old restart copies (#120). A restart leaves <sid>.<stamp>.jsonl (the transcript as it was before the
    relaunch: a safety copy in case --resume fails) and launch-<sid>.<stamp>.sh (the pane's launch script, also the
    by-hand resume line in the job's report, which the page shows for RECENT s). Both matter only around their own
    restart, so a restart (sid + stamp, both files together) is kept when it is among the `keep` newest or younger
    than `days`; the rest is removed. Only regular files named like a copy, directly in `state`, are touched: jobs/,
    restart.lock and anything else stay. Returns [(path, bytes)] removed; a missing or empty folder removes nothing."""
    state = state or STATE; now = time.time() if now is None else now
    try: names = os.listdir(state)
    except FileNotFoundError: return []
    runs = {}
    for n in names:
        m = COPY.match(n); p = os.path.join(state, n)
        if m and os.path.isfile(p) and not os.path.islink(p): runs.setdefault((m[2], m[1]), []).append(p)
    def stamp(k):
        try: return time.mktime(time.strptime(k[0], "%Y%m%d-%H%M%S"))
        except ValueError: return 0
    order = sorted(runs, reverse=True)                   # newest stamp first
    keepset = set(order[:keep]) | {k for k in runs if now - stamp(k) < days * 86400}
    gone = []
    for k in order:
        if k in keepset: continue
        for p in runs[k]:
            try: b = os.path.getsize(p); os.remove(p); gone.append((p, b))
            except OSError: pass
    return gone
def lock_free():
    os.makedirs(STATE, exist_ok=True)
    with open(f"{STATE}/restart.lock", "a") as f:
        try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB); fcntl.flock(f, fcntl.LOCK_UN); return True
        except OSError: return False
def start(pid, target, ws, linepid=None):
    """create the job file and launch the detached runner; returns jid. oldpid is the board line's pid, which the
    page follows; it differs from pid (the pane's process) when the line is a background session shown by attach"""
    jid = f"{pid}-{int(time.time() * 1000)}"
    job_write({"jid": jid, "target": target, "pane": pane_of(target), "oldpid": linepid or pid, "started": time.time(),
               "log": [], "done": False, "result": None})
    subprocess.Popen([sys.executable, os.path.abspath(__file__), "--job", jid, target, str(pid), ws], cwd=ROOT,
                     start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return jid

# ---- automatic restart (#197): every board line that has stayed restartable (check() ok: idle, empty input box, no tool
# shell or background task) for AUTO_QUIET without a break is restarted by itself, whether or not a board window shows
# it. Run once per collector round (csb-refresh, every 30 s: no timer of its own); a gap longer than AUTO_GAP between
# two rounds starts the count again, so the quiet time is always seen, never assumed. At most one restart is started
# per round and none while another runs; one automatic try per process (a failure stays for the user, never retried).
# CSB_AUTO_RESTART=0 turns it off.
AUTO_QUIET, AUTO_GAP, AUTO_BACKOFF = 120, 90, 300   # a refused line is checked again after AUTO_BACKOFF, not every round
AUTO_FILE = f"{STATE}/auto.json"
def auto_load():
    try:
        with open(AUTO_FILE) as f: return json.load(f)
    except Exception: return {}
def auto_sweep(workspaces, now=None, checker=None, starter=None):
    """one round over board.json's workspaces; returns the jid started, or None. checker/starter: tests only"""
    if os.environ.get("CSB_AUTO_RESTART") == "0": return None
    now = time.time() if now is None else now; checker = checker or check; starter = starter or start
    os.makedirs(STATE, exist_ok=True)
    with open(f"{STATE}/auto.lock", "a") as lk:
        try: fcntl.flock(lk, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: return None                       # an extra collector round (#162) is sweeping: skip this one
        lat = latest()
        if not lat: return None
        old, new, started = auto_load(), {}, None
        running = not lock_free() or any(not j.get("done") for j in recent_jobs())
        for ws, w in workspaces.items():
            for l in w.get("lines", []):
                pid, target = l.get("pid"), l.get("target")
                k = str(pid); st = old.get(k)
                if st and st.get("tried"): new[k] = st; continue   # kept while the process lives: never a second try
                if not pid or not target or l.get("status") != "idle": continue
                if not l.get("front") and build_of(pid)[0] == lat: continue   # cheap: already on the installed build
                if st and "no" in st and now - st["no"] < AUTO_BACKOFF: new[k] = st; continue   # refused lately: no tmux / transcript read this round
                fp = l.get("front") or pid
                try: c = checker(fp, target, ws)
                except Exception: continue                # a session that changed under the check: next round
                if not c.get("ok"): new[k] = {"no": now}; continue
                if not st or "last" not in st or now - st["last"] > AUTO_GAP: st = {"since": now, "last": now, "tried": False}
                else: st = {**st, "last": now}
                new[k] = st
                if started is None and not running and now - st["since"] >= AUTO_QUIET:
                    st["tried"] = True; started = starter(fp, target, ws, pid)
        t = AUTO_FILE + ".tmp"
        with open(t, "w") as f: json.dump(new, f); f.flush(); os.fsync(f.fileno())
        os.replace(t, AUTO_FILE)
        return started
def auto_left(pid, now=None):
    """seconds left before the automatic restart of this board line, or None when it is not counting"""
    if os.environ.get("CSB_AUTO_RESTART") == "0": return None
    now = time.time() if now is None else now; st = auto_load().get(str(pid))
    if not st or st.get("tried") or "last" not in st or now - st["last"] > AUTO_GAP: return None
    return max(0, int(AUTO_QUIET - (now - st["since"])))

GUARD_ALLOW = {**os.environ, "TMUX_GUARD_ALLOW": "1"}   # the one destructive tmux call the board makes, let through tmux-guard (#94)
CLEAN = {k: v for k, v in os.environ.items() if not (k.startswith("CLAUDE") or k == "CLAUDECODE")}
def type_exit(pane, pid, holder, log):
    """type /exit into the pane's Claude Code, check it landed in an empty box of an idle session, press Enter and
    wait for pid to exit by itself; returns an error string or None. Nothing is ever killed."""
    if input_box(pane) != "": return "the input box is not empty"
    _sh(*TMUX, "send-keys", "-t", pane, "-l", "/exit"); t0 = time.time()
    while True:                         # ~3 s for the box to show it (+ up to 2 s settle); any other change takes it back
        time.sleep(0.2)
        busy = busy_children(holder); s = _sess(holder) or {}; box = input_box(pane)   # box last: read just before Enter
        if busy: why = f"a tool shell started (pid {busy[0]})"
        elif s and s.get("status") != "idle": why = f"the session became {s.get('status')}"
        elif box == "/exit": break
        elif (box is None or "/exit".startswith(box)) and time.time() - t0 < 3: continue
        else: why = "the input box is off screen (a dialog or menu?)" if box is None else f"the input box reads {box!r}"
        _sh(*TMUX, "send-keys", "-t", pane, "C-u")                         # take back only what we typed
        return f"the session changed while /exit was being typed ({why}); /exit was taken back"
    _sh(*TMUX, "send-keys", "-t", pane, "Enter"); log("typed /exit; waiting for it to exit by itself")
    t0 = time.time()
    while alive(pid) and time.time() - t0 < EXIT_WAIT: time.sleep(0.5)
    if alive(pid): return f"pid {pid} has not exited after {EXIT_WAIT // 60} min; it was NOT killed and is still running"
    log(f"exited after {time.time() - t0:.0f} s"); return None

# ctrl+z (#94, #174). Claude Code's own ctrl+z handler puts the terminal back in cooked mode and waits for SIGCONT; with
# TSTP ignored it is never stopped, so nothing would wake it. Until #174 a loop in the launch script woke it every second
# (~4 new processes per second per line, for good). Now the key never reaches claude: the tmux root binding from the
# skill's reference/tmux-ctrl-z.conf (sourced by ~/.tmux.conf) swallows ctrl+z in a pane whose foreground is claude or
# whose pane option @cs_claude is set, and passes it through everywhere else. The launch script sets @cs_claude before
# claude starts and clears it when claude exits, by exec'ing the skill's line-hold (the one copy of that code, B228) or,
# when no line-hold of that kind is installed, with line-hold's own two tmux calls inline. Nothing runs while claude runs.
SKILL = os.environ.get("CS_SKILL_ROOT") or f"{H}/.claude/skills/controller-staff"   # same rule as actions.skill_root()
LINE_HOLD = (f"{SKILL}/releases/current/bin/line-hold", f"{SKILL}/reference/bin/line-hold")   # released first, then live
def launch_script(name, sid, stamp, um, cwd, cmd):
    """the script the pane is respawned with. Job control is ignored before claude starts (ignored signals survive
    exec), so a stray ctrl+z cannot stop the line even without the tmux binding. With a line-hold that marks the pane
    (v4.75+; checked when the script runs, by one grep, so an older one with its own polling watcher is never used)
    the script execs it: line-hold marks the pane, runs claude, unmarks it, and holds the pane with a notice and the
    resume command (latest session id, so it follows /clear). Without one, the same steps run inline. Either way a
    stray ctrl+d / ctrl+c / exit after claude exits cannot close the pane (#94); the pane keeps remain-on-exit for
    good, set before /exit. Only the controller ends a line."""
    tm = 'command tmux -S "${TMUX%%,*}" set-option -p'      # line-hold's _mark_on / _mark_off, with tmux from PATH
    return (f"# restart of {' '.join(name.split())} ({sid}) on {stamp}, by controller-staff-board restart.py (#36, #38, #94, #174)\n"
            f"umask {um}\nunset CLAUDECODE $(compgen -v CLAUDE_)\ntrap '' TSTP TTIN TTOU\n"
            f"cd {shlex.quote(cwd)} || exit 1\n"
            f"for h in {' '.join(shlex.quote(p) for p in LINE_HOLD)}; do\n"
            f"  [ -x \"$h\" ] && grep -qs @cs_claude \"$h\" && exec \"$h\" {cmd}\ndone\n"
            "# no line-hold that marks the pane (skill missing, or older than v4.75): the same steps inline\n"
            "on=; [ -n \"${TMUX:-}\" ] && [ -n \"${TMUX_PANE:-}\" ] && on=1\n"
            f"[ $on ] && {tm} -t \"$TMUX_PANE\" @cs_claude 1 2>/dev/null\n{cmd}\n"
            f"[ $on ] && {tm} -u -t \"$TMUX_PANE\" @cs_claude 2>/dev/null; trap '' INT QUIT\n"
            f"printf '\\n[%s] line exited; the controller resumes it:\\n  %s\\n' \"$(date '+%F %T')\" {shlex.quote(f'cd {shlex.quote(cwd)} && {cmd}')}\n"
            "while :; do read -r _ || sleep 3600; done\n")

def run(j, pid, target, ws):
    """the restart itself; j is the job dict (log/result written back to its file as it goes)"""
    def log(m): j["log"].append(m); job_write(j)
    c = check(pid, target, ws)
    if not c["ok"]: return {"ok": False, "error": c["reason"] + " — nothing was changed"}
    pane, sid, cwd, J, pp, eng, job = c["pane"], c["sid"], c["cwd"], c["transcript"], c["panepid"], c["engine"], c["chain"]
    holder = eng or pid; old, um = c["version"], umask_of(pid)
    cmd = shlex.quote(CLAUDE) + " " + " ".join(shlex.quote(a) for a in c["args"] + ["--resume", sid])
    os.makedirs(STATE, exist_ok=True); stamp = time.strftime("%Y%m%d-%H%M%S")
    L = f"{STATE}/launch-{sid}.{stamp}.sh"
    with open(L, "w") as f: f.write(launch_script(c["name"], sid, stamp, um, cwd, cmd))
    manual = f"to resume by hand, in pane {pane} (or any terminal): bash {L}   — i.e. cd {shlex.quote(cwd)} && {cmd}"
    j.update(sid=sid, name=c["name"], resume=manual)
    log(f"{c['name']} · pid {holder} · {sid} · {old} → {c['latest']}" + (f" · background job {job}, frontend pid {pid}" if eng else ""))
    if c.get("args_note"): log(c["args_note"])
    try:                                                              # the new copy is written; trim the old ones (#120)
        g = prune()
        if g: log(f"removed {len(g)} old restart files ({sum(b for _, b in g) / 1e6:.0f} MB; kept the {KEEP_COPIES} newest restarts and the last {KEEP_DAYS} days)")
    except Exception as e: log(f"pruning old restart copies failed: {e} (the restart goes on)")
    _sh(*TMUX, "set", "-p", "-t", pane, "remain-on-exit", "on")      # a pane whose process is claude itself must not close
    released = False                                                  # the conversation is no longer held by a process
    try:
        if input_box(pane) != "": return {"ok": False, "error": "the input box changed just before the restart — nothing was changed"}
        if eng:
            log(f"stopping background job {job} (claude stop: its conversation is kept)")
            r = _sh(CLAUDE, "stop", job, env=CLEAN, timeout=120)
            if r.returncode and alive(eng): return {"ok": False, "error": f"claude stop {job} failed: {(r.stderr or r.stdout).strip()[:300]} — nothing else was changed"}
            t0 = time.time()
            while alive(eng) and time.time() - t0 < EXIT_WAIT: time.sleep(0.5)
            if alive(eng): return {"ok": False, "error": f"background session {eng} has not stopped after {EXIT_WAIT // 60} min; it was NOT killed; look at `claude agents`"}
            released = True; log(f"background session stopped after {time.time() - t0:.0f} s")
            t0 = time.time()
            while alive(pid) and time.time() - t0 < 30: time.sleep(0.5)  # the frontend usually leaves with its job
            if alive(pid) and agent_view(pane):                     # a parked frontend falls back to its session list
                log("frontend is on its session list; quitting it (ctrl+c twice)")
                _sh(*TMUX, "send-keys", "-t", pane, "C-c"); time.sleep(0.7); _sh(*TMUX, "send-keys", "-t", pane, "C-c")
                t0 = time.time()
                while alive(pid) and time.time() - t0 < 30: time.sleep(0.5)
            if alive(pid):
                e = type_exit(pane, pid, pid, log)
                if e: return {"ok": False, "error": f"the background session was stopped (its conversation is safe on disk), but the pane's frontend did not close: {e}. Close it, then resume by hand"}
            log("frontend closed")
        else:
            e = type_exit(pane, pid, pid, log)
            if e: return {"ok": False, "error": e + " — nothing else was changed"}
            released = True
        B = f"{STATE}/{sid}.{stamp}.jsonl"; shutil.copy2(J, B); bsize = os.path.getsize(B)
        j["backup"] = B; log(f"transcript copied to {B}")
        r = _sh(*TMUX, "respawn-pane", "-k", "-t", pane, "-c", tmux_dir(cwd), f"bash {shlex.quote(L)}", env=GUARD_ALLOW)   # TMUX_GUARD_ALLOW
        if r.returncode: return {"ok": False, "backup": B, "error": f"respawning the pane failed: {r.stderr.strip()}"}
        log("relaunched in the same pane")
    except Exception as e:
        return {"ok": False, "backup": j.get("backup"), "error": f"{type(e).__name__}: {e}" + ("" if released else " (before the session exited)")}
    new = None; t0 = time.time()
    while time.time() - t0 < 90:
        hs = holders(sid, holder)
        if hs: new = hs[0]; break
        time.sleep(0.5)
    if not new: return {"ok": False, "backup": B, "error": f"no process holds {sid} 90 s after the relaunch; look at pane {pane}"}
    j["newpid"] = new; job_write(j)
    v, _ = build_of(new)
    with open(J, "rb") as a, open(B, "rb") as b: prefix = a.read(bsize) == b.read()
    pi = pane_info(pane) or {}; inpane = new == pi.get("pid") or ppid(new) == pi.get("pid")
    ok = v == c["latest"] and prefix and inpane
    log(f"pid {new} · {v} · same conversation {sid[:8]} · old transcript is a prefix: {prefix} · in pane {pane}: {inpane}")
    back = f"{H}/.local/share/claude/versions/{old}"
    res = {"ok": ok, "newpid": new, "version": v, "backup": B,
           "rollback": (cmd.replace(shlex.quote(CLAUDE), shlex.quote(back), 1) if os.path.exists(back) else None)}
    if not ok: res["error"] = "verification failed (see log)"
    return res

def runner(jid, target, pid, ws):
    j = job_read(jid) or {"jid": jid, "target": target, "pane": pane_of(target), "oldpid": pid, "started": time.time(), "log": []}
    os.makedirs(STATE, exist_ok=True)
    with open(f"{STATE}/restart.lock", "a") as lk:
        try: fcntl.flock(lk, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: res = {"ok": False, "error": "another restart is running — nothing was changed"}
        else:
            try: res = run(j, pid, target, ws)
            except Exception as e: res = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    if not res.get("ok") and j.get("resume") and not alive(pid):     # the session is not running: say how to get it back
        res["resume"] = j["resume"]
    j.update(result=res, done=True, finished=time.time()); job_write(j)
    try: _sh(sys.executable, "csb/collector.py", cwd=ROOT, timeout=30)   # new pid in board.json now, not in 30 s
    except Exception: pass

if __name__ == "__main__":
    if sys.argv[1] == "--dry-run":                                   # print the launch script a restart would use; touches nothing
        sid = sys.argv[2]; cwd = sys.argv[3] if len(sys.argv) > 3 else os.getcwd()
        print(launch_script("dry-run", sid, time.strftime("%Y%m%d-%H%M%S"), "0022", cwd,
                            shlex.quote(CLAUDE) + " --resume " + shlex.quote(sid)), end=""); sys.exit()
    if sys.argv[1] == "--prune":                                     # apply the retention rule once (#120); --dry-run lists only
        if "--dry-run" in sys.argv[2:]:
            import unittest.mock as _m
            with _m.patch("os.remove"): g = prune()
        else: g = prune()
        for p, b in g: print(f"{b:>12}  {p}")
        print(f"{'would remove' if '--dry-run' in sys.argv[2:] else 'removed'} {len(g)} files, {sum(b for _, b in g) / 1e6:.0f} MB"); sys.exit()
    if sys.argv[1] == "--job": runner(sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5]); sys.exit()
    pid = int(sys.argv[1]); b = json.load(open(os.path.join(ROOT, "board.json")))
    hit = [(k, l) for k, w in b["workspaces"].items() for l in w["lines"] if pid in (l.get("pid"), l.get("front"))]
    if not hit: sys.exit(f"pid {pid} is not a board line")
    ws, line = hit[0]
    print(json.dumps(check(line.get("front") or line["pid"], line.get("target"), ws), indent=1, ensure_ascii=False))

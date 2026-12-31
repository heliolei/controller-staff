"""Workflow actions the board may start (#157). The board is one more caller of the controller-staff scripts: it asks
the workspace's own script and shows what the script answers, word for word; no rule is written a second time here.

M1 holds dry runs only. A verb names a tool; the argv is always [tool, <pid>, "--dry-run"], built here as a list and
never through a shell, so nothing in a request can become a switch: a request is exactly {ws, pid, verb}, the pid is
digits only, and "--dry-run" is added by this file. The tool is the workspace's pinned one, <root>/_beacons/bin/<tool>
(the release that workspace was upgraded to), never the development head; a workspace without it gets a sentence, no
fallback. Nothing with a write is in that table: accept, clear, close and dispatch come later, each with its own smoke.

#159 adds the two actions a new user needs, the first ones that write: create-workspace and start-controller (SETUP).
Neither takes a path from the page. The folder is chosen in the host's native folder dialog; the host's main process
hands the path to /api/pick with a token the page never sees and gets a ticket back; a request is {verb, pick} plus one
flag. create-workspace runs the skill's own `promote --json` (a preview without the flag, `--apply` with it, and only
after a preview of the same ticket); start-controller runs the skill's own start-controller (a tmux session in that
folder, `claude` in it, then `/boot`) and types nothing itself. What promote refuses, promote says; the few refusals written here (the home
directory, /, ~/.claude, a folder that is a workspace already, a folder of another user) come before any script runs.

#160 adds install-skills: the workflow skills that came with this app (a read-only copy of the distribution repo:
its install.sh and payload) are installed into ~/.claude by that install.sh, after its own --dry-run was shown. A
request is exactly {verb} plus `apply`; no path and no option comes from the page, and nothing is fetched from the
network. It only ever fills an empty place: with ~/.claude/skills/controller-staff there already (any version, and a
development copy above all), with ~/.claude not writable, or with a plan that would replace a file, nothing runs.
"""
import hashlib, json, os, re, secrets, shlex, shutil, signal, subprocess, sys, tempfile, threading, time
from tmuxsock import tmux_dir

VERBS={"check-clear":"line-clear","check-close":"line-close"}   # verb -> tool
FIELDS={"ws","pid","verb"}
TIMEOUT=10     # s; a dry run takes well under a second, a hung tmux server must not hold a request thread for good
KEEP=12        # lines of the script's own output handed to the page
WIDTH=400      # characters kept of one line
_lock=threading.Lock()

class Refused(Exception):
    """the request never reached a script; .code is the HTTP status"""
    def __init__(self, code, msg): super().__init__(msg); self.code=code

def parse(req):
    """(ws, pid, verb) of a request body, or Refused(400). Unknown fields are refused, not ignored: a caller that sends
    {"force": true} must learn that it changes nothing."""
    if not isinstance(req,dict): raise Refused(400,"body must be a JSON object")
    extra=sorted(set(req)-FIELDS)
    if extra: raise Refused(400,"unknown field: "+", ".join(str(k)[:40] for k in extra))
    verb,ws,pid=req.get("verb"),req.get("ws"),req.get("pid")
    if not isinstance(verb,str) or verb not in VERBS: raise Refused(400,"unknown verb")
    if not isinstance(ws,str) or not ws: raise Refused(400,"no workspace")
    if isinstance(pid,int) and not isinstance(pid,bool): pid=str(pid)
    if not isinstance(pid,str) or not re.fullmatch(r"[1-9][0-9]{0,9}",pid): raise Refused(400,"pid must be digits only")
    return ws,pid,verb

def tool_path(root, tool):
    p=os.path.join(root,"_beacons","bin",tool)
    return p if os.path.isfile(p) and os.access(p,os.X_OK) else None

def collector_pin(root):
    import collector
    return collector.pinned_to(root)
def skill_cmd(root, tool):
    """#220: [argv prefix] for a Sleep / Wake tool: the workspace's own _beacons/bin/<tool>, or (a light workspace with
    no such link, not pinned) the skill's current release's with --root <root>; None when neither (collector.skill_tool)"""
    import collector
    return collector.skill_tool(root, tool)
def version_of(path):
    """the release a pinned tool belongs to (…/releases/v4.58/bin/line-clear -> v4.58), or None for a live link"""
    m=re.search(r"/releases/(v[0-9][^/]*)/",os.path.realpath(path))
    return m.group(1) if m else None

def with_local_bin(path):
    """#177: PATH with ~/.local/bin at its end when missing. The official Claude Code installer puts claude there, and a
    desktop session started before the install (or one whose profile never adds it) has no such entry: the start page
    said "not found" until the user logged out and in again. Added whether the folder exists yet or not."""
    lb=os.path.join(os.path.expanduser("~"),".local","bin"); parts=[p for p in (path or "").split(os.pathsep) if p]
    return os.pathsep.join(parts if lb in parts else parts+[lb])
def child_env(socket, registry=None):
    """the script's environment: ours without any CLAUDE* (a nested tool must not inherit a session's) and without the
    scripts' own test overrides; the tmux socket is the one the board itself uses. `registry` is for tests."""
    env={k:v for k,v in os.environ.items() if not k.startswith("CLAUDE") and k not in ("LINE_CLEAR_ASSIGN","LINE_CLOSE_ASSIGN","LINE_SLEEP_REG","LINE_SLEEP_NOW")}
    env["CS_TMUX_SOCKET"]=socket
    env["PATH"]=with_local_bin(env.get("PATH"))
    if registry: env["LINE_CLEAR_REG"]=env["LINE_CLOSE_REG"]=registry
    return env

def run(root, pid, verb, env, timeout=TIMEOUT):
    """run the workspace's tool as a dry run and hand back its exit code and its last lines as written.
    {ran: False, reason} when there was nothing to run or it did not finish; Refused(409) while another one runs."""
    tool=VERBS[verb]; path=tool_path(root,tool)
    if not path: return {"ran":False,"verb":verb,"tool":tool,"reason":f"this workspace has no _beacons/bin/{tool}: its controller-staff version does not carry it"}
    if not _lock.acquire(blocking=False): raise Refused(409,"another check is running")
    try:
        try: p=subprocess.Popen([path,pid,"--dry-run"],cwd=root,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,start_new_session=True)
        except OSError as e: return {"ran":False,"verb":verb,"tool":tool,"reason":f"{tool} could not be started: {type(e).__name__}"}
        try: out,_=p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            try: os.killpg(p.pid,signal.SIGKILL)      # its own process group (start_new_session): the script and what it started
            except OSError: pass
            p.communicate()
            return {"ran":False,"verb":verb,"tool":tool,"version":version_of(path),"reason":f"{tool} did not answer within {timeout:g} s and was stopped"}
    finally: _lock.release()
    lines=[l[:WIDTH] for l in out.decode("utf-8","replace").splitlines() if l.strip()]
    return {"ran":True,"verb":verb,"tool":tool,"version":version_of(path),"rc":p.returncode,"lines":lines[-KEEP:],"cut":max(0,len(lines)-KEEP)}

def new_token(directory, port, name="act-token"):
    """a fresh token for this server run, also left in <directory>/act-token-<port> (0600, in the user's runtime
    directory) for the board's own window to read: the Electron main process hands it to the page through preload.
    It keeps a web page and a casual `curl` out; a process of the same user can read the file, so the real gates
    stay the scripts' own. Written atomically (CLAUDE.md rule 2)."""
    tok=secrets.token_urlsafe(32)
    os.makedirs(directory,mode=0o700,exist_ok=True)
    path=os.path.join(directory,f"{name}-{port}"); tmp=f"{path}.{os.getpid()}"
    fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
    with os.fdopen(fd,"w") as f: f.write(tok); f.flush(); os.fsync(f.fileno())
    os.replace(tmp,path)
    return tok

# ---- #159: create a workspace, start its controller -------------------------------------------------------------
SETUP={"create-workspace":"apply","start-controller":"trust"}   # verb -> its one optional flag (true or absent)
PICK_TTL=900      # s a folder choice stays good
PICK_MAX=16
WAIT=25           # s start-controller waits for Claude Code's prompt before it answers "not yet"
_picks={}         # ticket -> {path, ts, state, name}; state: picked -> planned -> created -> starting -> started

def skill_root(): return os.environ.get("CS_SKILL_ROOT") or os.path.expanduser("~/.claude/skills/controller-staff")
def promote_tool():
    """the skill's promote, the current release's only (never the development head's: an unreleased script is not
    what the user's workspaces run); None when the skill is not installed or its release speaks no --json (< v4.60)"""
    p=os.path.join(skill_root(),"releases","current","bin","promote")
    try:
        with open(p,encoding="utf-8",errors="replace") as f:
            if os.access(p,os.X_OK) and "--json" in f.read(): return p
    except OSError: pass        # not installed: the caller says so in a sentence
    return None
def registered():
    """how many registered workspaces still have their folder: the start page shows only when this is 0"""
    try:
        with open(os.path.join(skill_root(),"releases","instances.tsv"),encoding="utf-8") as f:
            return sum(1 for l in f if "\t" in l and os.path.isdir(l.rstrip("\n").split("\t")[1]))
    except OSError: return 0

def refuse_dir(path):
    """why this folder cannot become a workspace, or None. Only what must hold before any script runs; the rest
    (blanks in the path, a name the registry cannot take, a workspace above it, ...) is promote's to say."""
    if not isinstance(path,str) or not os.path.isabs(path) or "\0" in path or len(path)>1024: return "not an absolute path"
    real=os.path.realpath(path); home=os.path.realpath(os.path.expanduser("~")); conf=os.path.join(home,".claude")
    if not os.path.isdir(real): return "this is not a folder"
    if real=="/": return "the root of the file system cannot be a workspace"
    if real==home: return "your home folder itself cannot be a workspace; choose or create a folder inside it"
    if (home+os.sep).startswith(real+os.sep): return "this folder contains your home folder; choose a folder inside your home"
    if real==conf or real.startswith(conf+os.sep): return "~/.claude holds Claude Code's own files and cannot be a workspace"
    if os.path.lexists(os.path.join(real,"_beacons")): return "this folder is a workspace already (it has _beacons/)"
    try:
        if os.stat(real).st_uid!=os.getuid(): return "this folder belongs to another user"
    except OSError as e: return f"this folder cannot be read ({type(e).__name__})"
    return None

def pick(path):
    """the host's main process registers the folder the user chose in its native dialog: {pick, path}, or {refused}"""
    why=refuse_dir(path)
    if why: return {"refused":why,"path":path if isinstance(path,str) else ""}
    now=time.time()
    for k in [k for k,v in _picks.items() if now-v["ts"]>PICK_TTL]: _picks.pop(k,None)
    while len(_picks)>=PICK_MAX: _picks.pop(min(_picks,key=lambda k:_picks[k]["ts"]),None)
    k=secrets.token_urlsafe(16); _picks[k]={"path":os.path.realpath(path),"ts":now,"state":"picked","name":None}
    return {"pick":k,"path":_picks[k]["path"]}

def parse_setup(req):
    """(verb, ticket, flag) of a #159 request body, or Refused. Exactly {verb, pick} plus the verb's own flag, which is
    true or absent; a path, a name or a command in the body is an unknown field."""
    if not isinstance(req,dict): raise Refused(400,"body must be a JSON object")
    verb=req.get("verb")
    if not isinstance(verb,str) or verb not in SETUP: raise Refused(400,"unknown verb")
    flag=SETUP[verb]; extra=sorted(set(req)-{"verb","pick",flag})
    if extra: raise Refused(400,"unknown field: "+", ".join(str(k)[:40] for k in extra))
    k=req.get("pick")
    if not isinstance(k,str) or not re.fullmatch(r"[A-Za-z0-9_-]{16,64}",k): raise Refused(400,"no folder choice")
    if flag in req and req[flag] is not True: raise Refused(400,f"{flag} must be true or absent")
    t=_picks.get(k)
    if not t or time.time()-t["ts"]>PICK_TTL: raise Refused(404,"this folder choice has expired; choose the folder again")
    return verb,k,flag in req

def tmux_up(socket):
    """True when a tmux server answers on `socket` (a connect, no tmux call)"""
    import socket as so
    s=so.socket(so.AF_UNIX,so.SOCK_STREAM)
    try: s.connect(socket); return True
    except OSError: return False
    finally: s.close()
def own_scope(argv, socket, env):
    """#231: argv, run in a systemd scope of its own when it may start the tmux server on `socket`. The board's
    actions run inside csb-server.service; a tmux server they start (the first one on a fresh machine) would stay in
    that unit's cgroup, and `systemctl --user stop csb-*` (board down, the top-bar Restart, the package's prerm on
    upgrade) would end every session with it. In a transient scope (`systemd-run --scope`: the command runs in place,
    same pid, stdio and exit code) the server it forks stays in the scope, which lives as long as the server and is
    named outside csb-*. Unchanged when a server is up already (it only talks to it), or with no user manager to ask."""
    if not socket or tmux_up(socket): return argv
    sr=shutil.which("systemd-run",path=env.get("PATH")); rt=env.get("XDG_RUNTIME_DIR")
    if not sr or not rt or not os.path.exists(os.path.join(rt,"systemd","private")): return argv
    return [sr,"--user","--scope","--quiet","--collect",f"--unit=tmux-board-{time.time_ns()}",
            "--description=tmux server started by Controller-Staff Board","--",*argv]

def _script(argv, cwd, env, timeout):
    """(rc, stdout) of one script in its own process group, or (None, why)"""
    try: p=subprocess.Popen(argv,cwd=cwd,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,start_new_session=True)
    except OSError as e: return None,f"could not be started: {type(e).__name__}"
    try: out,_=p.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        try: os.killpg(p.pid,signal.SIGKILL)
        except OSError: pass
        p.communicate(); return None,f"did not answer within {timeout:g} s and was stopped"
    return p.returncode,out.decode("utf-8","replace")

def create(k, apply, env, timeout=60):
    """create-workspace: promote's preview of the chosen folder, or (apply) the real run after a preview. The answer is
    promote's own JSON, trimmed to what the page shows; its `reason` is the script's sentence as written."""
    verb="create-workspace"; t=_picks[k]
    if t["state"] not in ("picked","planned"): raise Refused(409,"this workspace was created already")
    if apply and t["state"]!="planned": raise Refused(409,"preview first: nothing is created before you have seen what will be")
    why=refuse_dir(t["path"])          # again: the folder may have changed since it was chosen
    if why: return {"ran":False,"verb":verb,"reason":why}
    tool=promote_tool()
    if not tool: return {"ran":False,"verb":verb,"reason":"the controller-staff skill (its promote script) is not installed"}
    if not _lock.acquire(blocking=False): raise Refused(409,"another action is running")
    try:
        if apply: t["state"]="creating"     # a second click finds no "planned" ticket, whatever this run ends in
        rc,out=_script([tool,"--json",*(["--apply"] if apply else []),t["path"]],t["path"],env,timeout)
    finally: _lock.release()
    try: j=json.loads(out) if rc is not None else None
    except ValueError: j=None
    if not isinstance(j,dict):
        if apply: t["state"]="picked"
        return {"ran":False,"verb":verb,"reason":"promote "+(out if rc is None else f"answered no JSON (exit {rc})")}
    ok=bool(j.get("ok")) and rc==0
    t["state"]=("created" if apply else "planned") if ok else "picked"; t["name"]=j.get("name") if ok else None
    return {"ran":True,"verb":verb,"apply":apply,"ok":ok,"rc":rc,"version":version_of(tool),
            **{f:j.get(f) for f in ("stage","reason","root","name","dirs","links","kept","settings","created","rolled_back","left")},
            "files":[f.get("path") for f in j.get("files") or [] if isinstance(f,dict)]}

def start_tool():
    """the skill's start-controller, the current release's only (never the development head's); None when the
    release has none (older than v4.60)"""
    p=os.path.join(skill_root(),"releases","current","bin","start-controller")
    return p if os.path.isfile(p) and os.access(p,os.X_OK) else None
# the script's refusals by its `code`, in the board's words; any other refusal is shown as the script wrote it
START_WHY={"no-tmux":"tmux is not installed: install it (for example `sudo apt install tmux`), then try again",
           "no-claude":"Claude Code (`claude`) is not on the PATH: install it and sign in, then try again",
           "name-taken":"a tmux session named '{tmux}' exists already and was not opened for this workspace; close or rename it, then try again",
           "trust-stuck":"the board could not move to Yes in Claude Code's trust question; answer it in a terminal (`tmux attach -t {tmux}`), then try again",
           "no-workspace":"the workspace's _beacons/ is gone",
           "tmux-failed":"tmux could not open the session or did not answer",
           "bad-name":"the workspace's folder name has a character that is not safe in a tmux session name (such as # ; $ or a leading -)"}

# #180: start-controller hands back only the last lines of the pane, so Claude Code's first-run screen lost its top (the
# welcome and "Choose the text style") and nothing said what it was. When the prompt has not come, the board reads the
# pane once more itself (one capture, no polling) and recognises the first run by Claude Code's own words; failing
# those, by `claude auth status` saying not signed in. Anything else stays the plain "has not shown its prompt yet".
SCREEN_MAX=60
FIRST_RUN=(("login",("Select login method","Paste code here","Claude account with subscription","Anthropic Console account")),
           ("setup",("Let's get started","Choose the text style")))
ANSI_RE=re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
def screen_of(sock, tn, env):
    """the pane of tmux session `tn` as it stands, non-blank lines from the top; [] when it cannot be read"""
    tm=shutil.which("tmux",path=env.get("PATH"))
    if not tm or not sock: return []
    try: r=subprocess.run([tm,"-S",sock,"capture-pane","-p","-t","="+tn+":"],env=env,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=5)
    except (OSError,subprocess.TimeoutExpired): return []
    if r.returncode!=0: return []
    return [ANSI_RE.sub("",l).rstrip()[:WIDTH] for l in r.stdout.splitlines() if l.strip()][:SCREEN_MAX]
def first_run_of(lines, env):
    """'login' (Claude Code asks to sign in), 'setup' (its first-run steps, sign-in comes after them) or None"""
    text="\n".join(lines)
    for kind,words in FIRST_RUN:
        if any(w in text for w in words): return kind
    c=shutil.which("claude",path=env.get("PATH"))
    if c:
        rc,o=_script([c,"auth","status"],None,env,15)
        try:
            if rc is not None and json.loads(o).get("loggedIn") is False: return "login"
        except (ValueError,AttributeError): pass
    return None
def attach_cmd(sock, tn):
    """the command that shows that session in a terminal; -S only when it is not the socket a bare tmux picks"""
    dflt=f"{os.environ.get('TMUX_TMPDIR') or '/tmp'}/tmux-{os.getuid()}/default"
    return "tmux "+("" if not sock or sock==dflt else "-S "+shlex.quote(sock)+" ")+"attach -t "+shlex.quote(tn)
def start(k, trust, env, wait=WAIT):
    """start-controller: the skill's own script does all of it (a tmux session named as the protocol says, `claude
    --name` in the workspace folder, `/boot` once the input box is drawn); the board passes the folder and the user's
    answer and types nothing itself. {stage: started} · {stage: trust, lines} when Claude Code asks whether to trust
    the folder (the script recognises the question and sends no key; the page shows it; a second request with
    trust: true passes --user-trusts, and the script presses Enter on the Yes line only) · {stage: waiting, lines}
    when the prompt has not come within `wait` s (asking again goes on waiting)."""
    verb="start-controller"; t=_picks[k]; name,root=t["name"],t["path"]
    if t["state"]=="started": raise Refused(409,"the controller was started already")
    if t["state"] not in ("created","starting") or not name: raise Refused(409,"create the workspace first")
    no=lambda why,**kw: {"ran":False,"verb":verb,"name":name,"reason":why,**kw}
    if not os.path.isdir(os.path.join(root,"_beacons")): return no(START_WHY["no-workspace"])
    g=signin_gate(env,"Start controller")
    if g: return no(g)
    tool=start_tool()
    if not tool: return no("the controller-staff skill has no start-controller script (it comes with v4.60); update the skill, then try again")
    if not _lock.acquire(blocking=False): raise Refused(409,"another action is running")
    try: rc,out=_script(own_scope([tool,"--json","--wait",f"{wait:g}",*(["--user-trusts"] if trust else []),root],env.get("CS_TMUX_SOCKET"),env),root,env,wait+60)
    finally: _lock.release()
    try: j=json.loads(out) if rc is not None else None
    except ValueError: j=None
    if not isinstance(j,dict): return no("start-controller "+(out if rc is None else f"answered no JSON (exit {rc})"))
    stage=j.get("stage"); lines=[str(l)[:WIDTH] for l in j.get("lines") or []][-KEEP:]
    if rc==0 and stage=="started":
        t["state"]="started"; refresh_soon(name)
        return {"ran":True,"verb":verb,"name":name,"stage":"started","session":j.get("name"),"tmux":j.get("tmux"),"sent":j.get("sent"),"version":version_of(tool)}
    if rc in (10,11) and stage in ("trust","waiting"):
        t["state"]="starting"
        if stage=="waiting":                  # #180: the whole screen from its top, and what it is when it is Claude Code's first run
            sock=env.get("CS_TMUX_SOCKET") or j.get("socket"); tn=j.get("tmux") or name
            full=screen_of(sock,tn,env)
            if full: lines=full
            return {"ran":True,"verb":verb,"name":name,"stage":stage,"lines":lines,"first_run":first_run_of(lines,env),"attach":attach_cmd(sock,tn)}
        return {"ran":True,"verb":verb,"name":name,"stage":stage,"lines":lines}
    why=START_WHY.get(j.get("code"))
    return no(why.format(tmux=j.get("tmux") or name) if why else str(j.get("reason") or f"start-controller exit {rc}")[:WIDTH],rc=rc)

# #162: a new workspace shows up with the collector's next round, up to 30 s after its controller started. Right after a
# start, run the collector here a few times (no timer: one short thread per start, done after the last try or once the
# workspace is in board.json). Its writes go to a per-process tmp file, so they never collide with the 30 s loop.
REFRESH_AT=(0,3,8)           # s after the start; Claude Code registers the session a moment after its prompt is drawn
_refreshing=threading.Lock()
HERE=os.path.dirname(os.path.abspath(__file__)); BOARD_JSON=os.path.join(os.path.dirname(HERE),"board.json")
def _board_has(name):
    try:
        with open(BOARD_JSON,encoding="utf-8") as f: return name in (json.load(f).get("workspaces") or {})
    except (OSError,ValueError,AttributeError): return False
def refresh_soon(name, at=REFRESH_AT, argv=None, until=None):
    """collect now (and twice more) until `name` is on the board (or `until()` holds); a second start while one runs
    adds nothing. `argv` is for tests. Returns the thread, or None when one is already running."""
    done=until or (lambda: _board_has(name))
    if not _refreshing.acquire(blocking=False): return None
    cmd=argv or [sys.executable,os.path.join(HERE,"collector.py")]
    env={k:v for k,v in os.environ.items() if not k.startswith("CLAUDE")}
    def go():
        try:
            t0=time.time()
            for s in at:
                time.sleep(max(0,t0+s-time.time()))
                _script(cmd,os.path.dirname(HERE),env,30)
                if done(): break
        finally: _refreshing.release()
    th=threading.Thread(target=go,name="csb-refresh-soon",daemon=True); th.start(); return th

# ---- #175: a one-off Claude Code session in a folder the user names --------------------------------------------------
# One button by "Other sessions": a name and a folder -> tmux session <name> in that folder with an empty `claude` in it.
# Unlike #159 the page names the folder itself (typed or pasted; "Choose…" only fills the box): nothing is written
# there, and Claude Code asks its own trust question for a new folder in the terminal the board switches to. claude is
# exec'd straight in the pane (no wrapper, no loop): ctrl+z is caught by the skill's tmux binding, which matches a pane
# whose current command is claude, and /exit ends the session and its tmux session with it, as the user expects of a
# one-off. Same permission mode as a session started by hand: no option is added. The last folder used is kept per
# machine in the board's own state file, never a path written in the code.
NS_NAME=re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,39}")   # a tmux session name and a --name: no '.', ':' or blank
NS_FIELDS={"verb","name","path"}
# A workspace's controller is named after its folder, which the user chose long before: an apostrophe, a blank, a dot or
# Chinese is as good a name as any (O'Brien-lab was refused here and slept for 19 days). What is refused is what a
# session name must not carry: '#' (tmux expands -s as a format, and `#(command)` in it runs), the shell's and tmux's own
# syntax (; $ ` " \ | < > * ? = …), control characters, and anything but a letter or a digit in front ('-' would be an
# option). The same rule is in the skill's start-controller (NAME_OK): change both.
WS_NAME=re.compile(r"[^\W_][\w\u0300-\u036f '’.,:+@&()-]{0,79}(?<! )")
def tmux_name(n): return re.sub(r"[.:]","_",n)      # what tmux makes of it: a session asked for as a.b is called a_b
def ns_state(): return os.environ.get("CSB_NEWSESS_STATE") or os.path.expanduser("~/.local/state/controller-staff-board/new-session.json")
def ns_defaults():
    """{dir, home}: the folder the dialog starts with (the last one used while it still exists, else the home folder)"""
    home=os.path.expanduser("~"); d=None
    try:
        with open(ns_state(),encoding="utf-8") as f: d=json.load(f).get("dir")
    except (OSError,ValueError,AttributeError): pass   # first use, or a broken file: the home folder
    return {"dir":d if isinstance(d,str) and os.path.isdir(d) else home,"home":home}
def _ns_remember(d):
    p=ns_state(); os.makedirs(os.path.dirname(p),exist_ok=True); fd,tmp=tempfile.mkstemp(dir=os.path.dirname(p),prefix=".new-session.")
    with os.fdopen(fd,"w",encoding="utf-8") as f: json.dump({"dir":d},f); f.flush(); os.fsync(f.fileno())
    os.replace(tmp,p)
def ns_workspace_of(real):
    """the workspace folder (one with _beacons/) that holds `real`, or None"""
    d=real
    while d and d!=os.sep:
        if os.path.isdir(os.path.join(d,"_beacons")): return d
        d=os.path.dirname(d)
    return None
def ns_refuse_dir(path):
    """(real folder, None) or (None, why): ~ is expanded; the folder must exist and be the user's own"""
    if not isinstance(path,str) or not path.strip() or "\0" in path or len(path)>1024: return None,"type a folder, or choose one"
    p=os.path.expanduser(path.strip())
    if not os.path.isabs(p): return None,"type the full path of the folder (starting with / or ~)"
    real=os.path.realpath(p); conf=claude_home()
    if not os.path.isdir(real): return None,"there is no folder "+p
    if real==conf or real.startswith(conf+os.sep): return None,"~/.claude holds Claude Code's own files; choose another folder"
    try:
        if os.stat(real).st_uid!=os.getuid(): return None,"this folder belongs to another user"
    except OSError as e: return None,f"this folder cannot be read ({type(e).__name__})"
    ws=ns_workspace_of(real)
    if ws: return None,f"this folder is inside the workspace {os.path.basename(ws)}; ask its controller for a line there instead"
    return real,None
def parse_newsess(req):
    """(name, path) of a #175 request, or Refused: exactly {verb, name, path}, two strings"""
    extra=sorted(set(req)-NS_FIELDS)
    if extra: raise Refused(400,"unknown field: "+", ".join(str(k)[:40] for k in extra))
    name,path=req.get("name"),req.get("path")
    if not isinstance(name,str) or not isinstance(path,str): raise Refused(400,"name and path must be strings")
    return name.strip(),path
def new_session(name, path, env, socket, timeout=TIMEOUT):
    """#175: tmux session `name` in folder `path`, `claude --name <name>` in it. {ran: True, name, target, dir} with
    the pane's target as board.json writes it, or {ran: False, field, reason} with the box the reason belongs to."""
    verb="new-session"; no=lambda field,why: {"ran":False,"verb":verb,"field":field,"reason":why}
    if not NS_NAME.fullmatch(name): return no("name","use 1–40 letters, digits, - or _ (starting with a letter or digit)")
    real,why=ns_refuse_dir(path)
    if why: return no("path",why)
    tm=shutil.which("tmux",path=env.get("PATH")); cl=shutil.which("claude",path=env.get("PATH"))
    if not tm: return no(None,START_WHY["no-tmux"])
    if not cl: return no(None,START_WHY["no-claude"])
    g=signin_gate(env,"+ New session")
    if g: return no(None,g)
    T=[tm,"-S",socket]
    run=lambda *a: subprocess.run([*T,*a],env=env,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=timeout)
    if not _lock.acquire(blocking=False): raise Refused(409,"another action is running")
    try:
        try:
            if run("has-session","-t","="+name).returncode==0: return no("name",f"a tmux session named {name} exists already; choose another name")
            inner="unset CLAUDECODE $(compgen -v CLAUDE_); exec "+shlex.quote(cl)+" --name "+shlex.quote(name)
            r=subprocess.run(own_scope([*T,"new-session","-d","-s",name,"-c",tmux_dir(real),"bash -c "+shlex.quote(inner)],socket,env),
                             env=env,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=timeout)     # #231
            if r.returncode!=0: return no(None,"tmux could not open the session: "+(r.stderr.strip() or f"exit {r.returncode}")[:WIDTH])
            t=run("display-message","-p","-t","="+name+":","#{session_name}:#{window_index}.#{pane_id}").stdout.strip()
        except subprocess.TimeoutExpired: return no(None,START_WHY["tmux-failed"])
    finally: _lock.release()
    kept=None
    try: _ns_remember(real)
    except OSError as e: kept=type(e).__name__     # only the next default is lost; the server logs it
    if t: refresh_soon(name,until=lambda: _board_has_target(t))
    return {"ran":True,"verb":verb,"name":name,"target":t or None,"dir":real,**({"not_remembered":kept} if kept else {})}
def _board_has_target(t):
    try:
        with open(BOARD_JSON,encoding="utf-8") as f: w=(json.load(f).get("workspaces") or {}).get("other") or {}
        return any(l.get("target")==t for l in w.get("lines") or [])
    except (OSError,ValueError,AttributeError): return False

def claude_home(): return os.path.join(os.path.expanduser("~"),".claude")
def bundle_dir():
    """the skills this app carries: <app root>/skill-bundle (the package), or $CS_SKILL_BUNDLE when run from a
    checkout (a work tree of the distribution repo); None when there is none"""
    for d in (os.environ.get("CS_SKILL_BUNDLE"),os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),"skill-bundle")):
        if d and os.path.isfile(os.path.join(d,"install.sh")) and os.path.isfile(os.path.join(d,"payload","MANIFEST")): return d
    return None
def bundle_version(b):
    try:
        with open(os.path.join(b,"payload","VERSION"),encoding="utf-8") as f: m=re.match(r"base=(v[0-9][0-9.]*)\s",f.read())
    except OSError: return None
    return m.group(1) if m else None
def install_refusal():
    """why the board will not install the skills on this machine, or None. Read anew for every request, a preview
    included: where one of these holds, install.sh is not run at all, not even as a dry run."""
    conf=claude_home(); sk=os.path.join(conf,"skills","controller-staff")
    if os.path.realpath(skill_root())!=os.path.realpath(sk): return "the skills are read from another place than ~/.claude (CS_SKILL_ROOT is set)"
    if os.path.lexists(os.path.join(sk,"releases")) or os.path.lexists(os.path.join(sk,"reference","frozen.txt")):
        return "~/.claude/skills/controller-staff is there with releases of its own; the board never writes over it"
    if os.path.lexists(sk): return "~/.claude/skills/controller-staff exists already; the board does not replace or update it"
    if os.path.lexists(conf) and not os.path.isdir(conf): return "~/.claude is not a folder"
    d=conf if os.path.isdir(conf) else os.path.dirname(conf)
    if not os.access(d,os.W_OK|os.X_OK): return ("~/.claude" if d==conf else "your home folder")+" cannot be written by this user"
    b=bundle_dir()
    if not b or not bundle_version(b): return "this copy of the app carries no skills to install"
    return None

_plan={"sig":None,"ts":0}      # the plan the user was last shown: an apply runs only if install.sh still plans exactly that
def parse_install(req):
    """True for an apply, False for a preview, or Refused: exactly {verb} plus `apply`, which is true or absent"""
    extra=sorted(set(req)-{"verb","apply"})
    if extra: raise Refused(400,"unknown field: "+", ".join(str(k)[:40] for k in extra))
    if "apply" in req and req["apply"] is not True: raise Refused(400,"apply must be true or absent")
    return "apply" in req
def install(apply, env, timeout=120):
    """install-skills: install.sh's own dry run of the carried skills into ~/.claude (what would be added, which hooks
    would be registered, what happens to settings.json), or (apply) the real run, only after a preview and only while
    the dry run still says the same. The answer is install.sh's JSON, trimmed; its `reason` is the script's sentence."""
    verb="install-skills"; no=lambda why,**kw: {"ran":False,"verb":verb,"reason":why,**kw}
    if not _lock.acquire(blocking=False): raise Refused(409,"another action is running")
    try:
        why=install_refusal()
        if why: return no(why)
        if apply and (not _plan["sig"] or time.time()-_plan["ts"]>PICK_TTL): raise Refused(409,"preview first: nothing is installed before you have seen what will be")
        b=bundle_dir(); sh=os.path.join(b,"install.sh"); e=dict(env); e["CLAUDE_HOME"]=claude_home()
        def ask(*flags):
            rc,out=_script(["/bin/bash",sh,"--json",*flags],b,e,timeout)
            try: j=json.loads(out) if rc is not None else None
            except ValueError: j=None
            return rc,(j if isinstance(j,dict) else None),out
        rc,j,out=ask("--dry-run")
        if j is None: return no("install.sh "+(out if rc is None else f"answered no JSON (exit {rc})"))
        if rc!=0 or not j.get("ok"): return {"ran":True,"verb":verb,"ok":False,"apply":False,"rc":rc,"reason":str(j.get("reason") or "")[:WIDTH*2]}
        ch=[c for c in j.get("changes") or [] if isinstance(c,list) and len(c)==2]
        swap=[c[1] for c in ch if c[0] not in ("add","hook") and not (c[0]=="backup" and str(c[1]).startswith("settings.json "))]
        if swap: _plan["sig"]=None; return no("files that are there already would be replaced or removed ("+", ".join(swap[:3])+(" …" if len(swap)>3 else "")+"); the board only installs where nothing is replaced")
        plan={"version":bundle_version(b),"target":j.get("target"),"adds":[c[1] for c in ch if c[0]=="add"],"hooks":[c[1] for c in ch if c[0]=="hook"],
              "settings":j.get("settings"),"backup":next((c[1].split(" -> ",1)[-1] for c in ch if c[0]=="backup"),None)}
        sig=hashlib.sha256(json.dumps({k:v for k,v in plan.items() if k!="backup"},sort_keys=True).encode()).hexdigest(); now=time.time()   # the backup's name carries the time
        if not apply:
            _plan.update(sig=sig,ts=now)
            return {"ran":True,"verb":verb,"ok":True,"apply":False,"rc":rc,"stage":"planned",**plan}
        if _plan["sig"]!=sig: _plan["sig"]=None; raise Refused(409,"what would be installed has changed since the preview; look at it again")
        _plan["sig"]=None       # one apply per preview, whatever this run ends in
        rc,j,out=ask()
        if j is None: return no("install.sh "+(out if rc is None else f"answered no JSON (exit {rc})"))
        ok=rc==0 and bool(j.get("ok"))
        return {"ran":True,"verb":verb,"ok":ok,"apply":True,"rc":rc,"stage":"installed" if ok else "failed","version":plan["version"],"target":j.get("target"),
                "reason":None if ok else str(j.get("reason") or "")[:WIDTH*2],"rolled_back":j.get("rolled_back"),"left":j.get("left") or []}
    finally: _lock.release()

# ---- #163: a newer version of the carried skills over an installed one ------------------------------------------
# The home page's badge "skills vX available" and its Update…: offered only where the app's own copy is newer than the
# installed release, and the update is install.sh's (same script, same preview-then-apply as #160). Never offered for a
# development copy (reference/frozen.txt: this machine's skills are their own source), with CS_SKILL_ROOT pointing
# elsewhere, without a carried copy, or when ~/.claude cannot be written. At preview time it is refused when the plan
# would remove any file of an installed release (a workspace's _beacons/bin links into releases/<version>/bin), or
# would remove anything at all in a skills folder that install.sh did not install. Workspaces are not upgraded.
def vtuple(v):
    m=re.fullmatch(r"v?([0-9]+(?:\.[0-9]+)*)",v or "")
    return tuple(int(x) for x in m.group(1).split(".")) if m else None
def installed_version():
    cur=os.path.join(skill_root(),"releases","current")
    return os.path.basename(os.path.realpath(cur)) if os.path.islink(cur) and os.path.isdir(cur) else None
def by_installer():
    """True when ~/.claude's skills were put there by install.sh (its state lists the controller-staff skill's files)"""
    try:
        with open(os.path.join(claude_home(),".cs-install","state.json"),encoding="utf-8") as f: st=json.load(f)
        return any(str(k).startswith("skills/controller-staff/") for k in (st.get("files") or {}))
    except (OSError,ValueError,AttributeError): return False
def update_refusal():
    """(why not, None) or (None, {available, installed}); read anew for every request"""
    conf=claude_home(); sk=os.path.join(conf,"skills","controller-staff")
    if os.path.realpath(skill_root())!=os.path.realpath(sk): return "the skills are read from another place than ~/.claude (CS_SKILL_ROOT is set)",None
    b=bundle_dir(); bv=bundle_version(b) if b else None
    if not bv: return "this copy of the app carries no skills",None
    if not os.path.isdir(sk): return "the skills are not installed (that is the start page's Install)",None
    # the payload carries reference/frozen.txt too: a development copy is one that has it and was not put there by install.sh
    if os.path.lexists(os.path.join(sk,"reference","frozen.txt")) and not by_installer(): return "~/.claude/skills/controller-staff is a development copy; the board never writes over it",None
    iv=installed_version()
    if not vtuple(iv): return "the installed skills have no current release",None
    if not vtuple(bv) or vtuple(bv)<=vtuple(iv): return f"the installed {iv} is not older than the carried {bv}",None
    if not os.access(conf,os.W_OK|os.X_OK): return "~/.claude cannot be written by this user",None
    return None,{"available":bv,"installed":iv}
# a version heading; a note in brackets may follow the version, full-width or not: "## v4.84(开发头,未发版)· 2026-12-01 —— …" (#199)
# The exported CHANGELOG has headings with no text after the date; those give a version with no items, never a piece of the date
NEWS_HEAD=re.compile(r"## (v[0-9][0-9.]*)\s*(?:[（(][^）)]*[）)])?\s*·\s*([0-9]{4}-[0-9]{2}-[0-9]{2})(?![0-9])(?:\s*(?:[（(].*?[）)])?\s*(?:——|--|-)\s*(.*))?")
def news(b, since, upto):
    """the carried CHANGELOG's version headings after `since` up to `upto`, newest first: [{version, date, items}]"""
    out=[]
    try:
        with open(os.path.join(b,"payload","claude","skills","controller-staff","CHANGELOG.md"),encoding="utf-8") as f:
            for l in f:
                m=NEWS_HEAD.match(l.rstrip("\n"))
                if m and vtuple(m.group(1)) and vtuple(since)<vtuple(m.group(1))<=vtuple(upto):
                    out.append({"version":m.group(1),"date":m.group(2),"items":[x.strip() for x in (m.group(3) or "").split(" · ") if x.strip()][:8]})
    except OSError: pass
    return out[:6]
def removals_refused(ch, mine):
    """why a plan with these changes is not run, or None"""
    gone=[str(c[1]) for c in ch if c[0]=="remove"]
    rel=[g for g in gone if g.startswith("skills/controller-staff/releases/")]
    if rel: return f"the update would remove {len(rel)} file(s) of an installed release ({rel[0].split(' ')[0]} …), and workspaces run from those; the board does not run it"
    if gone and not mine: return "the skills here were not installed by this app, and the update would remove files ("+", ".join(g.split(' ')[0] for g in gone[:3])+(" …" if len(gone)>3 else "")+"); the board does not run it"
    return None
def _dry(b, timeout=120):
    e={k:v for k,v in os.environ.items() if not k.startswith("CLAUDE")}; e["CLAUDE_HOME"]=claude_home()
    rc,out=_script(["/bin/bash",os.path.join(b,"install.sh"),"--json","--dry-run"],b,e,timeout)
    try: j=json.loads(out) if rc is not None else None
    except ValueError: j=None
    return rc,(j if isinstance(j,dict) and rc==0 and j.get("ok") else None)
_upd_cache={"key":None,"v":None}
def skill_update():
    """the end of the home page's summary line: {offer: {available, installed, notes} | None, why, installed}.
    `installed` (#167) is the skill root's current release, offer or not (None when there is none): shown as quiet text"""
    return {**_skill_update(),"installed":installed_version()}
def _skill_update():
    why,v=update_refusal()
    if why: return {"offer":None,"why":why}
    b=bundle_dir()
    if not by_installer():      # not ours: offered only when install.sh would remove nothing (one dry run per version pair)
        key=(v["available"],v["installed"])
        if _upd_cache["key"]!=key:
            rc,j=_dry(b)
            _upd_cache.update(key=key,v=(removals_refused([c for c in j.get("changes") or [] if isinstance(c,list) and len(c)==2],False) if j else "install.sh gave no plan"))
        if _upd_cache["v"]: return {"offer":None,"why":_upd_cache["v"]}
    return {"offer":{**v,"notes":news(b,v["installed"],v["available"])},"why":None}

_uplan={"sig":None,"ts":0}
def update(apply, env, timeout=120):
    """update-skills: install.sh's dry run of the carried skills over the installed ones (what is updated, added, removed,
    backed up; hooks; settings.json), or (apply) the real run, only after a preview and while it still plans the same"""
    verb="update-skills"; no=lambda why,**kw: {"ran":False,"verb":verb,"reason":why,**kw}
    if not _lock.acquire(blocking=False): raise Refused(409,"another action is running")
    try:
        why,v=update_refusal()
        if why: return no(why)
        if apply and (not _uplan["sig"] or time.time()-_uplan["ts"]>PICK_TTL): raise Refused(409,"preview first: nothing is changed before you have seen what will be")
        b=bundle_dir(); sh=os.path.join(b,"install.sh"); e=dict(env); e["CLAUDE_HOME"]=claude_home()
        def ask(*flags):
            rc,out=_script(["/bin/bash",sh,"--json",*flags],b,e,timeout)
            try: j=json.loads(out) if rc is not None else None
            except ValueError: j=None
            return rc,(j if isinstance(j,dict) else None),out
        rc,j,out=ask("--dry-run")
        if j is None: return no("install.sh "+(out if rc is None else f"answered no JSON (exit {rc})"))
        if rc!=0 or not j.get("ok"): return {"ran":True,"verb":verb,"ok":False,"apply":False,"rc":rc,"reason":str(j.get("reason") or "")[:WIDTH*2]}
        ch=[c for c in j.get("changes") or [] if isinstance(c,list) and len(c)==2]
        bad=removals_refused(ch,by_installer())
        if bad: _uplan["sig"]=None; return no(bad)
        pick=lambda k: [str(c[1]) for c in ch if c[0]==k]
        plan={"version":v["available"],"installed":v["installed"],"target":j.get("target"),"adds":pick("add"),"updates":pick("update"),"removes":pick("remove"),
              "backups":[x for x in pick("backup") if not x.startswith("settings.json ")],"hooks":pick("hook"),"settings":j.get("settings"),
              "backup":next((c[1].split(" -> ",1)[-1] for c in ch if c[0]=="backup" and str(c[1]).startswith("settings.json ")),None),
              "keeps":pick("keep-release")}      # an earlier release's files that stay (install.sh since dist 989c7f5)
        sig=hashlib.sha256(json.dumps({k:val for k,val in plan.items() if k not in ("backup","backups")},sort_keys=True).encode()).hexdigest(); now=time.time()
        if not apply:
            _uplan.update(sig=sig,ts=now)
            return {"ran":True,"verb":verb,"ok":True,"apply":False,"rc":rc,"stage":"planned",**plan}
        if _uplan["sig"]!=sig: _uplan["sig"]=None; raise Refused(409,"what would be changed has changed since the preview; look at it again")
        _uplan["sig"]=None
        rc,j,out=ask()
        if j is None: return no("install.sh "+(out if rc is None else f"answered no JSON (exit {rc})"))
        ok=rc==0 and bool(j.get("ok")); _upd_cache["key"]=None
        return {"ran":True,"verb":verb,"ok":ok,"apply":True,"rc":rc,"stage":"updated" if ok else "failed","version":plan["version"],"installed":plan["installed"],
                "target":j.get("target"),"reason":None if ok else str(j.get("reason") or "")[:WIDTH*2],"rolled_back":j.get("rolled_back"),"left":j.get("left") or []}
    finally: _lock.release()

_auth={"ts":0,"v":None}
def _read_auth(env, cl):
    rc,o=_script([cl,"auth","status"],None,env,15)
    try: _auth["v"]=bool(json.loads(o).get("loggedIn")) if rc is not None else None
    except (ValueError,AttributeError): _auth["v"]=None
    _auth["ts"]=time.time()
# gate-new-session: the page's sentence (web/src/lib/setup.ts startBlocked), word for word, with the button it names
def not_signed_in(button):
    return f"Claude Code is not signed in: sign in first (run `claude` once in a terminal), then press {button}."
def signin_gate(env, button):
    """gate-new-session: every way the board starts `claude` (+ New session, Wake, Start controller) is refused while
    Claude Code says it is not signed in, with the Start controller sentence. Signed in or not known: None, and no
    `claude auth status` of its own when the start page's reading says signed in (nothing changes on such a machine);
    a 'not signed in' older than 10 s is read again first, so signing in in a terminal lifts the gate at once."""
    cl=shutil.which("claude",path=env.get("PATH"))
    if not cl: return None                 # not installed: each start says so in its own words (START_WHY no-claude)
    if _auth["ts"]==0 or (_auth["v"] is False and time.time()-_auth["ts"]>10): _read_auth(env,cl)
    return not_signed_in(button) if _auth["v"] is False else None
def checks(env):
    """the start page's three lines, read now: Claude Code, tmux, the workflow skill. Each {id, ok, detail, fix}."""
    out=[]; c=shutil.which("claude",path=env.get("PATH")); now=time.time()
    if not c: out.append({"id":"claude","ok":False,"detail":"not found","fix":"Install Claude Code and run `claude` once in a terminal to sign in."})
    else:
        if now-_auth["ts"]>(60 if _auth["v"] else 10):     # #178: not signed in is read again sooner, so the buttons turn on soon after signing in
            _read_auth(env,c)
        v=_auth["v"]
        out.append({"id":"claude","ok":v is not False,"detail":"signed in" if v else "installed · not signed in" if v is False else "installed · sign-in not checked",
                    "fix":"Run `claude` once in a terminal and sign in." if v is False else None})
    tm=shutil.which("tmux",path=env.get("PATH"))
    out.append({"id":"tmux","ok":bool(tm),"detail":"installed" if tm else "not found","fix":None if tm else "Install tmux (for example `sudo apt install tmux`)."})
    p=promote_tool(); cur=os.path.realpath(os.path.join(skill_root(),"releases","current"))
    ver=os.path.basename(cur) if os.path.isdir(cur) else None
    ok=bool(p and ver); b=None if ok or install_refusal() else bundle_dir()     # #160: `install` only where the board may install
    out.append({"id":"skill","ok":ok,"detail":ver if ok else "not found" if not p else "no current release","install":bundle_version(b) if b else None,
                "fix":None if ok else "Not installed yet. This app carries the workflow skills and can install them into ~/.claude; you see the full list first." if b
                      else "Install the controller-staff skills into ~/.claude/skills (see the README), then reopen this window."})
    return out

# ---- #210: wake a line that has no session running (an "asleep" row of the sidebar, #209) ---------------------------
# The board is one more caller of the skill's scripts: a line whose last work order is done (or that has none) gets a
# clean session in its folder with dispatch's own launch arguments, then `/boot`, so it reads its beacons (wake-refused:
# a done order no longer goes back through dispatch, which read its old model and refused); a line whose order is
# still in hand but has no conversation on disk gets `dispatch <role> --tmux --wake` (the order stays as it is); the controller gets the skill's start-controller (which
# sends /boot itself). A line stopped half-way through its order is resumed: `claude --resume <its newest session>`
# in a tmux session named as dispatch names it, with dispatch's own launch arguments (permission mode, --name, the
# workspace's staff-settings.json, the model; no effort, read from that dispatch, never written twice). No newest
# session on disk ⇒ the clean session, and the answer says so. Nothing is typed into a session that was not started
# here, Claude Code's trust question is never answered (the answer says where to answer it), nothing is killed.
# A second wake of the same line is refused while one runs, and whenever the skill's roster has the line live.
WAKE_WAIT=60      # s to wait for Claude Code's input box after the start (a long conversation takes longer to load)
_waking=set(); _wlock=threading.Lock()
TRUST_RE=re.compile(r"Yes, I trust this folder")
BYPASS_RE=re.compile(r"Bypass Permissions mode[\s\S]*Yes, I accept",re.I)
def order_field(path, key):
    """one field of a work order in any of its spellings (`- **key**: v`, `- key: v`, JSON); '' when absent"""
    try:
        with open(path,encoding="utf-8",errors="replace") as f: txt=f.read(20000)
    except OSError: return ""
    if txt.lstrip().startswith("{"):
        try: return str(json.loads(txt).get(key) or "")
        except (ValueError,AttributeError): return ""
    m=re.search(r"^\s*(?:[-*]\s*)?\*{0,2}"+re.escape(key)+r"\*{0,2}\s*[:：]\s*(.+?)\s*$",txt,re.M|re.I)
    return m.group(1).strip("*` \"") if m else ""
def last_prompt_ts(path, tail=4<<20):
    """when the user last typed a prompt in a transcript (s), from its last `tail` bytes; None when none is there.
    Tool results, meta lines and slash-command records (/clear, /save's own echo) are no prompt."""
    try:
        with open(path,"rb") as f:
            f.seek(0,2); n=f.tell(); f.seek(max(0,n-tail)); data=f.read()
    except OSError: return None
    for l in reversed(data.split(b"\n")):
        if b'"type":"user"' not in l and b'"type": "user"' not in l: continue
        try: d=json.loads(l)
        except ValueError: continue
        if d.get("type")!="user" or d.get("isMeta") or d.get("isCompactSummary"): continue
        c=(d.get("message") or {}).get("content")
        if isinstance(c,list):
            if any(isinstance(b,dict) and b.get("type")=="tool_result" for b in c): continue
            c=" ".join(b.get("text","") for b in c if isinstance(b,dict) and b.get("type")=="text")
        if not isinstance(c,str) or not c.strip() or c.lstrip().startswith(("<command-","<local-command","<bash-")): continue
        ts=d.get("timestamp")
        try:
            import datetime
            return datetime.datetime.fromisoformat(str(ts).replace("Z","+00:00")).timestamp()
        except ValueError: return None
    return None
def latest_handoff(root):
    """mtime of the workspace's newest handoff (handoff-*.md, controller-handoff-*.md under _beacons/), None when none"""
    import glob
    b=os.path.join(root,"_beacons"); hs=glob.glob(os.path.join(b,"handoff-*.md"))+glob.glob(os.path.join(b,"controller-handoff-*.md"))
    return max(os.path.getmtime(h) for h in hs) if hs else None
def controller_plan(root):
    """the controller is where the user talks at length: a clean session only when its latest handoff was written after
    the user's last prompt there (it wrapped up before it slept); otherwise its conversation is resumed. The tail a
    /save writes after the handoff (its report, the commit) is no prompt, so a proper wrap-up still counts as one."""
    import collector
    _,sid=collector.newest_transcript(root)
    if not sid: return "controller",None,None
    p=os.path.join(collector.project_dir(root),sid+".jsonl"); asked=last_prompt_ts(p); h=latest_handoff(root)
    if asked is None or (h is not None and h>=asked): return "controller",None,None
    return "controller-resume",None,("its latest handoff is older than the last prompt there: resumed the conversation" if h else "no handoff written: resumed the conversation")
def bookmark_path(root, role):
    """#211: where the skill's line-sleep (v4.90) leaves a line's bookmark: _beacons/<role>/asleep.json, the controller's
    beside controller.md (no controller/ folder, which would read as a role)"""
    b=os.path.join(root,"_beacons")
    return os.path.join(b,"controller.asleep.json") if role=="controller" else os.path.join(b,role,"asleep.json")
def bookmark(root, role):
    """the line's bookmark as line-sleep wrote it ({session_id, slept_at, by, …}), None when it has none or it is unreadable"""
    try:
        with open(bookmark_path(root,role),encoding="utf-8") as f: d=json.load(f)
        return d if isinstance(d,dict) else None
    except (OSError,ValueError): return None
def bookmark_sid(root, role, folder):
    """the session id the line slept in, when its transcript is still on disk; None otherwise"""
    import collector
    d=bookmark(root,role); sid=str((d or {}).get("session_id") or "")
    if not re.fullmatch(r"[0-9a-f-]{36}",sid): return None
    return sid if os.path.isfile(os.path.join(collector.project_dir(folder),sid+".jsonl")) else None
def drop_bookmark(root, role):
    try: os.remove(bookmark_path(root,role))
    except OSError: pass
def wake_plan(root, role, folder):
    """how to wake: (mode, name, note). mode 'controller' | 'fresh' | 'resume'; name = the tmux / session name"""
    if role=="controller": return controller_plan(root)
    p=os.path.join(root,"_beacons",role,"assignment.md")
    title,state,name=order_field(p,"title"),order_field(p,"state"),order_field(p,"name")
    name=name if NS_NAME.fullmatch(name or "") else role
    if not title or state.lower().startswith("delivered"): return "fresh",name,None
    return "resume",name,None
def dispatch_launch(root):
    """(permission mode, model) of the workspace's own dispatch: its LAUNCH line and its default model"""
    mode,model="bypassPermissions","claude-opus-5-5"
    c=skill_cmd(root,"dispatch"); p=c[0] if c else None      # #220: a light workspace's launch is the current release's
    s=""
    try:
        if p:
            with open(p,encoding="utf-8") as f: s=f.read()
    except OSError: pass
    m=re.search(r"^\s*LAUNCH=\(--permission-mode ([A-Za-z]+)",s,re.M); mode=m.group(1) if m else mode
    m=re.search(r"^STAFF_MODEL=\$\{DISPATCH_MODEL:-([A-Za-z0-9.-]+)\}",s,re.M); model=m.group(1) if m else model
    return mode,model
def _tm(env, *a, timeout=10):
    tm=shutil.which("tmux",path=env.get("PATH")) or "tmux"
    return subprocess.run([tm,"-S",env["CS_TMUX_SOCKET"],*a],env=env,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=timeout)
DIM_RE=re.compile(r"\x1b\[(?:[0-9;]*;)?(?:2|90)m.*?(?:\x1b\[(?:0|22|39)?m|$)")   # the faint placeholder hint ("Try …")
def _box(env, tn):
    """(state, screen) of tmux session tn's pane: 'ready' (Claude Code's input box drawn and empty), 'typed' (a draft
    in it), 'trust' / 'bypass-warning' (Claude Code's first questions, never answered here), 'dead' (no such session,
    or its command exited) or 'loading'. The box is the last pair of full-width ─── rules with ❯ under the first."""
    r=_tm(env,"capture-pane","-p","-e","-t","="+tn+":")
    if r.returncode: return "dead",""
    raw=r.stdout.split("\n"); plain=[ANSI_RE.sub("",l) for l in raw]; scr="\n".join(plain)
    if _tm(env,"display-message","-p","-t","="+tn+":","#{pane_dead}").stdout.strip()=="1": return "dead",scr
    rules=[i for i,l in enumerate(plain) if l.strip().startswith("──") and len(l.strip())>20]
    if len(rules)>=2 and rules[-1]-rules[-2]>=2 and "❯" in plain[rules[-2]+1]:
        top,bot=rules[-2],rules[-1]
        first=ANSI_RE.sub("",DIM_RE.sub("",raw[top+1].split("❯",1)[1]))
        text="\n".join([first]+plain[top+2:bot]).replace("\xa0"," ").strip()
        return ("typed" if text else "ready"),scr
    if TRUST_RE.search(scr): return "trust",scr
    if BYPASS_RE.search(scr): return "bypass-warning",scr
    return "loading",scr
def _wait_box(env, tn, wait):
    t0=time.time(); st,scr="loading",""
    while time.time()-t0<wait:
        st,scr=_box(env,tn)
        if st!="loading": break
        time.sleep(0.25)
    return st,scr,round(time.time()-t0,1)
def _type_boot(env, tn):
    """type /boot into the input box of a session started here, check it is exactly that, then Enter; False if not"""
    _tm(env,"send-keys","-t","="+tn+":","-l",BOOT_CMD); time.sleep(0.8)
    scr=_tm(env,"capture-pane","-p","-t","="+tn+":").stdout
    rows=[l for l in scr.split("\n") if "❯" in l]
    if not rows or rows[-1].split("❯",1)[1].replace("\xa0"," ").strip()!=BOOT_CMD:
        return False
    _tm(env,"send-keys","-t","="+tn+":","Enter"); return True
BOOT_CMD="/boot"
def _live(root, role, env):
    """the line's live pid by the skill's own roster (sessions-here --pid), None when it has none, or 'ambiguous'"""
    sh=skill_cmd(root,"sessions-here")                   # #220
    if not sh: return None
    rc,out=_script(sh+["--pid",role],root,env,15)
    if rc==0 and out.strip(): return out.strip().split()[0]
    return "ambiguous" if rc==3 else None
def wake(ws, root, role, folder, env, wait=WAKE_WAIT):
    """#210: start or resume the session of an asleep line. {ran, verb, role, mode, stage, secs, tmux, name, note,
    lines, attach}; stage 'started' (the input box is up: resumed, or clean with /boot sent), 'trust' (Claude Code asks
    whether to trust the folder: answered by the user in a terminal), 'waiting' (not up within `wait` s; it goes on
    starting) or 'failed'. Refused(409) while this line is being woken or runs."""
    verb="wake"; key=(os.path.realpath(root),role); sock=env["CS_TMUX_SOCKET"]
    no=lambda why,**kw: {"ran":False,"verb":verb,"role":role,"reason":str(why)[:WIDTH*2],**kw}
    if not os.path.isdir(os.path.join(root,"_beacons")): return no("the workspace's _beacons/ is gone")
    if not os.path.isdir(folder): return no(f"the line's folder {folder} is gone")
    g=signin_gate(env,"Wake")      # a never-started controller's Start controller is greyed on its card already
    if g: return no(g)
    with _wlock:
        if key in _waking: raise Refused(409,f"{role} is being woken already")
        _waking.add(key)
    try:
        # B286: a machine where Claude Code has not run a session yet has no registry folder, and the skill's roster (and
        # dispatch with it) stops there; Claude Code makes the same folder, empty, at its first session
        try: os.makedirs(os.path.join(claude_home(),"sessions"),mode=0o700,exist_ok=True)
        except OSError as e: return no(f"~/.claude/sessions cannot be made ({type(e).__name__}), and the workflow's roster needs it")
        pid=_live(root,role,env)
        if pid=="ambiguous": return no(f"the roster has more than one live session in {role}'s folder; nothing was started")
        if pid: raise Refused(409,f"{role} is running already (pid {pid}); reload")
        mode,name,note=wake_plan(root,role,folder)
        if mode=="controller": return _wake_controller(ws,root,env,wait)
        if mode=="controller-resume":
            import collector
            bs=bookmark_sid(root,"controller",root); sid=bs or collector.newest_transcript(root)[1]; tn,cname,why=_controller_names(root,env)
            if bs: note=((note+"; ") if note else "")+"resumed the conversation it slept in (its bookmark)"
            if not tn: return no(why+"; nothing was started. To open it by hand, run the command below in a terminal",how="launch",cmd=by_hand(root,env,sid))
            mode_,_=dispatch_launch(root)
            t0=time.time()
            r=_launch(root,tn,["--permission-mode",mode_,"--name",cname,"--resume",sid],env,deprio=False)
            if r: return no(r,how="launch",cmd=_taken_or_by_hand(root,env,tn,sid))
            return _settle(env,root,role,"resume","launch",tn,cname,sid,note,t0,wait)
        sid=None
        if mode=="resume":
            import collector                      # same reading as the sidebar's row (#209): the newest session in that folder
            sid=bookmark_sid(root,role,folder)        # #211: the conversation it slept in, from line-sleep's bookmark
            if sid: note="resumed the conversation it slept in (its bookmark)"
            else: sid=collector.newest_transcript(folder)[1]
            if not sid: mode,note="fresh","no conversation record of this line was found on disk: started a clean session instead of resuming"
        t0=time.time()
        if mode=="fresh" and order_in_hand(root,role):     # wake-refused: a done order is no order to hand over again
            how="dispatch"; tool=skill_cmd(root,"dispatch")     # #220: its own, or the current release's with --root
            if not tool: return no("this workspace is pinned to "+str(collector_pin(root))+", which has no dispatch: head runs `upgrade` on it first")
            rc,out=_script(own_scope(tool+[role,"--tmux"]+(["--wake"] if supports(tool[0],"--wake)") else []),sock,env),root,env,150)
            if rc is None: return no("dispatch "+out)
            if rc!=0:
                if _tm(env,"has-session","-t","="+name).returncode==0 and _box(env,name)[0]=="trust":
                    lines=[l[:WIDTH] for l in _dispatch_err(tool,role,root,env).splitlines() if l.strip()][-KEEP:]
                    return {"ran":True,"verb":verb,"role":role,"mode":mode,"how":how,"stage":"trust","tmux":name,"attach":attach_cmd(sock,name),"note":note,"lines":lines}
                why,cmd,lines=dispatch_refusal(rc,out,role)       # exit 7 prints the command on stdout: its own run says it all
                if not cmd: why,cmd,lines=dispatch_refusal(rc,(out or "")+"\n"+_dispatch_err(tool,role,root,env),role)
                return no(why,how=how,lines=lines,code=rc,**({"cmd":cmd} if cmd else {}))
        else:
            how="launch"
            r=_launch(folder,name,staff_args(root,folder,name,sid if mode=="resume" else None),env,deprio=True)
            if r: return no(r,how=how)
        return _settle(env,root,role,mode,how,name,name,sid,note,t0,wait)
    finally:
        with _wlock: _waking.discard(key)
def order_in_hand(root, role):
    """wake-refused: the line's order is work still in hand (it has a title and is neither done nor standby, by the
    collector's own reading, #214 / B264). Only such an order goes through dispatch on a clean wake; a done order
    neither picks the model nor is handed over again: that line gets the clean launch, as one with no order."""
    import collector
    p=os.path.join(root,"_beacons",role,"assignment.md"); title=order_field(p,"title")
    return bool(title) and not collector.order_free(order_field(p,"state"),title)
# wake-refused: why dispatch said no, and what to do next, by its exit code (its header, "退出码"). Its own text is
# Chinese and goes to the tooltip; the row gets one English sentence. A code not listed falls back to the number.
DISPATCH_WHY={
    2:"its last session still carries its previous job, so dispatch wants it cleared first (exit 2): ask the controller to clear the line, then Wake again",
    3:"dispatch sees a live session of this line, or a tmux session with its name, already (exit 3): reload; if it stays, close that session first",
    4:"dispatch stopped (exit 4): a work order field it cannot read, a missing tool, a folder Claude Code does not trust yet, or a line that did not come up; its own words are on hover",
    5:"the workspace's skill tools failed their self-check (exit 5): head runs `upgrade` on this workspace, then Wake again",
    6:"the line was opened but its order not sent: the ultracode switch was not confirmed (exit 6); look at the line in a terminal",
    7:"its work order asks for {model}, and only you open a line on a model other than the default (exit 7): run the command below in a terminal, then the controller hands it the order with `dispatch {role}`",
    9:"its input box holds a draft nobody sent (exit 9): send or clear it yourself, then Wake again",
    10:"you typed in this line since it was last cleared, so dispatch will not hand it an order (exit 10): ask the controller, or open it yourself",
    13:"this folder is not a line's folder, so dispatch will not open it (exit 13)",
}
def dispatch_refusal(rc, out, role):
    """(sentence, command or None, tooltip lines) for a dispatch that exited rc with output `out` (its --check run)"""
    raw=[l.rstrip() for l in (out or "").splitlines() if l.strip()]
    cmd=None
    if rc==7:
        mm=[re.search(r"模型 (\S+?)/(\S+?)(?:\(|（)|要 (\S+?)/\S+?[,，]不是默认",l) for l in raw]; m=next((x for x in mm if x),None)
        model=(m.group(1) or m.group(3)) if m else "another model"
        cm=[re.split(r"[:：]",l,1)[1].strip() for l in raw if re.match(r"\s*当前终端[:：]",l)]
        cmd=cm[0][:WIDTH*4] if cm else None
        why=DISPATCH_WHY[7].format(model=model,role=role)
        if not cmd: why=why.replace("run the command below in a terminal","open it in a terminal on that model (the command is on hover)")
    else: why=DISPATCH_WHY.get(rc) or f"dispatch refused (exit {rc}); its reasons are on hover"
    return why,cmd,[l[:WIDTH] for l in raw][-KEEP:]
def _tail(scr): return [l.rstrip()[:WIDTH] for l in scr.splitlines() if l.strip()][-KEEP:]
def _dispatch_err(tool, role, root, env):
    """dispatch writes its reasons to stderr, which _script drops: ask it once more for them (a --check run, no change)"""
    try: p=subprocess.run(tool+[role,"--tmux","--check"],cwd=root,env=env,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=60)
    except (OSError,subprocess.TimeoutExpired) as e: return type(e).__name__
    return (p.stderr or "")+(p.stdout or "")
def _settle(env, root, role, mode, how, tn, name, sid, note, t0, wait):
    """wait for the session's input box, then the answer; a clean session gets /boot typed once its box is empty"""
    sock=env["CS_TMUX_SOCKET"]
    st,scr,_=_wait_box(env,tn,wait); secs=round(time.time()-t0,1)
    res={"ran":True,"verb":"wake","role":role,"mode":mode,"how":how,"tmux":tn,"name":name,"sid":sid,"secs":secs,"note":note,"attach":attach_cmd(sock,tn)}
    if st in ("trust","bypass-warning"): return {**res,"stage":st,"lines":_tail(scr)}
    if st=="dead": return {**res,"stage":"failed","reason":"the session ended right after it started","lines":_tail(scr)}
    if st=="loading": refresh_soon(tn,until=lambda: False); return {**res,"stage":"waiting","lines":_tail(scr)}
    if mode=="fresh":
        res["sent"]=st=="ready" and _type_boot(env,tn)
        if not res["sent"]: res["note"]=((note+"; ") if note else "")+"the input box was not empty, so /boot was not typed"
    refresh_soon(tn,until=lambda: _live(root,role,env) not in (None,"ambiguous"))
    drop_bookmark(root,role)                  # #211: woken; dispatch drops it too when it opened the line
    return {**res,"stage":"started"}
def staff_args(root, folder, name, sid):
    """a line's claude arguments as dispatch opens it (its permission mode and model, staff-settings.json), no effort"""
    mode,model=dispatch_launch(root)
    args=["--permission-mode",mode,"--name",name,"--remote-control-session-name-prefix",os.path.basename(folder),"--model",model]
    st=os.path.join(root,"_beacons","staff-settings.json")
    if os.path.isfile(st): args+=["--settings",st]
    return args+(["--resume",sid] if sid else [])
def _controller_names(root, env):
    """(tmux name, session name, None) of the controller from the workspace's boot-report --gate boot, as start-controller
    takes them; (None, None, why) when it gives none or one that cannot be used"""
    br=skill_cmd(root,"boot-report")                     # #220; boot-report finds the workspace from its cwd (the root)
    if not br: return None,None,"the workspace has no boot-report script to name its controller"
    rc,out=_script(br[:1]+["--gate","boot"],root,env,30)
    kv=dict(l.split("=",1) for l in (out or "").splitlines() if "=" in l) if rc is not None else {}
    tn,name=kv.get("tmux"),kv.get("name")
    if kv.get("gate")!="ok" or kv.get("role")!="controller" or not tn or not name: return None,None,"the workspace's boot-report gives no controller tmux / session name"
    # the folder's own name too: boot-report answers in lines, so a line break in it would leave only the first part here
    if not all(WS_NAME.fullmatch(x) for x in (tn,name,os.path.basename(root))): return None,None,START_WHY["bad-name"]
    return tmux_name(tn),name,None
def by_hand(root, env, sid=None):
    """the command that opens the controller from a terminal when the board cannot: tmux under a name made safe, claude
    given as arguments, in the folder by `cd` (tmux's -c would be a format); a clean one is given /boot as its first prompt"""
    tm=attach_cmd(env.get("CS_TMUX_SOCKET"),"x")[:-len("attach -t x")]; safe=re.sub(r"[^A-Za-z0-9_-]+","_",os.path.basename(root)).strip("_-") or "controller"
    return ("cd "+shlex.quote(root)+" && "+tm+"new-session -s "+safe+"-controller claude --permission-mode "
            +dispatch_launch(root)[0]+(" --resume "+shlex.quote(sid) if sid else " /boot"))
def _taken_or_by_hand(root, env, tn, sid=None):
    """after a failed start: a session of that name is there ⇒ the command that shows it, else the one that opens it by hand
    (None when tmux or claude is missing: no command would work)"""
    if not all(shutil.which(x,path=env.get("PATH")) for x in ("tmux","claude")): return None
    if _tm(env,"has-session","-t","="+tn).returncode==0: return attach_cmd(env["CS_TMUX_SOCKET"],"="+tn)
    return by_hand(root,env,sid)
_cpu_ok={}
def cpu_prefix(tn, env):
    """the same lower priority dispatch gives a line it opens (B29, after the 10-12 CPU saturation): its own user scope
    with CPUWeight (DISPATCH_CPU_WEIGHT, 20) and nice (DISPATCH_NICE, 10); nice alone when no user manager can start a scope"""
    w=env.get("DISPATCH_CPU_WEIGHT") or "20"; n=env.get("DISPATCH_NICE") or "10"
    sr=shutil.which("systemd-run",path=env.get("PATH"))
    if sr and w not in _cpu_ok:
        rc,_=_script([sr,"--user","--scope","-q","-p",f"CPUWeight={w}","true"],None,env,15); _cpu_ok[w]=rc==0
    if sr and _cpu_ok.get(w):
        return [sr,"--user","--scope","-q","-p",f"CPUWeight={w}",f"--unit=cs-staff-{re.sub(r'[^A-Za-z0-9_-]','_',tn)}-{os.getpid()}-{time.time_ns()%100000}","nice","-n",n]
    return ["nice","-n",n]
def _launch(folder, tn, args, env, deprio):
    """tmux session `tn` in `folder` running claude with `args` (through line-hold when the workspace has it, and with
    dispatch's lower priority when `deprio`); None, or why nothing started"""
    cl=shutil.which("claude",path=env.get("PATH"))
    if not cl: return START_WHY["no-claude"]
    if _tm(env,"has-session","-t","="+tn).returncode==0: return f"a tmux session named {tn} exists already; nothing was started"
    root=folder
    while root!="/" and not os.path.isdir(os.path.join(root,"_beacons")): root=os.path.dirname(root)
    hold=skill_cmd(root,"line-hold"); sock=env["CS_TMUX_SOCKET"]      # #220: a light workspace's holder is the current release's
    cmd=(hold[:1] if hold else [])+(cpu_prefix(tn,env) if deprio else [])+[cl,*args]
    inner=(f"command tmux -S {shlex.quote(sock)} set-option -p -t \"$TMUX_PANE\" remain-on-exit on 2>/dev/null; umask 0002; "
           "unset CLAUDECODE $(compgen -v CLAUDE_); exec "+" ".join(shlex.quote(a) for a in cmd))
    tm=shutil.which("tmux",path=env.get("PATH")) or "tmux"
    try: r=subprocess.run(own_scope([tm,"-S",sock,"new-session","-d","-s",tn,"-c",tmux_dir(folder),"bash -c "+shlex.quote(inner)],sock,env),
                          env=env,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=TIMEOUT)
    except subprocess.TimeoutExpired: return START_WHY["tmux-failed"]
    if r.returncode: return "tmux could not open the session: "+(r.stderr.strip() or f"exit {r.returncode}")[:WIDTH]
    return None
def _wake_controller(ws, root, env, wait):
    """the controller: the skill's start-controller (a tmux session named by the protocol, claude, /boot once the box is up)"""
    verb="wake"; tool=tool_path(root,"start-controller") or start_tool()
    if not tool: return {"ran":False,"verb":verb,"role":"controller","reason":"the controller-staff skill has no start-controller script (it comes with v4.60)"}
    t0=time.time()
    def ask(tool):
        rc,out=_script(own_scope([tool,"--json","--wait",f"{wait:g}",root],env.get("CS_TMUX_SOCKET"),env),root,env,wait+60)
        try: return rc,out,(json.loads(out) if rc is not None else None)
        except ValueError: return rc,out,None
    rc,out,j=ask(tool); cur=start_tool()
    # a workspace pinned to an older release: its start-controller refuses any name but letters, digits, . _ - and has
    # done nothing by then, so the current release's is asked once
    if isinstance(j,dict) and j.get("code")=="bad-name" and cur and os.path.realpath(cur)!=os.path.realpath(tool): rc,out,j=ask(cur)
    if not isinstance(j,dict): return {"ran":False,"verb":verb,"role":"controller","reason":"start-controller "+(out if rc is None else f"answered no JSON (exit {rc})")}
    stage=j.get("stage"); tn=j.get("tmux"); secs=round(time.time()-t0,1)
    res={"ran":True,"verb":verb,"role":"controller","mode":"fresh","how":"start-controller","tmux":tn,"name":j.get("name"),"secs":secs,"sent":j.get("sent"),
         "attach":attach_cmd(env.get("CS_TMUX_SOCKET"),tn) if tn else None,"lines":[str(l)[:WIDTH] for l in j.get("lines") or []][-KEEP:]}
    if rc==0 and stage=="started": refresh_soon(ws); drop_bookmark(root,"controller"); return {**res,"stage":"started"}
    if rc in (10,11) and stage in ("trust","waiting"): return {**res,"stage":stage}
    why=START_WHY.get(j.get("code"))
    cmd=_taken_or_by_hand(root,env,tn) if tn else by_hand(root,env)
    return {**res,"ran":False,"stage":"failed","cmd":cmd,"reason":why.format(tmux=tn or ws) if why else str(j.get("reason") or f"start-controller exit {rc}")[:WIDTH]}

# ---- B264 step 3: "Don't auto-sleep" = an empty marker file the skill's line-sleep --auto looks for before it puts a
# line to sleep: _beacons/<role>/keep-awake (the controller's _beacons/controller.keep-awake). Only the role's own
# beacon folder, which must exist already (a role folder is the skill's to make); nothing else is touched.
def keep_awake(root, role, on):
    b=os.path.join(root,"_beacons")
    p=os.path.join(b,"controller.keep-awake") if role=="controller" else os.path.join(b,role,"keep-awake")
    if os.path.commonpath([os.path.realpath(p),os.path.realpath(b)])!=os.path.realpath(b): return {"ran":False,"verb":"keep-awake","reason":"outside the workspace's _beacons"}
    if not os.path.isdir(os.path.dirname(p)): return {"ran":False,"verb":"keep-awake","reason":f"the line has no beacon folder ({os.path.relpath(os.path.dirname(p),root)})"}
    try:
        if on: open(p,"a").close()
        elif os.path.exists(p): os.remove(p)
    except OSError as e: return {"ran":False,"verb":"keep-awake","reason":str(e)[:WIDTH]}
    return {"ran":True,"verb":"keep-awake","role":role,"on":on,"path":os.path.relpath(p,root)}

# ---- #211: put a live line, or a whole workspace, to sleep -------------------------------------------------------------
# The board is one more caller of the skill: everything is the workspace's own `line-sleep` (controller-staff v4.90),
# which checks (a turn running, a draft in the box, background work, an open order someone waits on), writes the
# bookmark Wake reads, and lets the session end with /exit. Three steps per request, as the page asks:
# 'preview' = `--dry-run` (nothing changes), 'sleep' = the real run, 'confirmed' = the real run with `--yes` (one line
# whose background work / open order the user saw in the preview and still wants asleep). A whole workspace never
# takes `--yes`: a line with any of those is skipped and the answer says why. The answer is line-sleep's own JSON.
SLEEP_STEPS={"preview":["--dry-run"],"sleep":[],"confirmed":["--yes"]}
SLEEP_WAIT=180     # s for a whole workspace (each line: up to 15 s for its /exit)
def supports(tool, flag):
    """does this script know `flag` (read from its text: an older release lacks it)"""
    try:
        with open(tool,encoding="utf-8",errors="replace") as f: return flag in f.read()
    except OSError: return False
def sleep(ws, root, role, step, env, timeout=SLEEP_WAIT):
    """#211: line-sleep for one role (role) or the whole workspace (role None). {ran, verb, step, …line-sleep's JSON}"""
    verb="sleep" if role else "sleep-workspace"
    no=lambda why,**kw: {"ran":False,"verb":verb,"role":role,"step":step,"reason":str(why)[:WIDTH*2],**kw}
    if step not in SLEEP_STEPS or (step=="confirmed" and not role): raise Refused(400,"unknown step")
    tool=skill_cmd(root,"line-sleep")                    # #220: its own, or the current release's with --root
    if not tool:
        pin=collector_pin(root)
        return no(f"this workspace is pinned to {pin}, which has no line-sleep (it comes with v4.90): head runs `upgrade` on it" if pin
                  else "the controller-staff skill's current release has no line-sleep (it comes with v4.90): update the skill",upgrade=True)
    key=(os.path.realpath(root),role or "*")
    with _wlock:
        if key in _waking or (os.path.realpath(root),"*") in _waking: raise Refused(409,f"{role or ws} is being woken or put to sleep already")
        _waking.add(key)
    try:
        argv=tool+([role] if role else ["--all"])+SLEEP_STEPS[step]+["--json"]
        rc,out=_script(own_scope(argv,env.get("CS_TMUX_SOCKET"),env),root,env,timeout)
        if rc is None: return no("line-sleep "+out)
        try: j=json.loads((out.strip().splitlines() or ["{}"])[-1])
        except ValueError: j=None
        if not isinstance(j,dict): return no(f"line-sleep answered no JSON (exit {rc})")
        res=[{k:(str(v)[:WIDTH] if isinstance(v,str) else v) for k,v in r.items()} for r in j.get("results") or [] if isinstance(r,dict)]
        if step!="preview" and any(r.get("result") in ("slept","partial") for r in res): refresh_soon(ws,until=lambda: False)
        return {"ran":True,"verb":verb,"role":role,"step":step,"rc":rc,"ok":bool(j.get("ok")),"dry_run":bool(j.get("dry_run")),"results":res}
    finally:
        with _wlock: _waking.discard(key)

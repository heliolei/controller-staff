#!/usr/bin/env python3
"""Controller-Staff Board demo server: static files + /api/chat + /api/flow + /api/restart. Binds 127.0.0.1 only."""
import ast, base64, hashlib, hmac, json, os, sys, re, shutil, struct, subprocess, threading, time, datetime, logging, logging.handlers, collections
import actions, flow, limits, restart
from tmuxsock import TMUX, SOCKET, tmux_arg
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, quote, unquote
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # the repo root: the page, board.json, electron/ (#116)
# #100: every bare `except Exception` reports to swallowed(); the caller still returns its default. Quiet ones (a skipped
# line, a missing file) only count, summed into one log line a minute; the rest log a line each and light the red bar.
# The log holds the site, the exception class and a path at most: never transcript or message text.
LOG_DIR=os.environ.get("CSB_LOG_DIR") or os.path.expanduser("~/.cache/controller-staff-board"); os.makedirs(LOG_DIR,exist_ok=True)
alog=logging.getLogger("csb.actions"); alog.setLevel(logging.INFO); alog.propagate=False   # #159: one line per action asked of /api/act and /api/pick
_ah=logging.handlers.RotatingFileHandler(os.path.join(LOG_DIR,"actions.log"),maxBytes=1<<20,backupCount=3,encoding="utf-8")
_ah.setFormatter(logging.Formatter("%(asctime)s %(message)s")); alog.addHandler(_ah)
log=logging.getLogger("csb.server"); log.setLevel(logging.INFO); log.propagate=False
_lh=logging.handlers.RotatingFileHandler(os.path.join(LOG_DIR,"server-errors.log"),maxBytes=1<<20,backupCount=3,encoding="utf-8")   # not server.log: the unit truncate:s that for stderr
_lh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s")); log.addHandler(_lh)
_errs,_skips,_skips_min={},{},{}; _err_ts=collections.deque(maxlen=1000); _last_err=None; _skip_t=time.time(); _err_lock=threading.Lock()
def swallowed(site, e, quiet=False):
    global _last_err,_skip_t
    quiet=quiet or isinstance(e,FileNotFoundError)
    with _err_lock:
        now=time.time()
        if quiet:
            _skips[site]=_skips.get(site,0)+1; _skips_min[site]=_skips_min.get(site,0)+1
            if now-_skip_t>=60:
                log.info("skipped in %ds: %s",now-_skip_t,json.dumps(_skips_min)); _skips_min.clear(); _skip_t=now
            return
        _errs[site]=_errs.get(site,0)+1; _err_ts.append(now)
        _last_err={"site":"server."+site,"type":type(e).__name__,"ts":int(now)}
    f=getattr(e,"filename",None)
    log.warning("swallowed server.%s %s%s",site,type(e).__name__,f" {f}" if f else "")
limits.setup(LOG_DIR,swallowed)   # #200
_last_board={"workspaces":{}}; _last_lock=threading.Lock()
def board():
    """#99: an unreadable board.json keeps the last good one instead of an empty board (which rejected sends)."""
    global _last_board
    try: b=json.load(open(os.path.join(ROOT,"board.json")))
    except Exception as e:
        swallowed("board",e)
        with _last_lock: return _last_board
    with _last_lock: _last_board=b
    return b
def transcript_for(sid):
    for w in board()["workspaces"].values():
        for l in w["lines"]:
            if l.get("sid")==sid: return l.get("transcript")
    return None
SESS=os.path.expanduser("~/.claude/sessions")
def _sess(name):
    try: return json.load(open(os.path.join(SESS,name),encoding="utf-8"))
    except Exception as e: swallowed("sess",e); return None
def live_sid(pid, sid):
    """sid a line's process holds right now (#15): board.json is up to ~1 min old, which is too late after /clear.
    Same rule as collector.py (#14): a pane process that parked its job is followed by the successor with that jobId."""
    s=_sess(f"{pid}.json")
    if not s: return sid
    j=s.get("parkedJobId")
    if j:
        for f in os.listdir(SESS):
            if f.endswith(".json") and f!=f"{pid}.json":
                o=_sess(f)
                if o and o.get("jobId")==j and o.get("sessionId") and os.path.exists(f"/proc/{o.get('pid')}"): return o["sessionId"]
    return s.get("sessionId") or sid
def transcript_by_id(sid):
    import glob
    hits=glob.glob(os.path.expanduser(f"~/.claude/projects/*/{sid}.jsonl"))
    return max(hits,key=os.path.getmtime) if hits else None
# Which "user" rows the user typed (#189), the one copy of the rule (the page reads the "own" mark): user_text() already
# drops what starts with "<" (system reminders, slash commands, command output); what is left and still not typed is
# known by its fixed opening, measured on a week of real transcripts.
NOT_OWN=[("session",re.compile(r'Another Claude session sent a message:')),("notice",re.compile(r'\[Cross-session [a-z]+ notice\]')),
         ("hook",re.compile(r'[A-Za-z]+(:\S+)? hook (feedback|error|blocking error)\b')),("interrupt",re.compile(r'\[Request interrupted by user'))]
def own_kind(text):
    """'own' for a message the user typed, else why not: session / notice / hook / interrupt / empty"""
    t=(text or "").lstrip()
    if not t: return "empty"
    return next((k for k,rx in NOT_OWN if rx.match(t)),"own")
# #190: a typed prompt's answer is the last assistant text before the next prompt, message from another session or
# cross-session notice (hook feedback and an interrupt do not end the turn); its first line is the conclusion, since
# replies here lead with it. Plain text: markdown's line markers, bold and code ticks dropped, a code fence skipped.
PAIR_BREAK={"own","session","notice"}
MD_LEAD=re.compile(r'^(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)+')
def reply_line(text, cap=300):
    fence=False
    for ln in (text or "").splitlines():
        ln=ln.strip()
        if ln.startswith("```"): fence=not fence; continue   # a code block, whole, is not the conclusion
        if fence or not ln or not ln.strip("-=*_|: "): continue
        ln=MD_LEAD.sub("",ln).replace("**","").replace("`","").strip()
        if ln: return ln[:cap]
    return ""
def pair_replies(rows):
    """chat()'s rows: each typed prompt gets "reply", its answer's first line (#190), the rule above"""
    cur=None
    for r in rows:
        if r["role"]=="user":
            if r.get("own") or own_kind(r["text"]) in PAIR_BREAK: cur=r if r.get("own") else None
        elif r["role"]=="assistant" and cur is not None and not r.get("apierr"):
            x=reply_line(r["text"])
            if x: cur["reply"]=x
    return rows
# #190: the prompts the user starred, per transcript (its session id), in the board's state folder; a few bytes each
def stars_path(): return os.environ.get("CSB_STARS") or os.path.expanduser("~/.local/state/controller-staff-board/stars.json")
_STARS_LOCK=threading.Lock()
SID_RX=re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'); TS_OK=re.compile(r'\d{4}-\d\d-\d\dT[\d:.]{5,15}Z?')
def _stars_all():
    try:
        with open(stars_path(),encoding="utf-8") as f: d=json.load(f)
        return d if isinstance(d,dict) else {}
    except FileNotFoundError: return {}
    except Exception as e: swallowed("stars",e); return {}
def stars_for(key): return sorted(_stars_all().get(key) or [])
def set_star(key, ts, on):
    """star (on) or unstar one prompt, by its timestamp; the file is replaced whole, under a lock"""
    with _STARS_LOCK:
        d=_stars_all(); s=set(d.get(key) or [])
        s.add(ts) if on else s.discard(ts)
        if s: d[key]=sorted(s)
        else: d.pop(key,None)
        path=stars_path(); os.makedirs(os.path.dirname(path),exist_ok=True)
        tmp=f"{path}.{os.getpid()}.{threading.get_ident()}"
        with open(tmp,"w",encoding="utf-8") as f: json.dump(d,f)
        os.replace(tmp,path)
        return sorted(s)
def user_skip(d):
    """a user record the chat never shows as a prompt: a skill body / image source line riding on a prompt (#22), a
    transcript-only row; a compaction summary is skipped too (chat() shows a marker for it, #121)"""
    return (d.get("isMeta") and d.get("turnCompanion")) or d.get("isVisibleInTranscriptOnly") or d.get("isCompactSummary")
def user_text(txt):
    """a user text block as the chat shows it, or None for system / injected text"""
    if txt.lstrip().startswith("<pasted_content"): return re.sub(r'\n{3,}','\n\n',re.sub(r'</?pasted_content[^>]*>','',txt)).strip()   # a paste (#8)
    return None if txt.lstrip().startswith("<") else txt
TS_RX=re.compile(r'"timestamp":\s*"([^"]+)"')
def chat(path, limit=60, cap=600, info=None, since=None, back=0):
    """last <limit> user/assistant messages with the tool, result and thinking rows between them; tool calls collapsed
    to one line each; at most <cap> rows in all, and info["truncated"]=True when that cut the oldest (#124).
    since (#189): every row from that timestamp on (and <back> more records before it) instead of the last <limit>;
    info["since"] = the first row's timestamp, info["more"] = older rows exist."""
    out=[]; info=info if info is not None else {}
    # records end at "\n" only (#122): splitlines() also breaks at U+2028 / U+2029 / U+0085 inside a JSON string,
    # and both halves then fail to parse and drop out quietly
    try: lines=open(path,encoding="utf-8",errors="replace",newline="").read().split("\n")
    except Exception as e: return [{"role":"system","text":f"cannot read transcript: {e}"}]
    if lines and not lines[-1]: lines.pop()
    if since:
        k=len(lines)
        while k>0:   # back from the end on the timestamp alone; only the rows shown are parsed
            mt=TS_RX.search(lines[k-1])
            if mt and mt.group(1)<since: break
            k-=1
        start=max(0,k-back); limit=cap=10**9
    else: start=max(0,len(lines)-1500)
    info["more"]=start>0
    recs=[]
    for raw in lines[start:]:
        try: recs.append(json.loads(raw))
        except Exception as e: swallowed("chat.line",e,quiet=True)
    for ri,d in enumerate(recs):
        t=d.get("type"); m=d.get("message") or {}
        if t not in ("user","assistant"): continue
        if t=="user" and d.get("isCompactSummary"):                            # compaction summary: one marker in its place (#121), as collector.py skips it
            out.append({"role":"system","text":"compacted","ts":d.get("timestamp")}); continue
        if t=="user" and user_skip(d): continue
        c=m.get("content")
        if isinstance(c,str): c=[{"type":"text","text":c}]
        if not isinstance(c,list): continue
        for b in c:
            bt=b.get("type")
            if bt=="text" and b.get("text","").strip():
                txt=b["text"] if t=="assistant" else user_text(b["text"])
                if txt is None: continue
                row={"role":t,"text":txt,"ts":d.get("timestamp")}
                if t=="user" and own_kind(txt)=="own": row["own"]=True
                if t=="assistant" and d.get("isApiErrorMessage"): row["apierr"]=True   # not an answer (#190)
                out.append(row)
            elif bt=="thinking" and t=="assistant":   # its length only, never its text (#123)
                out.append({"role":"thinking","text":"thinking","secs":think_secs(recs,ri),"ts":d.get("timestamp")})
            elif bt=="tool_use":
                inp=b.get("input") or {}
                arg=inp.get("command") or inp.get("file_path") or inp.get("description") or inp.get("pattern") or ""
                out.append({"role":"tool","text":f"{b.get('name')}  {str(arg)[:160]}","ts":d.get("timestamp")})
            elif bt=="tool_result":
                rc=b.get("content"); txt=rc if isinstance(rc,str) else " ".join(x.get("text","") for x in rc if isinstance(x,dict)) if isinstance(rc,list) else ""
                if txt.strip(): out.append({"role":"result","text":txt[:400],"ts":d.get("timestamp")})
    pair_replies(out)
    n=0
    for k in range(len(out)-1,-1,-1):   # only user / assistant text counts toward limit: tool, result, thinking and system rows ride along (#123 #124)
        n+=out[k]["role"] in ("user","assistant")
        if n>limit: out=out[k+1:]; info["more"]=True; break
    if len(out)>cap: out=out[-cap:]; info["truncated"]=info["more"]=True   # safety net on the payload; tool / result text is already cut short
    info["since"]=next((r["ts"] for r in out if r.get("ts")),None)
    return out
_OUTLINE={}   # path -> ((mtime, size), items): in memory only, a changed file is read again (#189)
def outline_index(path, cap=600):
    """the whole transcript's typed prompts for the Chat outline (#189): [{ts, text}] with text cut at <cap> characters;
    the same rows chat() marks "own". Only lines that can be a typed prompt are parsed (a 184 MB transcript: ~0.2 s)."""
    st=os.stat(path); key=(st.st_mtime_ns,st.st_size); hit=_OUTLINE.get(path)
    if hit and hit[0]==key: return hit[1]
    items=[]; cur=None; answers=[]   # #190: the prompt waiting for its answer, and the raw lines of its assistant texts
    def close():   # the last one that is a real reply (not an API error) wins; usually the first one tried
        for raw in reversed(answers) if cur is not None else ():
            try: d=json.loads(raw)
            except Exception as e: swallowed("outline.line",e,quiet=True); continue
            if d.get("type")!="assistant" or d.get("isApiErrorMessage"): continue
            for b in reversed((d.get("message") or {}).get("content") or []):
                x=reply_line(b.get("text","")) if isinstance(b,dict) and b.get("type")=="text" else ""
                if x: cur["reply"]=x; return
    with open(path,encoding="utf-8",errors="replace") as fh:
        for line in fh:
            if '"tool_use_id"' in line or line.startswith('{"type":"api-request'): continue   # tool results are most user records; a request blob holds the whole conversation
            if '"role":"assistant"' in line:   # only its text is wanted: parsed when the turn ends
                if cur is not None and '"type":"text"' in line: answers.append(line)   # anywhere: a block may be written {"text":…,"type":"text"}
                continue
            if '"user"' not in line: continue
            try: d=json.loads(line)
            except Exception as e: swallowed("outline.line",e,quiet=True); continue
            if d.get("type")!="user" or user_skip(d): continue
            c=(d.get("message") or {}).get("content")
            if isinstance(c,str): c=[{"type":"text","text":c}]
            if not isinstance(c,list): continue
            for b in c:
                if not isinstance(b,dict) or b.get("type")!="text" or not b.get("text","").strip(): continue
                txt=user_text(b["text"])
                if txt is None: continue
                k=own_kind(txt)
                if k not in PAIR_BREAK: continue
                close(); answers=[]; cur=None
                if k=="own": cur={"ts":d.get("timestamp"),"text":txt[:cap]}; items.append(cur)
        close()
    if len(_OUTLINE)>8: _OUTLINE.clear()
    _OUTLINE[path]=(key,items); return items
def _ts(x):
    try: return datetime.datetime.fromisoformat(str(x).replace("Z","+00:00")).timestamp()
    except Exception as e: swallowed("chat.ts",e,quiet=True); return None
def think_secs(recs, i):
    """how long the thinking block in recs[i] took (#123): Claude Code writes each content block as its own record, so
    the next record of the same message.id (or, failing that, any next record) is where it ended; none yet = until now"""
    mid=(recs[i].get("message") or {}).get("id"); t0=_ts(recs[i].get("timestamp"))
    if t0 is None: return None
    nxt=[r for r in recs[i+1:] if r.get("timestamp") and r.get("type") in ("user","assistant")]
    end=next((r for r in nxt if mid and (r.get("message") or {}).get("id")==mid),None) or (nxt[0] if nxt else None)
    t1=_ts(end.get("timestamp")) if end else time.time()
    return max(0,round((t1 or t0)-t0))
def working(msgs, pid):
    """{since} while the session is mid-turn (#123): its newest message is a prompt, a tool call or result, or thinking —
    no assistant text after it — and its process is alive; since = the first message after the last assistant text (a
    prompt the page hides, such as a message from another session, would leave the newest shown prompt too old). None otherwise."""
    if not (pid.isdigit() and os.path.exists(f"/proc/{pid}")): return None
    last=next((m for m in reversed(msgs) if m.get("role")!="system"),None)
    if not last or last["role"] not in ("user","tool","result","thinking"): return None
    if last["role"]=="user" and last.get("text","").startswith("[Request interrupted"): return None
    k=next((k for k in range(len(msgs)-1,-1,-1) if msgs[k].get("role")=="assistant"),-1)
    since=next((m.get("ts") for m in msgs[k+1:] if m.get("role")!="system" and m.get("ts")),None)
    return {"since":since} if since else None
def chat_path(sid, pid):
    """(sid, transcript) /api/chat reads for a board line: follows the line's live session (#15)"""
    p=transcript_for(sid) if re.fullmatch(r"[0-9a-f-]{36}",sid or "") else None
    if p and pid.isdigit() and any(str(l.get("pid"))==pid and l.get("sid")==sid for w in board()["workspaces"].values() for l in w["lines"]):
        s2=live_sid(pid,sid)     # only for a pid board.json lists with this sid
        if s2!=sid and re.fullmatch(r"[0-9a-f-]{36}",s2 or ""):
            p2=transcript_by_id(s2)
            if p2: sid,p=s2,p2
    return sid,p
HISTORY=os.path.expanduser("~/.claude/history.jsonl"); PASTES=os.path.expanduser("~/.claude/paste-cache")
def prompt_history(transcript, limit=200):
    """prompts typed in this session's project, oldest first: what Up recalls in the terminal (#26);
    [Pasted text #N …] placeholders are expanded from the entry or ~/.claude/paste-cache when still there"""
    cwd=None
    try:
        with open(transcript,"rb") as f:
            f.seek(0,2); f.seek(max(0,f.tell()-262144)); m=re.findall(rb'"cwd":"((?:[^"\\]|\\.)*)"',f.read())
        if m: cwd=json.loads(b'"'+m[-1]+b'"')
    except Exception as e: swallowed("history.cwd",e); return []
    if not cwd: return []
    try:
        with open(HISTORY,"rb") as f: f.seek(0,2); f.seek(max(0,f.tell()-2097152)); lines=[l for l in f.read().decode("utf-8","replace").split("\n") if l]   # "\n" only (#122)
    except Exception as e: swallowed("history.read",e); return []
    out=[]
    for raw in lines:
        try: d=json.loads(raw)
        except Exception as e: swallowed("history.line",e,quiet=True); continue
        if d.get("project")!=cwd: continue
        t=d.get("display") or ""; pc=d.get("pastedContents") or {}
        def paste(mo):
            e=pc.get(mo.group(1)) or {}; c=e.get("content")
            if c is None and re.fullmatch(r"[0-9a-f]{8,64}",e.get("contentHash") or ""):
                try: c=open(os.path.join(PASTES,e["contentHash"]+".txt"),encoding="utf-8",errors="replace").read()
                except Exception as e: swallowed("history.paste",e); c=None
            return c if isinstance(c,str) else mo.group(0)
        t=re.sub(r"\[Pasted text #(\d+)[^\]]*\]",paste,t).strip()
        if t and (not out or out[-1]!=t): out.append(t)
    return out[-limit:]
CACHE=os.path.expanduser("~/.claude/statusline-cache")
UC_RX=re.compile(r'"type":"ultra_effort_(enter|exit)"|"content":"<local-command-stdout>Ultracode (on|off)')
def usage(sid, transcript):
    """status-line data for the chat view (#13): the JSON Claude Code last gave the status-line command,
    cached per session by ~/.claude/statusline-command.sh; without it, context tokens from the transcript"""
    u={}
    try:
        f=os.path.join(CACHE,sid+".json"); d=json.load(open(f)); cw=d.get("context_window") or {}; rl=d.get("rate_limits") or {}
        u={"model":(d.get("model") or {}).get("display_name"),"effort":(d.get("effort") or {}).get("level"),
           "ctx_pct":cw.get("used_percentage"),"ctx_tok":cw.get("total_input_tokens"),
           "five":(rl.get("five_hour") or {}).get("used_percentage"),"five_reset":(rl.get("five_hour") or {}).get("resets_at"),
           "seven":(rl.get("seven_day") or {}).get("used_percentage"),"seven_reset":(rl.get("seven_day") or {}).get("resets_at"),
           "age":int(time.time()-os.path.getmtime(f)),"source":"statusline"}
    except Exception as e: swallowed("usage.cache",e)
    # rate limits are per account: read across every session's snapshot, never this session's own, which an idle
    # session keeps redrawing with hours-old numbers (#239); one reader for the chat view and the usage strip (#200)
    mt,rl=limits.statusline_limits(CACHE)
    if rl: u.update(five=(rl.get("5h") or (None,))[0],five_reset=(rl.get("5h") or (None,None))[1],
                    seven=(rl.get("wk") or (None,))[0],seven_reset=(rl.get("wk") or (None,None))[1],rl_age=int(time.time()-mt))
    if transcript and os.path.exists(transcript):
        try:
            with open(transcript,"rb") as fh:
                fh.seek(max(0,os.path.getsize(transcript)-2_000_000)); tail=fh.read().decode("utf-8","replace")
            m=None
            for m in UC_RX.finditer(tail): pass        # last one wins, as in the status line
            if m: u["uc"]=bool(m.group(1)=="enter" or m.group(2)=="on")
            if "ctx_tok" not in u:                     # no cache yet: last assistant turn's input size
                for raw in reversed(tail.split("\n")):   # "\n" only (#122)
                    if '"usage"' not in raw: continue
                    try: us=json.loads(raw)["message"]["usage"]
                    except Exception as e: swallowed("usage.line",e,quiet=True); continue
                    u.update(ctx_tok=us.get("input_tokens",0)+us.get("cache_read_input_tokens",0)+us.get("cache_creation_input_tokens",0),source="transcript"); break
        except Exception as e: swallowed("usage.transcript",e)
    return u
def sig(sid, p):
    """changes whenever /api/chat's messages or usage would: lets a 1 s poll skip the transcript parse (#27)"""
    st=lambda f: (lambda s: f"{s.st_size}.{s.st_mtime_ns}")(os.stat(f)) if f and os.path.exists(f) else "-"
    return f"{sid}:{st(p)}:{st(os.path.join(CACHE,sid+'.json'))}"
def line_by_target(target):
    """(workspace, line) board.json lists at this tmux target, or (None, None)"""
    for k,w in board()["workspaces"].items():
        for l in w["lines"]:
            if l.get("target")==target: return k,l
    return None,None
def restarting(target):
    """a restart job for this pane has not finished (#36): typing into it now could land in a shell between sessions"""
    pane=pane_of(target)
    return any(not j.get("done") and j.get("pane")==pane for j in restart.recent_jobs())
def known_targets():
    return {l.get("target") for w in board()["workspaces"].values() for l in w["lines"] if l.get("target")}
def pane_of(target):
    """session:window.%N -> %N: the pane id alone still finds the pane after its window was renumbered (#28)"""
    return target.rsplit(".",1)[1] if ".%" in target else target
IMG_MAX=20<<20          # per image; Claude Code itself shrinks what it gets to IMG_PX and 5 MB (#47)
IMG_PX=2000             # Claude Code 2.1.302 resizes larger images to fit 2000x2000 px before sending them
IMG_PER_MSG=10          # images in one message
IMG_DIR_MAX=500<<20     # the image folder: oldest files go first past this, besides the 30-day cleanup
IMAGES=os.path.expanduser("~/.cache/controller-staff-board/images")
IMG_KINDS={b"\x89PNG\r\n\x1a\n":"png",b"\xff\xd8\xff":"jpg",b"GIF87a":"gif",b"GIF89a":"gif"}
def image_size(data, ext):
    """(width, height) from the image's own header (#47); ValueError when the header or the end marker is missing,
    so a damaged or cut-off file is refused here instead of being dropped by the API after it was sent.
    Data after the end marker is allowed: phones append trailers or a whole video (Motion Photo) to JPEGs."""
    bad=ValueError(f"damaged or incomplete {ext.upper()} image")
    try:
        if ext=="png":
            if data[12:16]!=b"IHDR" or b"IEND" not in data: raise bad
            w,h=struct.unpack(">II",data[16:24])
        elif ext=="gif":
            if b";" not in data[13:]: raise bad
            w,h=struct.unpack("<HH",data[6:10])
        elif ext=="webp":
            if struct.unpack("<I",data[4:8])[0]+8>len(data): raise bad
            c=data[12:16]
            if c==b"VP8 ": w,h=(v&0x3fff for v in struct.unpack("<HH",data[26:30]))
            elif c==b"VP8L": b=int.from_bytes(data[21:25],"little"); w,h=(b&0x3fff)+1,((b>>14)&0x3fff)+1
            elif c==b"VP8X": w,h=int.from_bytes(data[24:27],"little")+1,int.from_bytes(data[27:30],"little")+1
            else: raise bad
        else:   # jpg: walk the segments to the first frame header (SOFn)
            i=2
            while True:
                while data[i]==0xff: i+=1
                m=data[i]; i+=1
                if m in (0x01,0xd8) or 0xd0<=m<=0xd7: continue
                if 0xc0<=m<=0xcf and m not in (0xc4,0xc8,0xcc):
                    h,w=struct.unpack(">HH",data[i+3:i+7])
                    if b"\xff\xd9" not in data[i:]: raise bad
                    break
                if m==0xd9: raise bad
                i+=struct.unpack(">H",data[i:i+2])[0]
    except (struct.error,IndexError): raise bad
    if not (w and h): raise bad
    return w,h
def prune_images():
    """drop images older than 30 days, then the oldest until the folder is under IMG_DIR_MAX (#47)"""
    now=time.time(); files=[]
    for f in os.listdir(IMAGES):
        p=os.path.join(IMAGES,f)
        try:
            st=os.stat(p)
            if now-st.st_mtime>30*86400: os.remove(p)
            else: files.append((st.st_mtime,st.st_size,p))
        except OSError: pass
    total=sum(z for _,z,_ in files)
    for _,z,p in sorted(files):
        if total<=IMG_DIR_MAX: break
        try: os.remove(p); total-=z
        except OSError: pass
def save_image(data):
    """an image dropped or pasted on the board (#43), saved where the session can read it; returns its path and size.
    Kept 30 days (and IMG_DIR_MAX in all): the transcript names the file, and Claude Code reads it again when the
    conversation is resumed."""
    ext=next((e for m,e in IMG_KINDS.items() if data.startswith(m)),None)
    if not ext and data[:4]==b"RIFF" and data[8:12]==b"WEBP": ext="webp"
    if not ext: raise ValueError("not a PNG, JPEG, GIF or WebP image")
    w,h=image_size(data,ext)
    os.makedirs(IMAGES,mode=0o700,exist_ok=True)
    prune_images()
    path=os.path.join(IMAGES,time.strftime("%Y%m%d-%H%M%S-")+os.urandom(4).hex()+"."+ext)
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,"wb") as f: f.write(data)
    return {"path":path,"w":w,"h":h}
def is_board_image(p):
    return isinstance(p,str) and os.path.dirname(p)==IMAGES and re.fullmatch(r"[0-9]{8}-[0-9]{6}-[0-9a-f]{8}\.(png|jpg|gif|webp)",os.path.basename(p)) and os.path.isfile(p)
def dropped_file(uri):
    """a file:// URI from a drag (#72) -> the path of that regular file, or None. The page sends the URIs instead of the
    bytes when the browser gives it no File objects for a drag (WebKitGTK, webkit.org/b/271957)"""
    if not isinstance(uri,str) or len(uri)>4096: return None
    u=urlparse(uri)
    if u.scheme!="file" or u.netloc not in ("","localhost"): return None
    p=unquote(u.path)
    return p if p and "\0" not in p and os.path.isfile(p) else None
def pane_cwd(target):
    r=subprocess.run([*TMUX,"display","-p","-t",pane_of(target),"#{pane_current_path}"],capture_output=True,text=True)
    return r.stdout.strip() if r.returncode==0 else ""
SEL_AGE=120            # #207: a tmux buffer this many seconds old or younger can be "the selection just made"
SEL_MAX=64<<10
def fresh_selection(newest, screen, now):
    """#207: a plain drag in the terminal is Claude Code's own selection (or tmux copy mode); on release it runs
    `tmux load-buffer -w -`, so the text lands in tmux's newest paste buffer, while xterm.js has no selection and drops
    the OSC 52. newest = (created, text) of that buffer or None; screen = the pane's visible screen. The text counts as
    the selection only when it is recent and still on this pane's screen (whitespace ignored: Claude Code copies its
    logical lines, the screen shows them wrapped and indented). Anything else -> '' (never an older copy)."""
    if not newest: return ""
    created, text = newest
    if not isinstance(text, str) or not text.strip() or len(text) > SEL_MAX or not 0 <= now - created <= SEL_AGE: return ""
    flat = lambda x: re.sub(r"\s+", "", x)
    return text if flat(text) in flat(screen or "") else ""
def term_selection(target):
    r=subprocess.run([*TMUX,"list-buffers","-F","#{buffer_created} #{buffer_name}"],capture_output=True,text=True,timeout=5)
    first=(r.stdout.splitlines() or [""])[0].split(" ",1) if r.returncode==0 else []
    if len(first)!=2 or not first[0].isdigit(): return ""
    b=subprocess.run([*TMUX,"show-buffer","-b",first[1]],capture_output=True,timeout=5)
    c=subprocess.run([*TMUX,"capture-pane","-p","-t",pane_of(target)],capture_output=True,text=True,timeout=5)
    if b.returncode or c.returncode: return ""
    return fresh_selection((int(first[0]),b.stdout.decode("utf-8","replace")),c.stdout,time.time())
def local_path(p, cwd):
    """a path as printed in a terminal (#71): ~/…, absolute, or relative to the pane's directory -> absolute, or None"""
    if not isinstance(p,str) or not p or len(p)>1024 or "\0" in p: return None
    p=os.path.expanduser(p)
    if not os.path.isabs(p):
        if not cwd: return None
        p=os.path.join(cwd,p)
    p=os.path.normpath(p)
    return p if os.path.exists(p) else None
def open_path(p):
    """the file in its default app (xdg-open). An executable or a .desktop file is not opened, its folder is: xdg-open
    may run those"""
    if not os.path.isdir(p) and (os.access(p,os.X_OK) or p.endswith(".desktop")): p=os.path.dirname(p)
    q=subprocess.Popen(["xdg-open",p],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    threading.Thread(target=q.wait,daemon=True).start()
    return p
# #204: the Files panel. A directory is named by workspace + session (pid; its cwd from board.json, as /api/opendir) or by
# the workspace root, plus a path relative to that base; the page never names an absolute path. After every symlink is
# resolved the directory must still be inside the base, and no part of the relative path may start with "." (hidden
# entries are never listed, and ".." is refused before anything is resolved). One level per request, never recursive.
LS_MAX=1000             # entries per directory; past this the answer is cut and says so
def files_base(ws, pid, root):
    """(base directory, None) or (None, (http code, error))"""
    w=board()["workspaces"].get(str(ws or ""))
    if not isinstance(w,dict): return None,(404,"unknown workspace")
    if root:
        d=w.get("root") or ""
        if not d: return None,(404,"this workspace has no root directory")
    else:
        l=next((x for x in w.get("lines",[]) if str(x.get("pid") or "")==str(pid or "-")),None)
        d=l.get("cwd") if l else None
        if not d or not isinstance(d,str): return None,(404,"unknown session")
        d=os.path.normpath(os.path.join(w.get("root") or "",d))
    if not os.path.isabs(d): return None,(404,"unknown session")
    return d,None
def files_dir(ws, pid, root, rel):
    """(logical absolute path, real path, None) or (None, None, (http code, error)) for a path under a session's base"""
    base,err=files_base(ws,pid,root)
    if err: return None,None,err
    rel=rel if isinstance(rel,str) else ""
    if len(rel)>1024 or "\0" in rel or rel.startswith("/"): return None,None,(403,"outside this directory")
    parts=[x for x in rel.split("/") if x]
    if any(x.startswith(".") for x in parts): return None,None,(403,"outside this directory")
    rb=os.path.realpath(base); rp=os.path.realpath(os.path.join(rb,*parts))
    if rp!=rb and not rp.startswith(rb.rstrip("/")+"/"): return None,None,(403,"outside this directory")
    return os.path.join(base,*parts),rp,None
def list_dir(real):
    """one level of a directory, hidden entries left out: name, folder or not, size, mtime, symlink or not"""
    out=[]; cut=False
    with os.scandir(real) as it:
        for e in it:
            if e.name.startswith("."): continue
            if len(out)>=LS_MAX: cut=True; break
            try: st=e.stat()
            except OSError: st=e.stat(follow_symlinks=False)   # a broken symlink: its own size and time
            try: isd=e.is_dir()
            except OSError: isd=False
            out.append({"n":e.name,"d":isd,"s":0 if isd else st.st_size,"m":int(st.st_mtime),"l":e.is_symlink()})
    return out,cut
# #206: one file of the Files panel, read only, for a file tab on the board. Named and checked exactly as /api/ls names a
# directory (files_dir). What it is comes from its bytes, not its name: an image by its magic number (an .svg must also
# start like an SVG document), text when it has no NUL byte and decodes as UTF-8, anything else is binary. Text comes
# back inside JSON (an .html file is a string here; as a page only from /api/preview, below); an image's bytes come only from ?raw=1, with nosniff and,
# for SVG, a sandboxing CSP, so a navigated-to SVG runs no script. Past the size limit only the file's facts come back.
FILE_TEXT_MAX=2<<20     # text shown up to 2 MB
FILE_IMG_MAX=20<<20     # images up to 20 MB
IMG_MAGIC=((b"\x89PNG\r\n\x1a\n","image/png"),(b"\xff\xd8\xff","image/jpeg"),(b"GIF87a","image/gif"),(b"GIF89a","image/gif"))
def sniff_image(head, name):
    """the image type these first bytes are, or None. SVG only for a .svg whose text starts as an XML / SVG document"""
    for m,t in IMG_MAGIC:
        if head.startswith(m): return t
    if head[:4]==b"RIFF" and head[8:12]==b"WEBP": return "image/webp"
    if name.lower().endswith(".svg") and b"\0" not in head:
        h=head.lstrip(b"\xef\xbb\xbf \t\r\n").lower()
        if (h.startswith(b"<?xml") or h.startswith(b"<svg") or h.startswith(b"<!--") or h.startswith(b"<!doctype svg")) and b"<svg" in h: return "image/svg+xml"
    return None
def read_file(real, name):
    """(facts, bytes or None): kind is text / image / binary / large; text carries its content, an image only its type
    (its bytes are the second value, for ?raw=1)"""
    st=os.stat(real)
    info={"name":name,"s":st.st_size,"m":st.st_mtime}
    with open(real,"rb") as f:
        head=f.read(8192)
        img=sniff_image(head,name)
        lim=FILE_IMG_MAX if img else FILE_TEXT_MAX
        if st.st_size>lim: return {**info,"kind":"large","max":lim,**({"mime":img} if img else {})},None
        data=head+f.read(lim+1-len(head))
    if len(data)>lim: return {**info,"kind":"large","max":lim},None   # grew while being read
    if img: return {**info,"kind":"image","mime":img},data
    if b"\0" in data: return {**info,"kind":"binary"},None
    try: text=data.decode("utf-8")
    except UnicodeDecodeError: return {**info,"kind":"binary"},None
    return {**info,"kind":"text","text":text},None
# An .html file shown as the page it is. Its scripts run, so it must reach nothing of the board: the frame and the CSP
# below both sandbox it without allow-same-origin (an opaque origin: no board DOM, no reading of any answer), and the CSP
# lets it load only inline code, files of its own base and https: (as a browser would), so no request of its scripts
# reaches the board, the terminals or another local port. The frame's own requests for the pictures and styles beside it
# are cross-site to own_page(), hence a signed address: /api/preview/<base>.<mac>/<path>. Only /api/file, which answers
# the board's own page alone, hands one out; it names one base, files_dir checks every request, and it ends with the
# server's process.
PREVIEW="/api/preview/"; PREVIEW_KEY=os.urandom(32)
FILE_HTML_MAX=20<<20    # a page with its plotting library inside is several MB; its source is still shown only up to FILE_TEXT_MAX
PREVIEW_TYPES={".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".woff2":"font/woff2",".woff":"font/woff",".ttf":"font/ttf",".otf":"font/otf"}   # beside images, by their bytes
def is_html(name): return name.lower().endswith((".html",".htm"))
def preview_mac(b): return hmac.new(PREVIEW_KEY,b.encode(),hashlib.sha256).hexdigest()[:32]
def preview_url(ws, pid, root, rel):
    b=base64.urlsafe_b64encode(json.dumps([ws,pid,root]).encode()).decode().rstrip("=")
    return PREVIEW+b+"."+preview_mac(b)+"/"+quote("/".join(x for x in rel.split("/") if x))
def preview_parse(path):
    """(ws, pid, root), its signed prefix, the relative path; None when the signature is not ours"""
    tick,_,rel=path[len(PREVIEW):].partition("/"); b,_,mac=tick.partition(".")
    if not hmac.compare_digest(mac.encode(),preview_mac(b).encode()): return None
    return tuple(json.loads(base64.urlsafe_b64decode(b+"="*(-len(b)%4)))),PREVIEW+tick+"/",unquote(rel)
def preview_csp(base):
    own=f"https: data: blob: {base}"
    return "; ".join(("default-src 'none'",f"script-src 'unsafe-inline' 'unsafe-eval' {own}",f"style-src 'unsafe-inline' {own}",f"img-src {own}",f"font-src {own}",
        "media-src https: data: blob:","connect-src https: data: blob:","worker-src blob:","frame-src 'none'","object-src 'none'","base-uri 'none'","form-action 'none'","frame-ancestors 'self'","sandbox allow-scripts"))
# a clicked link is told to the board's page (FileView), which opens it: the frame itself goes nowhere. Anchors in the page
# and clicks the page handles itself are left alone. First in the document, after the doctype (before it: quirks mode).
PREVIEW_JS=b"""<script>(()=>{const h=e=>{if(e.defaultPrevented||e.button>1)return;const a=e.composedPath().find(x=>x instanceof Element&&x.matches('a,area'));if(!a)return;
const r=a.getAttribute('href')??a.getAttribute('xlink:href');if(r==null)return;let u;try{u=new URL(r,document.baseURI)}catch{return}
if(u.protocol==='javascript:'||(u.hash||r==='#')&&u.href.split('#')[0]===location.href.split('#')[0])return;
e.preventDefault();parent.postMessage({csbLink:u.href},'*')};addEventListener('click',h);addEventListener('auxclick',h);document.currentScript.remove()})()</script>"""
DOCTYPE=re.compile(rb"\A(?:\xef\xbb\xbf)?\s*(?:<!--.*?-->\s*)*<!doctype[^>]*>",re.I|re.S)
def preview_page(data):
    m=DOCTYPE.match(data); i=m.end() if m else 0
    return data[:i]+PREVIEW_JS+data[i:]
def paste(target, text):
    """one bracketed paste into the pane: newlines stay newlines, and Claude Code turns a pasted image path into [Image #N]"""
    buf=f"csb-{os.getpid()}-{threading.get_ident()}"
    try:
        subprocess.run([*TMUX,"load-buffer","-b",buf,"-"],input=text.encode(),check=True)
        subprocess.run([*TMUX,"paste-buffer","-p","-d","-b",buf,"-t",target],check=True)
    finally: subprocess.run([*TMUX,"delete-buffer","-b",buf],capture_output=True)
CS_STATE=os.environ.get("CS_STATE_DIR") or os.path.expanduser("~/.local/state/cs")
# #135: every hourly health reading lives in one directory, written by the head workspace's ws-sweep; CSB_HEALTH_DIR
# names it (set in the server's environment, e.g. a systemd drop-in for csb-server.service). Unset: no directory is
# read and every health reading is null, as is a missing directory or file: not an error, the page shows nothing.
HEALTH_DIR=os.environ.get("CSB_HEALTH_DIR") or None
def health_json(name):
    if not HEALTH_DIR: return None
    try:
        with open(os.path.join(HEALTH_DIR,name),encoding="utf-8") as f: j=json.load(f)
        return j if isinstance(j,dict) else None
    except (OSError,ValueError): return None
# #112: fd count of the Electron renderers, written hourly by the head workspace's ws-sweep (cron :17) — the server
# does not scan /proc itself. Missing or unreadable file = null, and the page shows nothing.
BOARD_FD=os.environ.get("CSB_BOARD_FD") or (os.path.join(HEALTH_DIR,"board-fd.json") if HEALTH_DIR else None)
def renderer_fd():
    if not BOARD_FD: return None
    try:
        with open(BOARD_FD,encoding="utf-8") as f: j=json.load(f)
        return {"max":j.get("max"),"warn":bool(j.get("warn")),"ts":j.get("ts")}
    except (OSError,ValueError,AttributeError): return None
# #113 (B98): processes stuck in D state (or bfs leftovers) inside tmux-claude-*, written hourly by the same ws-sweep run
# — again no /proc scan here. A D-state process cannot be killed and makes hibernate fail.
STUCK=os.environ.get("CSB_STUCK_PROCS") or (os.path.join(HEALTH_DIR,"stuck-procs.json") if HEALTH_DIR else None)
def stuck_procs():
    if not STUCK: return None
    try:
        with open(STUCK,encoding="utf-8") as f: j=json.load(f)
        n=int(j.get("count") or 0); p=(j.get("procs") or [{}])[0] if n else {}
        r={"count":n,"warn":n>0,"ts":j.get("ts"),"comm":p.get("comm"),"state":p.get("state"),"etime_h":p.get("etime_h")}
        # #148: the reading now says whose process it is, what it waits on, for how long, and what to do; the card shows that
        for k in ("pid","session","workspace","cause","wchan","d_h","samples","mount","fstype","advice","cmds"):
            if p.get(k) is not None: r[k]=p[k]
        return r
    except (OSError,ValueError,AttributeError,TypeError,IndexError): return None
# #135: three more readings from the same directory. guard-integrity = cs-guard scripts / links / settings hooks differ
# from the baseline only a person rewrites (`integrity --accept`, B47); claude-backup = restic / mirror age (>2 h warns);
# beacon-lint = per workspace beacon problems, keyed here by the workspace root (the parent of its _beacons).
def guard_integrity():
    j=health_json("guard-integrity.json")
    if j is None: return None
    try:
        bad=[{"path":i.get("path"),"status":i.get("status")} for i in (j.get("items") or []) if i.get("status")!="ok"]
        return {"changed":bool(j.get("changed")),"items":bad,"ts":j.get("ts"),"baseline_ts":j.get("baseline_ts")}
    except (AttributeError,TypeError): return None
def claude_backup():
    j=health_json("claude-backup.json")
    if j is None: return None
    try:
        ages={k:j.get(k) for k in ("restic_age_h","mirror_age_h","mirror_commit_age_h")}
        # #240: mirror_commit_age_h is info only: no new commit just means ~/.claude did not change; the sweep ignores it too
        old=[k for k in ("restic_age_h","mirror_age_h") if isinstance(ages[k],(int,float)) and ages[k]>2]
        try: rage=round((time.time()-datetime.datetime.fromisoformat(j["ts"]).timestamp())/3600,1)
        except (KeyError,TypeError,ValueError): rage=None
        stale=rage is not None and rage>3        # the hourly sweep itself stopped: the ages above are frozen
        # #152: the sweep marks a reading taken while the backups catch up after a wake (same second as the sweep):
        # nothing lights for that one reading. The sweep ends it by itself on the next reading; a reading that went
        # old (the sweep stopped) is not excused.
        pending=j.get("pending") is True and not stale
        warn=stale or (not pending and (bool(j.get("warn")) or bool(old) or j.get("mirror_run_ok") is False))
        return {"warn":warn,"pending":pending,**ages,"mirror_run_ok":j.get("mirror_run_ok"),"ts":j.get("ts"),"reading_age_h":rage,"stale":stale}
    except (AttributeError,TypeError): return None
LINT_KEYS=("level","dead","dead_suspect","over","stored_values","pending","pending_14d","oldest_pending_d","off_layout")
def beacon_lint():
    j=health_json("beacon-lint.json")
    if j is None: return None
    try:
        out={}
        for name,v in (j.get("instances") or {}).items():
            if not isinstance(v,dict) or not v.get("beacons"): continue
            out[os.path.dirname(os.path.normpath(v["beacons"]))]={"name":name,**{k:v.get(k) for k in LINT_KEYS}}
        return {"ts":j.get("ts"),"by_root":out}
    except (AttributeError,TypeError): return None
def frozen():
    """#157: the frozen files and the release baseline of the controller-staff skill, read hourly by the same sweep;
    `warn` counts the checks that are not ok. Only the checks that failed are passed on."""
    j=health_json("frozen.json")
    if j is None: return None
    try:
        bad=[{"check":i.get("check"),"status":i.get("status"),"detail":str(i.get("detail") or "")[:200]} for i in (j.get("items") or []) if i.get("status")!="ok"]
        return {"warn":bool(j.get("warn")) or bool(bad),"items":bad,"ts":j.get("ts"),"baseline_ts":j.get("baseline_ts")}
    except (AttributeError,TypeError): return None
def auto_sleep():
    """B264 step 3: the last automatic-sleep round of the head's ws-sweep (hourly): the mode (list = names only, nothing
    put to sleep), and who it would put / put to sleep, who it skipped and why. Only the fields the page shows."""
    j=health_json("auto-sleep.json")
    if j is None: return None
    try:
        row=lambda x: {k:x.get(k) for k in ("workspace","role","name","idle_days","why","reason")}
        return {"ts":j.get("ts"),"mode":j.get("mode"),"days":j.get("auto_sleep_days"),"expire_days":j.get("expire_days"),
                **{k:[row(x) for x in (j.get(k) or []) if isinstance(x,dict)][:200] for k in ("would_sleep","slept","skipped","deferred")}}
    except (AttributeError,TypeError): return None
SESS_ENV=os.environ.get("CSB_SESSIONS")   # tests: another registry directory
def live_lines():
    """#150: what Claude Code's own registry says about every session right now, for the page's 5 s health poll, so a
    line's activity does not wait for the collector's round plus the page's 30 s fetch of board.json. Read-only and
    stateless: one small file per session, nothing kept, nothing logged. `at` is the time of the collector's last
    round (board.json's mtime, ms): a status that moved after it tells the page that `fresh` in board.json is stale."""
    d=SESS_ENV or SESS; out={}
    try: names=os.listdir(d)
    except OSError: names=[]
    for f in names:
        if not f.endswith(".json"): continue
        try:
            with open(os.path.join(d,f),encoding="utf-8") as h: s=json.load(h)
        except (OSError,ValueError): continue            # being rewritten, or gone: the next poll reads it
        if isinstance(s,dict) and s.get("pid") and s.get("sessionId") and s.get("status"):
            out[str(s["pid"])]={"sid":s["sessionId"],"status":s["status"],"t":s.get("statusUpdatedAt") or 0,"what":s.get("waitingFor")}
    try: at=int(os.stat(os.path.join(ROOT,"board.json")).st_mtime*1000)
    except OSError: at=0
    return {"at":at,"lines":out}
def running(pid):
    """is this process still there? Signal 0 checks without sending anything; portable (no /proc on macOS)"""
    try: os.kill(pid,0); return True
    except ProcessLookupError: return False
    except PermissionError: return True             # someone else's process holds the pid now: not ours to judge
    except (OverflowError,ValueError,TypeError): return True
def exited(b):
    """#168: pids of the lines in board.json whose claude process has ended since the collector's round, so the page
    drops them (their tab goes back to the Overview) within one health poll, not a collector round plus a 30 s fetch.
    A reused pid reads as still running: the collector's next round settles that one, as before. A pid a restart (#36)
    is moving to a new process is not listed: the page's own copy of the restarts is up to 30 s old, and another board
    window would otherwise close that session's tab while it restarts (review of #168)."""
    try: moving={j.get("oldpid") for j in restart.recent_jobs()}
    except Exception as e: swallowed("exited.moving",e); moving=set()
    out=[]
    for w in (b.get("workspaces") or {}).values():
        for l in ((w or {}).get("lines") or []) if isinstance(w,dict) else []:
            p=l.get("pid") if isinstance(l,dict) else None
            if isinstance(p,int) and p>1 and p not in moving and not running(p): out.append(p)
    return sorted(set(out))
def ever_seen():
    """#125: has this machine ever had Claude lines? An outage marker or log, a restore manifest (cs-restore snapshot), or
    lines in board.json. False on a fresh install: "tmux is down" then means "never started", not "everything died"."""
    if any(os.path.exists(os.path.join(CS_STATE,f)) for f in ("outage.pending","outages.log")): return True
    try:
        if os.listdir(os.path.join(CS_STATE,"manifest")): return True
    except OSError: pass
    return any((w or {}).get("lines") for w in (board().get("workspaces") or {}).values() if isinstance(w,dict))
HEALTH_TTL=4.0   # s (#151); below the page's 5 s poll, so one window alone never gets a kept answer, and wide enough that
                 # windows polling up to 4 s apart (measured phases: 0 / 1.2 / 2.9 s) share one probe
_health_lock=threading.Lock(); _health_at=0.0; _health_kept=None
def health():
    """#151: every board window asks this every 5 s and the answer is the same for all of them, so everything that is
    not a line's live status is computed once per HEALTH_TTL and shared: the tmux probe (a bash wrapper plus tmux,
    two processes a call), two parses of board.json and five health readings. A second window therefore sees `up`,
    `outage` and the error counts at most HEALTH_TTL late. `live` (#150) is read on every call and never kept: it is
    what makes a line's activity show within one poll. The lock is held while computing, so windows asking at the
    same moment share one probe instead of starting one each."""
    global _health_at,_health_kept
    with _health_lock:
        if _health_kept is None or time.monotonic()-_health_at>=HEALTH_TTL:
            _health_kept=health_shared(); _health_at=time.monotonic()
        kept=_health_kept
    return {**kept,"live":live_lines()}
# B302: the command that starts this board: an installed .deb has only `csb-board` on PATH, which links `board` into a
# per-user root (packaging/csb-board); a checkout has the file itself
BOARD_CMD="csb-board" if os.path.islink(os.path.join(ROOT,"board")) else "board"
def health_shared():
    """is the main tmux server up, and is an outage recorded that nobody restored yet (#54)? The marker is written by
    cs-outage-alert (~/.claude/tools/cs-guard, the side monitor) and cleared by `cs-restore run` or `cs-restore ack`."""
    tmux="installed"
    try:
        r=subprocess.run([*TMUX,"list-sessions","-F","#S"],capture_output=True,text=True,timeout=3)
        up,n=r.returncode==0,len(r.stdout.split()) if r.returncode==0 else 0
    except subprocess.TimeoutExpired: up,n=None,0            # a hung server: neither up nor down
    except FileNotFoundError: up,n,tmux=False,0,"missing"     # #237 (B301): no tmux on this machine is a state, not a failure
    try: pend=open(os.path.join(CS_STATE,"outage.pending"),encoding="utf-8").read().strip() or "?"
    except OSError: pend=None
    # #100: swallowed errors, the server's since it started plus the collector's last round (written into board.json);
    # recent = server ones in the last 10 min + the collector's last round, which is what lights the red bar
    b=board(); ce=b.get("errors") or {}
    with _err_lock:
        errs={"server."+k:v for k,v in _errs.items()}; skips={"server."+k:v for k,v in _skips.items()}
        recent=sum(1 for t in _err_ts if t>time.time()-600); last=_last_err
    errs.update({"collector."+k:v for k,v in (ce.get("swallowed") or {}).items()})
    skips.update({"collector."+k:v for k,v in (ce.get("skipped") or {}).items()})
    cl=ce.get("last_error")
    if cl and (not last or cl.get("ts",0)>last["ts"]): last=cl
    return {"socket":SOCKET,"board_cmd":BOARD_CMD,"up":up,"tmux":tmux,"sessions":n,"outage":pend,"errors":errs,"skipped":skips,
            "recent_errors":recent+sum((ce.get("swallowed") or {}).values()),"last_error":last,"renderer_fd":renderer_fd(),"stuck_procs":stuck_procs(),
            "guard_integrity":guard_integrity(),"claude_backup":claude_backup(),"beacon_lint":beacon_lint(),   # #135
            "frozen":frozen(),   # #157
            "auto_sleep":auto_sleep(),   # B264 step 3
            "exited":exited(b),   # #168
            "ever_seen":ever_seen(),"restore_available":bool(shutil.which("cs-restore"))}   # #125
class NotAtPrompt(Exception): pass
def at_prompt(pane):
    """why the pane cannot take a Chat send now, or None (#52). Every send ends in Enter: in a permission dialog, a
    menu or a /resume list that Enter picks the highlighted option and the typed text is dropped. Uses the restart
    checks: the input box must be on screen, and not the one of the session list (it starts a new session)."""
    if restart.agent_view(pane): return "the pane shows Claude Code's session list, not this session's prompt"
    if restart.input_box(pane) is None: return "the session is not at its prompt (a permission dialog or menu is open?): answer it in the Terminal view, then send again"
    return None
def send_text(target, text, context="", images=()):
    """Type text into a tmux pane as a user would: literal text first, Enter as a separate keystroke.
    context (attached selection, #8) goes in first as one bracketed paste, so its newlines are not Enters and
    Claude Code records it as <pasted_content>; the typed text stays the user's own words, outside the paste.
    images (paths from save_image, #43) are pasted one by one after the context, each becoming [Image #N]. Each paste
    ends in a space (#48): at Claude Code's prompt the space is absorbed next to [Image #N], but a pane that is not at
    that prompt (a shell, a dialog) would otherwise get the paths and the text run together into one string."""
    text=text.replace("\r","").replace("\n"," ")          # typed text: single line, as before
    target=pane_of(target)
    why=at_prompt(target)
    if why: raise NotAtPrompt(why)
    context=re.sub(r"[\x00-\x08\x0b-\x1f\x7f]","",context).strip("\n")   # no ESC etc.: ESC[201~ would end the paste early
    if context: paste(target,context+"\n\n"); time.sleep(0.4)
    for p in images: paste(target,p+" "); time.sleep(0.4) # Claude Code reads the file now: wait before the next one
    if text: subprocess.run([*TMUX,"send-keys","-t",target,"-l","--",tmux_arg(text)],check=True)   # a final ';' and a leading '-' are text too
    time.sleep(0.25)
    why=at_prompt(target)                                 # again: a dialog may have opened while the keys went in
    if why: raise NotAtPrompt(why+" (nothing was submitted)")
    subprocess.run([*TMUX,"send-keys","-t",target,"Enter"],check=True)
# Board windows on other desktops (#57): the GNOME extension window-calls lists and activates windows, which a page
# cannot do on Wayland. A page that should come forward puts a one-off token in its title and asks for it by token.
WC=["gdbus","call","--session","--dest","org.gnome.Shell","--object-path","/org/gnome/Shell/Extensions/Windows","--method"]
def windows():
    """the desktop's windows (dicts with id, title, ...), or None without window-calls"""
    try:
        r=subprocess.run([*WC,"org.gnome.Shell.Extensions.Windows.List"],capture_output=True,text=True,timeout=3)
        return json.loads(ast.literal_eval(r.stdout.strip())[0]) if r.returncode==0 else None
    except Exception as e: swallowed("windows",e); return None
def raise_window(token):
    """activate the window whose title carries token (switching desktop if needed); an error text, or None"""
    for _ in range(20):                                     # the new title reaches the shell a few ms after the page set it
        ws=windows()
        if ws is None: return "the GNOME extension window-calls is not available"
        w=next((w for w in ws if token in (w.get("title") or "")),None)
        if w:
            r=subprocess.run([*WC,"org.gnome.Shell.Extensions.Windows.Activate",str(w["id"])],capture_output=True,text=True,timeout=3)
            return None if r.returncode==0 else (r.stderr.strip() or "activate failed")
        time.sleep(.1)
    return "window not found"
def open_window(ws, target):
    """a new board window on the current desktop, locked to ws and opening target: an Electron window (#88), the only
    window host (#233). The launcher hands the URL over to the running host and exits"""
    url=f"http://127.0.0.1:{PORT}/app.html#ws={quote(ws,safe='')}&lock=1"+(f"&t={quote(target,safe='')}" if target else "")
    # Through a transient user unit, as `board open` does: should the running host have just quit, this call becomes the
    # host itself, and must not live in csb-server's cgroup (it would die with `board down` / `board up`).
    el=[os.path.join(ROOT,"electron","node_modules","electron","dist","electron"),os.path.join(ROOT,"electron"),url]
    r=subprocess.run(["systemd-run","--user","--quiet","--collect",f"--unit=csb-electron-{time.time_ns()}","--description=Controller-Staff Board window (Electron)",
                      "-E",f"PATH={os.environ.get('PATH','')}","--",*el],capture_output=True,text=True,timeout=10)
    if r.returncode==0: return
    p=subprocess.Popen(el,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)   # no user manager: a plain child, as in `board`
    threading.Thread(target=p.wait,daemon=True).start()     # reap it
VIEW_DIR=os.path.join(os.environ.get("XDG_RUNTIME_DIR") or f"/tmp/csb-{os.getuid()}","controller-staff-board")
VIEW_LOCK=threading.Lock()
def write_viewing(line, wid):
    with VIEW_LOCK: _write_viewing(line, wid)
def _write_viewing(line, wid):
    """the session the user is looking at on the board (#61), for the notify hook (rule J): the page posts it every 5 s
    while a session tab is shown in a focused window, and an empty target when that stops. An empty target from another
    window than the last one does not clear it: that window was not the one being looked at."""
    os.makedirs(VIEW_DIR,mode=0o700,exist_ok=True)
    path=os.path.join(VIEW_DIR,"viewing.json")
    if not line:
        try:
            with open(path) as f:
                if json.load(f).get("wid") not in (wid,None): return
        except Exception as e: swallowed("viewing",e)
    rec={"ts":time.time(),"wid":wid,**({k:line.get(k) for k in ("target","pid","sid","name")} if line else {"target":None,"pid":None})}
    tmp=f"{path}.{os.getpid()}.{threading.get_ident()}"
    with open(tmp,"w") as f: json.dump(rec,f)
    os.replace(tmp,path)
# The page / and /app.html answer with: the React front end (web/dist/, built and committed; B78). /app.html stays the
# URL every window opens (board open, the hosts, /api/window, saved windows); the single-file page it used to be is gone (#115).
PAGES={"/":"/web/dist/index.html","/app.html":"/web/dist/index.html"}
class H(SimpleHTTPRequestHandler):
    def __init__(self,*a,**k): super().__init__(*a,directory=ROOT,**k)
    def log_message(self,*a): pass
    def reply(self, code, obj):
        body=json.dumps(obj,ensure_ascii=False).encode()
        self.send_response(code); self.send_header("Content-Type","application/json; charset=utf-8"); self.send_header("Cache-Control","no-store"); self.send_header("Content-Length",str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_POST(self):
        u=urlparse(self.path)
        if u.path not in ("/api/send","/api/focus","/api/restart","/api/image","/api/raise","/api/window","/api/viewing","/api/paths","/api/open","/api/opendir","/api/act","/api/pick","/api/star","/api/termsel"): return self.reply(404,{"error":"not found"})
        # #157: a request with no Origin header is refused too. Every POST a browser page makes carries one, so the
        # board's own windows are unaffected; what it shuts out is a plain `curl` from any process on the machine.
        if self.headers.get("Origin") not in (f"http://127.0.0.1:{PORT}",f"http://localhost:{PORT}"): return self.reply(403,{"error":"bad origin"})
        if u.path=="/api/act": return self.act()
        if u.path=="/api/pick": return self.pick()
        if u.path=="/api/image":   # body = the image bytes (#43), or JSON {"uri":"file://…"} to copy a dropped file (#72); answers the saved file's path
            if (self.headers.get("Content-Type") or "").split(";")[0].strip()=="application/json":
                try: req=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))) or b"{}")
                except Exception: return self.reply(400,{"error":"bad json"})
                p=dropped_file(req.get("uri"))
                if not p: return self.reply(400,{"error":"not a local file"})
                try:
                    if os.path.getsize(p)>IMG_MAX: return self.reply(413,{"error":f"images up to {IMG_MAX>>20} MB"})
                    with open(p,"rb") as fh: return self.reply(200,save_image(fh.read()))
                except ValueError as e: return self.reply(415,{"error":str(e)})
                except OSError as e: return self.reply(500,{"error":str(e)})
            try: n=int(self.headers.get("Content-Length","0") or 0)
            except ValueError: return self.reply(400,{"error":"bad length"})
            if n<=0: return self.reply(400,{"error":"empty image"})
            if n>IMG_MAX:   # read the body first: closing with it unread resets the connection and the page sees no answer (#47)
                left=min(n,4*IMG_MAX)
                while left>0:
                    b=self.rfile.read(min(left,1<<20))
                    if not b: break
                    left-=len(b)
                if n>4*IMG_MAX: self.close_connection=True
                return self.reply(413,{"error":f"images up to {IMG_MAX>>20} MB"})
            try: return self.reply(200,save_image(self.rfile.read(n)))
            except ValueError as e: return self.reply(415,{"error":str(e)})
            except OSError as e: return self.reply(500,{"error":str(e)})
        try: req=json.loads(self.rfile.read(int(self.headers.get("Content-Length","0"))) or b"{}")
        except Exception: return self.reply(400,{"error":"bad json"})
        target=str(req.get("target","")); text=str(req.get("text","")).strip(); context=str(req.get("context","")).strip()
        images=req.get("images") or []
        if not isinstance(images,list) or not all(is_board_image(p) for p in images): return self.reply(400,{"error":"unknown image"})
        if len(images)>IMG_PER_MSG: return self.reply(400,{"error":f"up to {IMG_PER_MSG} images per message"})
        if u.path=="/api/star":     # star or unstar a prompt in the Chat outline (#190): {key: session id, ts, on}
            key=str(req.get("key","")); ts=str(req.get("ts",""))
            if not SID_RX.fullmatch(key) or not TS_OK.fullmatch(ts) or not transcript_by_id(key): return self.reply(400,{"error":"unknown prompt"})
            try: return self.reply(200,{"stars":set_star(key,ts,bool(req.get("on")))})
            except OSError as e: return self.reply(500,{"error":str(e)})
        if u.path=="/api/opendir" and ("path" in req or req.get("root")):   # #204: the Files panel's "Show in file manager": a
            # folder under the session's directory or the workspace root, checked as /api/ls checks it; a file -> its folder
            d,rp,err=files_dir(req.get("ws"),req.get("pid"),bool(req.get("root")),req.get("path",""))
            if err: return self.reply(err[0],{"error":err[1]})
            if not os.path.exists(rp): return self.reply(404,{"error":"gone","dir":d})
            if not os.path.isdir(rp): d=os.path.dirname(d)
            try: return self.reply(200,{"opened":open_path(d)})
            except OSError as e: return self.reply(500,{"error":str(e)})
        if u.path=="/api/opendir":  # a session's working directory in the file manager (#194). The page names the session
                                    # (workspace + pid), never a path: the directory is the cwd board.json lists for it, relative to the
            # workspace root ("." = the root; the "other" workspace has root "" and absolute cwds)
            w=board()["workspaces"].get(str(req.get("ws","")))
            l=next((x for x in (w or {}).get("lines",[]) if str(x.get("pid") or "")==str(req.get("pid") or "-")),None)
            d=l.get("cwd") if l else None
            if not d or not isinstance(d,str): return self.reply(404,{"error":"unknown session"})   # 404 as with a path (files_dir)
            d=os.path.normpath(os.path.join(w.get("root") or "",d))
            if not os.path.isabs(d): return self.reply(404,{"error":"unknown session"})
            if not os.path.isdir(d): return self.reply(404,{"error":"gone","dir":d})
            try: return self.reply(200,{"opened":open_path(d)})
            except OSError as e: return self.reply(500,{"error":str(e)})
        if u.path=="/api/raise":    # bring a board window forward: its title carries this token (#57)
            tok=str(req.get("token",""))
            if not re.fullmatch(r"csb-raise-[a-z0-9]{4,40}",tok): return self.reply(400,{"error":"bad token"})
            err=raise_window(tok)
            return self.reply(502,{"error":err}) if err else self.reply(200,{"ok":True})
        if u.path=="/api/window":   # a new board window locked to a workspace, opening one of its sessions (#57)
            w=board()["workspaces"].get(str(req.get("ws","")))
            if not w: return self.reply(400,{"error":"unknown workspace"})
            if target and target not in {l.get("target") for l in w["lines"]}: return self.reply(400,{"error":"unknown target"})
            try: open_window(str(req["ws"]),target); return self.reply(200,{"ok":True})   # the page's "host" field is ignored (#233)
            except OSError as e: return self.reply(500,{"error":str(e)})
        if u.path=="/api/viewing":  # which session the user is looking at, for the notify hook (#61)
            wid=str(req.get("wid",""))[:40]; line=None
            if target:
                ws,line=line_by_target(target)
                if not line: return self.reply(400,{"error":"unknown target"})
            try: write_viewing(line,wid); return self.reply(200,{"ok":True})
            except Exception as e: return self.reply(500,{"error":str(e)})
        if target not in known_targets(): return self.reply(400,{"error":"unknown target"})
        if u.path=="/api/paths":    # which of these strings printed in the terminal are existing files (#71); folders are
                                    # left out: the status line's directory and `cd` targets are not what the user wants to open
            ps=req.get("paths") or []
            if not isinstance(ps,list) or len(ps)>64: return self.reply(400,{"error":"bad paths"})
            cwd=pane_cwd(target)
            return self.reply(200,{"found":{p:{"abs":a} for p in ps if (a:=local_path(p,cwd)) and os.path.isfile(a)}})
        if u.path=="/api/termsel":  # the selection Claude Code just made in this pane, from tmux's newest buffer (#207)
            try: return self.reply(200,{"text":term_selection(target)})
            except (OSError,subprocess.SubprocessError): return self.reply(200,{"text":""})
        if u.path=="/api/open":     # open one of them in its default app (#71)
            a=local_path(req.get("path"),pane_cwd(target))
            if not a: return self.reply(404,{"error":"no such file: "+str(req.get("path",""))[:200]})
            try: return self.reply(200,{"opened":open_path(a)})
            except OSError as e: return self.reply(500,{"error":str(e)})
        if u.path=="/api/restart":   # restart a session onto the installed build, same conversation (#36)
            ws,line=line_by_target(target)
            if not line or str(line.get("pid"))!=str(req.get("pid")): return self.reply(409,{"error":"the session at this pane changed; reload"})
            if restarting(target) or not restart.lock_free(): return self.reply(409,{"error":"another restart is running"})
            fp=line.get("front") or line["pid"]     # the pane's process: an attach client for an attached background session (#50)
            c=restart.check(fp,target,ws)
            if not c["ok"]: return self.reply(409,{"error":c["reason"]})
            return self.reply(200,{"job":restart.start(fp,target,ws,line["pid"])})
        if restarting(target): return self.reply(409,{"error":"this session is being restarted"})
        if u.path=="/api/focus":   # make the tab's pane the active one of its window, so the terminal view types into it (#28)
            r=subprocess.run([*TMUX,"select-pane","-Z","-t",pane_of(target)],capture_output=True,text=True)   # -Z: keep a zoomed window zoomed
            return self.reply(200,{"ok":True}) if r.returncode==0 else self.reply(500,{"error":r.stderr.strip()})
        if not text and not context and not images: return self.reply(400,{"error":"empty"})
        try: send_text(target,text,context,images); return self.reply(200,{"ok":True})
        except NotAtPrompt as e: return self.reply(409,{"error":str(e)})
        except Exception as e: return self.reply(500,{"error":str(e)})
    def own_page(self):
        """#204: a GET from the board's own page: Host is this machine (a DNS-rebound name is not), and the browser says
        same-origin (Sec-Fetch-Site) or sends the board's Origin. A plain curl, or a page on another site, is neither."""
        host=(self.headers.get("Host") or "").rsplit(":",1)[0]
        if host not in ("127.0.0.1","localhost"): return False
        return self.headers.get("Sec-Fetch-Site")=="same-origin" or self.headers.get("Origin") in (f"http://127.0.0.1:{PORT}",f"http://localhost:{PORT}")
    def file(self, u):
        """#206: GET /api/file?ws=&pid=|root=1&path=[&meta=1|&raw=1]: one file under a session's directory or the workspace
        root, checked as /api/ls checks a folder. JSON: its facts (name, size, mtime, path) and kind, text with its content;
        meta=1 only the facts (the tab asks this when it is shown again, to say the file changed); raw=1 an image's bytes.
        Every answer carries nosniff; nothing here writes."""
        def j(code, obj):
            body=json.dumps(obj,ensure_ascii=False).encode()
            self.send_response(code); self.send_header("Content-Type","application/json; charset=utf-8"); self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Cache-Control","no-store"); self.send_header("Content-Length",str(len(body))); self.end_headers(); self.wfile.write(body)
        if not self.own_page(): return j(403,{"error":"bad origin"})
        q=parse_qs(u.query); one=lambda k: (q.get(k) or [""])[0]
        d,rp,err=files_dir(one("ws"),one("pid"),one("root")=="1",one("path"))
        if err: return j(err[0],{"error":err[1]})
        if not one("path").strip("/"): return j(400,{"error":"not a file","path":d})
        if not os.path.exists(rp): return j(404,{"error":"gone","path":d})
        if not os.path.isfile(rp): return j(400,{"error":"not a file","path":d})
        try:
            if one("meta")=="1":
                st=os.stat(rp); return j(200,{"name":os.path.basename(d),"s":st.st_size,"m":st.st_mtime,"path":d})
            info,data=read_file(rp,os.path.basename(d))
        except OSError as e: return j(403 if isinstance(e,PermissionError) else 500,{"error":type(e).__name__,"path":d})
        if one("raw")!="1":
            if is_html(info["name"]) and info["kind"] in ("text","large") and info["s"]<=FILE_HTML_MAX: info["preview"]=preview_url(one("ws"),one("pid"),one("root")=="1",one("path"))
            return j(200,{**info,"path":d})
        if info["kind"]!="image" or data is None: return j(415,{"error":"only an image is sent as itself","kind":info["kind"]})
        self.send_response(200); self.send_header("Content-Type",info["mime"]); self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; sandbox")   # an SVG opened as a page runs nothing
        self.send_header("Cache-Control","no-store"); self.send_header("Content-Length",str(len(data))); self.end_headers(); self.wfile.write(data)
    def preview(self, u):
        """GET /api/preview/<signed base>/<path>: an .html file as a page, or an image, style, script or font beside it"""
        host=self.headers.get("Host") or ""
        if not re.fullmatch(r"(127\.0\.0\.1|localhost)(:\d+)?",host): return self.reply(403,{"error":"bad origin"})
        p=preview_parse(u.path)
        if not p: return self.reply(403,{"error":"this preview has ended; refresh the file"})
        (ws,pid,root),base,rel=p; d,rp,err=files_dir(ws,pid,root,rel)
        if err: return self.reply(err[0],{"error":err[1]})
        if not os.path.isfile(rp): return self.reply(404,{"error":"gone"})
        name=os.path.basename(d); page=is_html(name)
        try:
            with open(rp,"rb") as f: data=f.read(FILE_HTML_MAX+1)
        except OSError as e: return self.reply(403 if isinstance(e,PermissionError) else 500,{"error":type(e).__name__})
        if len(data)>FILE_HTML_MAX: return self.reply(413,{"error":"too large"})
        ct="text/html; charset=utf-8" if page else sniff_image(data[:8192],name) or PREVIEW_TYPES.get(os.path.splitext(name)[1].lower())
        if not ct: return self.reply(415,{"error":"not shown in a preview"})
        if page: data=preview_page(data)
        self.send_response(200); self.send_header("Content-Type",ct); self.send_header("X-Content-Type-Options","nosniff"); self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy",preview_csp(f"http://{host}{base}") if page else "default-src 'none'; style-src 'unsafe-inline'; sandbox")
        if ct.startswith("font/"): self.send_header("Access-Control-Allow-Origin","*")   # a font is fetched with CORS, and the frame's origin is null
        self.send_header("Cache-Control","no-store"); self.send_header("Content-Length",str(len(data))); self.end_headers(); self.wfile.write(data)
    def body(self):
        n=int(self.headers.get("Content-Length") or 0)
        if not 0<n<=4096: raise ValueError("bad body")
        return json.loads(self.rfile.read(n))
    def pick(self):
        """#159: the folder the user chose in the host's native dialog, registered by the host's main process (its own
        token, which no page is given) -> a ticket the page can name in /api/act. The page cannot send a path anywhere."""
        tok=self.headers.get("X-CSB-Host-Token") or ""
        if not HOST_TOKEN or not hmac.compare_digest(tok.encode(),HOST_TOKEN.encode()): return self.reply(403,{"error":"bad token"})
        try:
            req=self.body()
            if not isinstance(req,dict) or set(req)!={"path"}: return self.reply(400,{"error":"body must be {path}"})
            r=actions.pick(req["path"]); alog.info("pick path=%r %s",req["path"],"refused: "+r["refused"] if r.get("refused") else "ok")
            return self.reply(200,r)
        except ValueError: return self.reply(400,{"error":"bad body"})
    def act(self):
        """a workflow action: {ws, pid, verb} -> what the workspace's own script answered (#157), or {verb, pick, flag}
        for the two setup actions (#159), all in csb/actions.py. Only a board window holds the token; a session must be
        the one board.json lists under that workspace; a folder must be a ticket of /api/pick."""
        tok=self.headers.get("X-CSB-Token") or ""
        if not ACT_TOKEN or not hmac.compare_digest(tok.encode(),ACT_TOKEN.encode()): return self.reply(403,{"error":"bad token"})
        try:
            req=self.body()
            if isinstance(req,dict) and req.get("verb") in ("install-skills","update-skills"):      # #160 / #163: no path, no option: {verb} plus apply
                verb=req["verb"]; apply=actions.parse_install(req)
                try: r=(actions.install if verb=="install-skills" else actions.update)(apply,actions.child_env(SOCKET,SESS_ENV))
                except actions.Refused as e: alog.info("act %s apply=%s refused %s: %s",verb,apply,e.code,e); raise
                alog.info("act %s apply=%s ran=%s ok=%s rc=%s version=%s adds=%s updates=%s removes=%s hooks=%s reason=%r",verb,apply,r.get("ran"),r.get("ok"),r.get("rc"),r.get("version"),
                          len(r.get("adds") or []),len(r.get("updates") or []),len(r.get("removes") or []),len(r.get("hooks") or []),r.get("reason"))
                return self.reply(200,r)
            if isinstance(req,dict) and req.get("verb")=="new-session":     # #175: a name and a folder the page names
                name,path=actions.parse_newsess(req)
                r=actions.new_session(name,path,actions.child_env(SOCKET,SESS_ENV),SOCKET)
                if r.get("not_remembered"): swallowed("new-session remember",OSError(r["not_remembered"]))
                alog.info("act new-session name=%r path=%r ran=%s target=%s field=%s reason=%r",name,path,r.get("ran"),r.get("target"),r.get("field"),r.get("reason"))
                return self.reply(200,r)
            if isinstance(req,dict) and req.get("verb")=="wake":     # #210: {verb, ws, role}: a line the board lists as asleep
                if set(req)!={"verb","ws","role"} or not all(isinstance(req[f],str) for f in ("ws","role")): return self.reply(400,{"error":"body must be {verb, ws, role}"})
                w=(board().get("workspaces") or {}).get(req["ws"])
                if not isinstance(w,dict) or not w.get("root"): return self.reply(404,{"error":"unknown workspace"})
                z=next((a for a in (w.get("asleep") or [])+(w.get("closed") or []) if a.get("role")==req["role"]),None)   # #214: a closed line's tab may start it again
                if not z: return self.reply(409,{"error":"this line is not asleep any more; reload"})
                folder=os.path.normpath(os.path.join(w["root"],z.get("cwd") or "."))
                if os.path.commonpath([folder,w["root"]])!=w["root"]: return self.reply(400,{"error":"the line's folder is outside its workspace"})
                try: r=actions.wake(req["ws"],w["root"],req["role"],folder,actions.child_env(SOCKET,SESS_ENV))
                except actions.Refused as e: alog.info("act wake ws=%s role=%s refused %s: %s",req["ws"],req["role"],e.code,e); raise
                alog.info("act wake ws=%s role=%s ran=%s mode=%s how=%s stage=%s secs=%s reason=%r",req["ws"],req["role"],r.get("ran"),r.get("mode"),r.get("how"),r.get("stage"),r.get("secs"),r.get("reason"))
                return self.reply(200,r)
            if isinstance(req,dict) and req.get("verb")=="keep-awake":     # B264 step 3: {verb, ws, role, on}: the line's "Don't auto-sleep" marker
                if set(req)!={"verb","ws","role","on"} or not isinstance(req["ws"],str) or not isinstance(req["role"],str) or not isinstance(req["on"],bool):
                    return self.reply(400,{"error":"body must be {on, role, verb, ws}"})
                w=(board().get("workspaces") or {}).get(req["ws"])
                if not isinstance(w,dict) or not w.get("root") or w.get("other"): return self.reply(404,{"error":"unknown workspace"})
                role=req["role"]
                if not any(x.get("role")==role for x in (w.get("lines") or [])+(w.get("asleep") or [])): return self.reply(404,{"error":"unknown line"})
                if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*",role): return self.reply(400,{"error":"bad role"})
                r=actions.keep_awake(w["root"],role,req["on"]); alog.info("act keep-awake ws=%s role=%s on=%s ran=%s",req["ws"],role,req["on"],r.get("ran"))
                return self.reply(200,r)
            if isinstance(req,dict) and req.get("verb") in ("sleep","sleep-workspace"):     # #211: {verb, ws, role, step} / {verb, ws, step}
                one=req["verb"]=="sleep"; want={"verb","ws","step"}|({"role"} if one else set())
                if set(req)!=want or not all(isinstance(req[f],str) for f in want): return self.reply(400,{"error":"body must be {"+", ".join(sorted(want))+"}"})
                w=(board().get("workspaces") or {}).get(req["ws"])
                if not isinstance(w,dict) or not w.get("root"): return self.reply(404,{"error":"unknown workspace"})
                if one and not any(l.get("role")==req["role"] for l in w.get("lines") or []): return self.reply(409,{"error":"this line has no session running any more; reload"})
                try: r=actions.sleep(req["ws"],w["root"],req.get("role"),req["step"],actions.child_env(SOCKET,SESS_ENV))
                except actions.Refused as e: alog.info("act %s ws=%s role=%s step=%s refused %s: %s",req["verb"],req["ws"],req.get("role"),req["step"],e.code,e); raise
                alog.info("act %s ws=%s role=%s step=%s ran=%s rc=%s results=%s reason=%r",req["verb"],req["ws"],req.get("role"),req["step"],r.get("ran"),r.get("rc"),
                          [(x.get("role"),x.get("result")) for x in r.get("results") or []],r.get("reason"))
                return self.reply(200,r)
            if isinstance(req,dict) and req.get("verb") in actions.SETUP:
                verb,k,flag=actions.parse_setup(req); path=actions._picks[k]["path"]; env=actions.child_env(SOCKET,SESS_ENV)
                try: r=actions.create(k,flag,env) if verb=="create-workspace" else actions.start(k,flag,env)
                except actions.Refused as e: alog.info("act %s path=%r flag=%s refused %s: %s",verb,path,flag,e.code,e); raise
                alog.info("act %s path=%r flag=%s ran=%s rc=%s stage=%s reason=%r",verb,path,flag,r.get("ran"),r.get("rc"),r.get("stage"),r.get("reason"))
                return self.reply(200,r)
            ws,pid,verb=actions.parse(req)
            w=(board().get("workspaces") or {}).get(ws)
            if not isinstance(w,dict) or not w.get("root"): return self.reply(404,{"error":"unknown workspace"})
            if not any(str(l.get("pid"))==pid for l in w.get("lines") or []): return self.reply(409,{"error":"this session is not in the workspace any more; reload"})
            r=actions.run(w["root"],pid,verb,actions.child_env(SOCKET,SESS_ENV)); alog.info("act %s ws=%s pid=%s ran=%s rc=%s",verb,ws,pid,r.get("ran"),r.get("rc"))
            return self.reply(200,r)
        except actions.Refused as e: return self.reply(e.code,{"error":str(e)})
        except ValueError: return self.reply(400,{"error":"bad body"})
    def do_GET(self):
        u=urlparse(self.path)
        if u.path in PAGES: self.path=PAGES[u.path]+("?"+u.query if u.query else "")
        if u.path=="/api/image":   # a saved board image, for the chip of a dropped URI the page never had the bytes of (#72)
            p=(parse_qs(u.query).get("path") or [""])[0]
            if not is_board_image(p): return self.reply(404,{"error":"not found"})
            with open(p,"rb") as fh: data=fh.read()
            self.send_response(200); self.send_header("Content-Type","image/"+p.rsplit(".",1)[1].replace("jpg","jpeg")); self.send_header("Content-Length",str(len(data))); self.send_header("Cache-Control","private, max-age=3600"); self.end_headers(); self.wfile.write(data); return
        if u.path=="/api/chat":
            q=parse_qs(u.query); pid=(q.get("pid") or [""])[0]; sid,p=chat_path((q.get("sid") or [""])[0],pid)
            ok=bool(p and os.path.exists(p))
            g=sig(sid,p); same=(q.get("sig") or [""])[0]==g
            if same: r={"sig":g,"same":True}   # the page keeps its last `working` (#123)
            else:
                since=(q.get("since") or [""])[0]; back=(q.get("back") or ["0"])[0]   # #189: from that row on, for the outline's jumps and Load earlier
                inf={}; ms=chat(p,info=inf,since=since or None,back=int(back) if back.isdigit() else 0) if ok else []
                r={"sig":g,"messages":ms, "found":ok, "truncated":bool(inf.get("truncated")), "more":bool(inf.get("more")), "since":inf.get("since"), "usage":usage(sid,p) if p else {}, "history":prompt_history(p) if ok else [], "working":working(ms,pid), "key":os.path.basename(p)[:-6] if ok else ""}   # key: the transcript shown, for the outline's stars (#190)
            body=json.dumps(r,ensure_ascii=False).encode()
            self.send_response(200); self.send_header("Content-Type","application/json; charset=utf-8"); self.send_header("Cache-Control","no-store"); self.send_header("Content-Length",str(len(body))); self.end_headers(); self.wfile.write(body); return
        if u.path=="/api/outline":   # the whole transcript's typed prompts, asked only when the outline opens (#189)
            q=parse_qs(u.query); sid,p=chat_path((q.get("sid") or [""])[0],(q.get("pid") or [""])[0])
            ok=bool(p and os.path.exists(p)); key=os.path.basename(p)[:-6] if ok else ""   # #190: stars are kept per transcript
            try: r={"items":outline_index(p) if ok else [],"key":key,"stars":stars_for(key) if key else []}
            except Exception as e: swallowed("outline",e); r={"items":[],"error":type(e).__name__}
            body=json.dumps(r,ensure_ascii=False).encode()
            self.send_response(200); self.send_header("Content-Type","application/json; charset=utf-8"); self.send_header("Cache-Control","no-store"); self.send_header("Content-Length",str(len(body))); self.end_headers(); self.wfile.write(body); return
        if u.path=="/api/ready":   # ?target= has the pane's Claude Code drawn its prompt: when the restart cover lifts (#98)
            target=(parse_qs(u.query).get("target") or [""])[0]; ws,line=line_by_target(target)
            if not line: return self.reply(404,{"error":"unknown session"})
            return self.reply(200,{"ready":at_prompt(target) is None})
        if u.path=="/api/restart":   # ?job= a restart's progress · ?moved=1 recent restarts by old pid · ?target=&pid= can it restart (#36)
            q=parse_qs(u.query); jid=(q.get("job") or [""])[0]
            if jid:
                j=restart.job_read(jid) if re.fullmatch(r"[0-9]+-[0-9]+",jid) else None
                return self.reply(200,j) if j else self.reply(404,{"error":"no such job"})
            if q.get("moved"):
                return self.reply(200,{str(j["oldpid"]):{"jid":j["jid"],"newpid":j.get("newpid") or (j.get("result") or {}).get("newpid"),"done":j.get("done"),
                                       "ok":(j.get("result") or {}).get("ok")} for j in restart.recent_jobs()})
            target=(q.get("target") or [""])[0]; ws,line=line_by_target(target)
            if not line or str(line.get("pid"))!=(q.get("pid") or [""])[0]: return self.reply(404,{"error":"unknown session"})
            run=[j["jid"] for j in restart.recent_jobs() if not j.get("done") and j.get("pane")==pane_of(target)]
            if run: return self.reply(200,{"ok":False,"reason":"being restarted","moving":run[-1]})   # #197: started by the server, the page veils it within 5 s
            c=restart.check(line.get("front") or line["pid"],target,ws)
            return self.reply(200,{**{k:c.get(k) for k in ("ok","reason","version","latest","deleted","scope","chain")},"auto":restart.auto_left(line["pid"]) if c.get("ok") else None})   # #197
        if u.path=="/api/new-session":   # #175: what the New session dialog starts with (the last folder used, or home)
            return self.reply(200,actions.ns_defaults())
        if u.path=="/api/setup":    # #159: the start page's three checks and whether any workspace is registered
            if parse_qs(u.query).get("only")==["update"]: return self.reply(200,{"update":actions.skill_update()})   # #163: the home page's badge, without the three checks
            return self.reply(200,{"checks":actions.checks(actions.child_env(SOCKET,SESS_ENV)),"registered":actions.registered(),"update":actions.skill_update()})
        if u.path=="/api/ls":   # #204: one level of a session's directory or the workspace root, for the Files panel. Read only:
            # names, folder or not, size, mtime; never contents. Only the board's own page: a script or another site is refused.
            if not self.own_page(): return self.reply(403,{"error":"bad origin"})
            q=parse_qs(u.query); one=lambda k: (q.get(k) or [""])[0]
            d,rp,err=files_dir(one("ws"),one("pid"),one("root")=="1",one("path"))
            if err: return self.reply(err[0],{"error":err[1]})
            if not os.path.isdir(rp): return self.reply(404,{"error":"gone","dir":d})
            try: ents,cut=list_dir(rp)
            except OSError as e: return self.reply(403 if isinstance(e,PermissionError) else 500,{"error":type(e).__name__,"dir":d})
            return self.reply(200,{"dir":d,"entries":ents,"truncated":cut,"max":LS_MAX})
        if u.path=="/api/file": return self.file(u)   # #206: one file, read only, for a file tab
        if u.path.startswith(PREVIEW): return self.preview(u)

        if u.path=="/api/health": return self.reply(200,health())   # the red bar (#54)
        if u.path=="/api/limits":   # #200: the usage strip; fetches only when asked (csb/limits.py). The refresh button counts
            # only from the board's own page: a GET from another site or a script without Sec-Fetch-Site gets the cached answer
            own=self.headers.get("Sec-Fetch-Site")=="same-origin"
            return self.reply(200,limits.collect(force=own and parse_qs(u.query).get("force")==["1"]))
        if u.path=="/api/flow":   # message flow between sessions (#33); ?day=YYYY-MM-DD, ?ws=<workspace>
            q=parse_qs(u.query); day=(q.get("day") or [""])[0]; ws=(q.get("ws") or [""])[0] or None
            try: d=datetime.date.fromisoformat(day) if day else datetime.date.today()
            except ValueError: return self.reply(400,{"error":"bad day"})
            return self.reply(200,flow.collect(d,board(),ws))
        return super().do_GET()
    def end_headers(self):
        if self.path.split('?')[0].endswith(('.html','.json')): self.send_header('Cache-Control','no-store')
        super().end_headers()
HOST_TOKEN=None  # #159: the host main process's own token (/api/pick); never handed to a page
ACT_TOKEN=None   # set at start; without one /api/act refuses everything (a test that imports this module)
if __name__=="__main__":
    PORT=int(sys.argv[1]) if len(sys.argv)>1 else 7680
    ACT_TOKEN=actions.new_token(VIEW_DIR,PORT)
    HOST_TOKEN=actions.new_token(VIEW_DIR,PORT,"host-token")
    ThreadingHTTPServer(("127.0.0.1",PORT),H).serve_forever()

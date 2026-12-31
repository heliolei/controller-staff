#!/usr/bin/env python3
"""Collector: claude agents --json + tmux tree -> board.json (read-only, no external resources)."""
import json, subprocess, os, time, html, shlex, logging, logging.handlers
from tmuxsock import SOCKET
TMUX = f"tmux -S {shlex.quote(SOCKET)}"   # never the caller's $TMUX (#53)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # the repo root, where board.json lives (#116)
# #100: every bare `except Exception` reports to swallowed(); the caller still returns its default. Quiet ones (a skipped
# line, a missing file) only count, summed into one log line a round; the rest log a line each. The counts go into
# board.json for /api/health. The log holds the site, the exception class and a path at most: never transcript text.
LOG_DIR=os.path.expanduser("~/.cache/controller-staff-board"); os.makedirs(LOG_DIR,exist_ok=True)
log=logging.getLogger("csb.collector"); log.setLevel(logging.INFO); log.propagate=False
_lh=logging.handlers.RotatingFileHandler(os.path.join(LOG_DIR,"collector.log"),maxBytes=1<<20,backupCount=3,encoding="utf-8")
_lh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s")); log.addHandler(_lh)
errs={"swallowed":{},"skipped":{},"last_error":None}
def swallowed(site, e, quiet=False, what=None):
    k="skipped" if quiet or isinstance(e,FileNotFoundError) else "swallowed"
    errs[k][site]=errs[k].get(site,0)+1
    if k=="skipped": return
    errs["last_error"]={"site":"collector."+site,"type":type(e).__name__,"ts":int(time.time())}
    what=what or getattr(e,"filename",None)
    log.warning("swallowed collector.%s %s%s",site,type(e).__name__,f" {what}" if what else "")
def sh(c): return subprocess.run(c, shell=True, capture_output=True, text=True).stdout
import re as _re
def session_file(pid):
    """per-process record Claude Code keeps in ~/.claude/sessions/<pid>.json; it outlives the
    process's entry in `claude agents` (e.g. after a continue-in-background hand-over)"""
    try: return json.load(open(os.path.expanduser(f"~/.claude/sessions/{pid}.json"),encoding="utf-8"))
    except Exception as e: swallowed("session_file",e); return None

import glob, re, datetime, mmap
def read(p, n=400):
    try: return open(p, encoding="utf-8", errors="replace").read().splitlines()[:n]
    except Exception as e: swallowed("read",e); return []
def section(lines, head):
    """lines of the first '## <head>...' section, without the heading"""
    out=[]; on=False
    for l in lines:
        if l.startswith("## "):
            if on: break
            on = head in l; continue
        if on: out.append(l)
    return out
def assignment(path):
    """title/state from an assignment.md in any of the known spellings (bold key, bare key, JSON)"""
    txt="\n".join(read(path, 80))
    if not txt: return {}
    if txt.lstrip().startswith("{"):
        try:
            j=json.loads(txt); return {"title": j.get("title",""), "state": j.get("state","")}
        except Exception as e: swallowed("assignment",e,what=path)
    out={}
    for k in ("title","state"):
        m=re.search(r"^\s*(?:-\s*)?\*{0,2}"+k+r"\*{0,2}\s*[:：]\s*(.+?)\s*$", txt, re.M|re.I)
        if m: out[k]=m.group(1).strip("* ")
    return out
# ---- the sidebar's session card (#60): goal, recent exchange, storyline, each with its age; nothing here calls a model
def goal_of(path):
    """the work order's title / purpose / state, and when the file was last written"""
    txt="\n".join(read(path, 80))
    if not txt: return None
    g={}
    try: j=json.loads(txt) if txt.lstrip().startswith("{") else None
    except Exception as e: swallowed("goal",e,what=path); j=None
    for k,keys in (("title",("title",)),("purpose",("目的","purpose","goal")),("state",("state",))):
        for kk in keys:
            if j is not None: v=str(j.get(kk) or "")
            else:
                m=re.search(r"^\s*(?:-\s*)?\*{0,2}"+kk+r"\*{0,2}\s*[:：]\s*(.+?)\s*$", txt, re.M|re.I); v=m.group(1).strip("* ") if m else ""
            if v: g[k]=v[:900]; break
    if not g: return None
    return {**g,"file":os.path.relpath(path,os.path.dirname(os.path.dirname(os.path.dirname(path)))),"mtime":int(os.path.getmtime(path))}
def handoff_goal(root):
    """a controller has no work order: the goal bullet of the workspace's latest handoff stands in"""
    b=os.path.join(root,"_beacons"); hs=glob.glob(os.path.join(b,"handoff-*.md"))+glob.glob(os.path.join(b,"controller-handoff-*.md"))
    if not hs: return None
    h=max(hs,key=os.path.getmtime); lines=read(h, 120)
    goal=next((l for l in lines if re.match(r"\s*-\s*\*\*(目标|goal)\*\*",l,re.I)),"")
    goal=re.sub(r"^\s*-\s*\*\*[^*]+\*\*\s*[:：]?\s*","",goal)
    return {"title":(lines[0] if lines else "").lstrip("# ").strip(),"purpose":goal[:900],"file":"_beacons/"+os.path.basename(h),"mtime":int(os.path.getmtime(h))}
def _iso(ts):
    try: return int(datetime.datetime.fromisoformat(ts.replace("Z","+00:00")).timestamp())
    except Exception as e: swallowed("iso",e,quiet=not ts); return None    # a line without a timestamp is normal
def _prompt_text(d, c=None):
    if c is None: c=(d.get("message") or {}).get("content")
    if isinstance(c,list): c="\n".join(x.get("text","") for x in c if isinstance(x,dict) and x.get("type")=="text")
    if not isinstance(c,str): return ""
    c=c.strip()
    m=re.match(r"<command-message>.*?</command-message>\s*<command-name>(.*?)</command-name>(?:\s*<command-args>(.*?)</command-args>)?",c,re.S) \
      or re.match(r"<command-name>(.*?)</command-name>(?:.*?<command-args>(.*?)</command-args>)?",c,re.S)
    if m: return (m.group(1)+" "+(m.group(2) or "")).strip()          # a typed /command
    c=re.sub(r"^<!--\s*attach\s*-->\s*(?:>[^\n]*\n?)*","",c)        # the board's attached-context lines (#8)
    c=re.sub(r"</?pasted_content[^>]*>","",c).strip()
    own=[l for l in c.splitlines() if not l.lstrip().startswith(">")]       # a quote pasted in front: the user's own words first
    if "\n".join(own).strip() and len(own)<len(c.splitlines()): c="↩ "+re.sub(r"\n{2,}","\n","\n".join(own)).strip()
    return c
def first_sentence(t):
    """the first sentence of a report: by the house rule that is its conclusion"""
    t=next((l for l in t.splitlines() if l.strip()),"").strip()
    t=re.sub(r"^(#+|[-*>]|\d+[.)])\s+","",t).replace("**","")
    m=re.search(r"[。！？]|[.!?](\s|$)",t)
    return (t[:m.end()] if m else t).strip()
def issue_open(b):
    """{title, repo} when a tool call opens an issue: `gh issue create … --title …` or GitLab's create_issue"""
    inp=b.get("input") or {}
    if b.get("name")=="Bash":
        cmd=str(inp.get("command") or "")
        if not re.search(r"\bgh\s+issue\s+create\b",cmd): return None
        m=re.search(r"""(?:--title|-t)[ =](?:"((?:[^"\\]|\\.)*)"|'([^']*)')""",cmd)
        r=re.search(r"(?:-R|--repo)[ =]['\"]?([\w.-]+/[\w.-]+)",cmd)
        if not m: return None
        return {"title":(m.group(1) if m.group(1) is not None else m.group(2)).replace('\\"','"')[:200],"repo":r.group(1) if r else ""}
    if re.search(r"gitlab.*__create_issue$",b.get("name") or "") and inp.get("title"):
        return {"title":str(inp["title"])[:200],"repo":str(inp.get("project_id") or "")}
    return None
def issue_of(path):
    """the last issue this session opened, anywhere in its transcript: search back for the call (cheap byte search),
    parse only that line, then the lines after it for its result, which carries the number"""
    try:
        f=open(path,"rb"); mm=mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ)
    except (OSError,ValueError): return None
    try:
        end=len(mm)
        for _ in range(40):
            p=max(mm.rfind(b"gh issue create",0,end),mm.rfind(b"__create_issue",0,end))
            if p<0: return None
            ls=mm.rfind(b"\n",0,p)+1; le=mm.find(b"\n",p); le=len(mm) if le<0 else le; end=ls
            try: d=json.loads(mm[ls:le])
            except Exception as e: swallowed("issue.line",e,quiet=True); continue
            if d.get("type")!="assistant" or d.get("isSidechain"): continue
            for b in (d.get("message") or {}).get("content") or []:
                o=isinstance(b,dict) and b.get("type")=="tool_use" and issue_open(b)
                if not o: continue
                for raw in mm[le:le+(4<<20)].split(b"\n")[1:400]:      # its result follows within a few lines
                    if b.get("id","").encode() not in raw: continue
                    try: r=json.loads(raw)
                    except Exception as e: swallowed("issue.result",e,quiet=True); continue
                    for x in ((r.get("message") or {}).get("content") or []) if r.get("type")=="user" else []:
                        if not isinstance(x,dict) or x.get("tool_use_id")!=b.get("id") or x.get("is_error"): continue
                        rc=x.get("content"); rc=rc if isinstance(rc,str) else " ".join(y.get("text","") for y in rc if isinstance(y,dict)) if isinstance(rc,list) else ""
                        m=re.search(r"/issues/(\d+)",rc) or re.search(r'"iid"\s*:\s*(\d+)',rc)
                        if m: return {**o,"num":int(m.group(1)),"ts":_iso(d.get("timestamp") or "")}
        return None
    finally: mm.close(); f.close()
def duty_of(path):
    """a standing line's '当前工作' paragraph in its own CLAUDE.md (head's fix1 / fix2 / monitor)"""
    for l in read(path, 40):
        if "当前工作" in l:
            t=l.strip(); t=t[2:].split("**")[0] if t.startswith("**") else t      # the bold paragraph only, not what follows it
            t=re.sub(r"^当前工作(?:\([^)]*\))?[:：]\s*","",t).strip()
            return {"text":t[:600],"file":os.path.basename(os.path.dirname(path))+"/CLAUDE.md","mtime":int(os.path.getmtime(path))}
    return None
# #149: recent_of() and wait_of() walk the same tail of the same transcript, so within a round it is read once and each
# line is parsed once. Keyed by the file's size and mtime too, so a file that grew is read again; main() empties both
# after every session, which bounds the memory at one transcript's tail.
_TAILS={}; _LINES={}
def tail_lines(path, span):
    """(size, lines) of the last <span> bytes of a transcript; a first line cut in the middle is dropped"""
    st=os.stat(path); k=(path,span,st.st_size,st.st_mtime_ns)
    if k not in _TAILS:
        with open(path,"rb") as f: f.seek(max(0,st.st_size-span)); raw=f.read().decode("utf-8","replace").split("\n")   # "\n" only: U+2028 / U+2029 / U+0085 inside a record do not end it (#122, B304)
        if raw[-1]=="": raw.pop()
        _TAILS[k]=raw[1:] if st.st_size>span else raw
    return st.st_size,_TAILS[k]
def line_json(l):
    """json.loads(l), parsed once a round; a line that does not parse raises again for every caller"""
    r=_LINES.get(l)
    if r is None:
        try: r=json.loads(l)
        except Exception as e: r=e
        _LINES[l]=r
    if isinstance(r,Exception): raise r
    return r
def recent_of(path, ctl=False, n=8):
    """for the session card (#92): the session's last <n> reports addressed to the user (the final text of a turn the
    user, a staff report or a task started; a cross-session turn only on a staff line, or on a controller when it asks
    the user), each with who started it, and the user's last substantive prompt. From the transcript's tail."""
    if not path: return None
    for span in (1<<20, 8<<20):
        try: size,raw=tail_lines(path,span)
        except OSError: return None
        rep,asked,cur,src,prev,last=[],None,None,None,None,None
        def close(cur, open_=False):
            if not cur: return
            x=cur["full"]; para=next((p.strip() for p in re.split(r"\n\s*\n",x) if p.strip()),"")[:500]
            s=cur["src"]
            if s=="notice" or not s or NOISE_REP.search(para[:120]): return
            if s=="xsession" and ctl and not ASK_USER.search(para): return    # line-to-line talk on a controller
            rep.append({"ts":cur["ts"],"src":s,"text":first_sentence(x)[:300],"para":para,"full":x[:900],**({"open":True} if open_ else {})})
        for l in raw:
            if '"type":"user"' not in l and '"type":"assistant"' not in l and '"queued_command"' not in l: continue
            try: d=line_json(l)
            except Exception as e: swallowed("exchange.line",e,quiet=True); continue
            t=d.get("type")
            if d.get("isSidechain"): continue
            ts=_iso(d.get("timestamp") or "") or last
            a=d.get("attachment") if t=="attachment" else None
            if a and a.get("type")=="queued_command":       # a prompt sent while a turn was running: only recorded like this
                last=ts; txt=_prompt_text(d,a.get("prompt"))
                if (a.get("origin") or {}).get("kind")=="human" and substantive(txt): asked={"ts":ts,"text":txt[:300],"full":txt[:900]}
                continue
            if t not in ("user","assistant"): continue
            last=ts
            if t=="assistant":
                for b in (d.get("message") or {}).get("content") or []:
                    if isinstance(b,dict) and b.get("type")=="text" and b.get("text","").strip():
                        cur={"ts":ts,"src":src,"full":b["text"].strip()}
                continue
            c=(d.get("message") or {}).get("content")
            if isinstance(c,list) and any(isinstance(x,dict) and x.get("type")=="tool_result" for x in c): continue
            if d.get("turnCompanion") or d.get("isCompactSummary"): continue   # skill body riding on a prompt; a /compact summary
            o=(d.get("origin") or {}).get("kind")
            if o is None and d.get("isMeta"): continue
            close(cur); cur=None                            # a new prompt of any kind ends the turn
            txt=_prompt_text(d)
            src=turn_src(d,txt,ctl)
            if src=="task": src=prev or "human"             # a background job's result goes to whoever the job was run for
            if src and src not in ("task","notice"): prev=src
            if src=="human" and substantive(txt): asked={"ts":ts,"text":txt[:300],"full":txt[:900]}
        close(cur, True)                                    # the turn may still be running: not necessarily its report
        if size<=span or len(rep)>=n: break
    return {"rep":rep[-n:],"asked":asked,"ts":last,"issue":issue_of(path)}
# ---- waiting for the user (#61): the latest turn that would have notified them, unless they typed into the session
# after it. Same rule as the notify hook's F (~/.claude/hooks/notify.sh): a turn the user started, a staff report to its
# controller (完成/部分/阻塞/放弃), or a cross-session message to a controller whose reply asks the user in its first
# paragraph (a staff line's reply to such a message goes to its controller, which carries it on, so unlike hook F the
# board does not mark the staff line too); a task notification
# counts for whoever the turn before it was for. A turn that would not notify (an idle notice, line-to-line talk) leaves
# an earlier waiting reply standing. The page shows it until the user looks at that session on the board.
ASK_USER=re.compile(r"球在你|球仍在你|球还在你|等你|待你|你裁|你来裁|你拍板|你来定|你核")
RANK={"human":5,"report":4,"task":3,"xsession":2,"notice":1}
def turn_src(d, txt, ctl):
    """who started a turn: human / report / task / xsession / notice, or None for entries that start nothing"""
    o=(d.get("origin") or {}).get("kind")
    if o=="task-notification" or txt.startswith("<task-notification"): return "task"
    if txt.startswith("[Cross-session"): return "notice"
    if o=="peer" or txt.startswith(("<cross-session-message","Another Claude session")):
        body=re.sub(r"^.*?<cross-session-message[^>]*>","",txt,count=1,flags=re.S).strip()
        return "report" if ctl and re.match(r"(完成|部分|阻塞|放弃)",body) else "xsession"
    if o=="human" or (o is None and txt and not txt.startswith("<")): return "human"
    return None
NOISE_REP=re.compile(r"空闲通知|无新内容|no new (content|messages)",re.I)
STOP_ASK=re.compile(r"^(continue|go on|go|ok(ay)?|yes|no|好的?|嗯|继续|开始|可以了?|收到|行|对|是的?|推|show me (the )?progress|进度|进展如何|status)[\s。.!！?？,，]*$",re.I)
def substantive(t):
    """a prompt that says what to do: not a /command, not 'continue' / 'show me progress' / 好的"""
    t=(t or "").strip()
    if not t or t.startswith(("/","<","[Request interrupted","Another Claude session")) or STOP_ASK.match(t): return False
    return len(re.findall(r"[\u4e00-\u9fff]",t))>=4 or len(t)>=9
# who has the ball, read from the first paragraph of the session's latest report (house rule: it opens with the
# conclusion and who acts next). The page puts a dialog or a running turn first; no match means "reported".
BALL=[("you",re.compile(r"球(?:仍|还)?在你")),
      ("line",re.compile(r"球(?:仍|还)?在\s*`?([A-Za-z][\w@.-]+)`?")),
      ("parked",re.compile(r"STANDBY|等派|等新的派单|待命|等下一单|无在途|没有新派工|无新派工|派活|等下一个")),
      ("controller",re.compile(r"球(?:仍|还)?在总控|报总控|等总控|由总控|交总控|球在\s*controller",re.I)),
      ("job",re.compile(r"后台(?:在)?跑|在跑|在算|还在跑|仍在跑|已跑\s*\d|跑了\s*\d|/workflows|running in the background|still running",re.I)),
      ("you",re.compile(ASK_USER.pattern+r"|请你|你过目|你点头|要不要|需要你|你确认|确认后|your call|waiting (?:on|for) you|needs? your|want me to|should I\b|let me know",re.I))]
def ball_of(rep):
    if not rep: return None
    r=rep[-1]                    # possibly a turn still running: the page shows a busy session as working instead
    for k,rx in BALL:
        m=rx.search(r["para"])
        if not m: continue
        a=max(r["para"].rfind(c,0,m.start()) for c in "，,。；;\n:：")+1; b=min([i for i in (r["para"].find(c,m.end()) for c in "。；;\n") if i>=0] or [len(r["para"])])
        return {"k":k,"why":r["para"][a:b+1].replace("**","").strip()[:200],"ts":r["ts"],**({"name":m.group(1)} if k=="line" else {})}
    return {"k":"none","ts":r["ts"]}
def compacted_from(path, uuid, visited):
    """the transcript a compaction continued from: the other file of the project where that boundary record follows
    the conversation it compacted (a resumed copy also starts with it; a file can merely mention the uuid)"""
    d=os.path.dirname(path); key=uuid.encode()
    for f in sorted(glob.glob(os.path.join(d,"*.jsonl")),key=os.path.getmtime,reverse=True)[:40]:
        if f in visited: continue
        try:
            with open(f,"rb") as h, mmap.mmap(h.fileno(),0,access=mmap.ACCESS_READ) as mm:
                p=mm.find(key)
                while p>=0:
                    ls=mm.rfind(b"\n",0,p)+1; le=mm.find(b"\n",p); le=len(mm) if le<0 else le
                    try: r=json.loads(mm[ls:le])
                    except Exception as e: swallowed("compact.line",e,quiet=True); r={}
                    if r.get("subtype")=="compact_boundary" and r.get("uuid")==uuid:
                        if mm.rfind(b'"type":"assistant"',0,ls)>=0: return f
                        break
                    p=mm.find(key,le)
        except (OSError,ValueError): continue
    return None
def wait_of(path, ctl, visited=()):
    """{ts, src, text, full} of the turn waiting for the user, or None"""
    if not path: return None
    for span in (1<<20, 8<<20):
        try: size,raw=tail_lines(path,span)
        except OSError: return None
        w=cur=last=start=None; cmd=human=seen=False
        for l in raw:
            if '"type":"user"' not in l and '"type":"assistant"' not in l and '"turn_duration"' not in l and '"queued_command"' not in l and '"compact_boundary"' not in l: continue
            try: d=line_json(l)
            except Exception as e: swallowed("wait.line",e,quiet=True); continue
            t=d.get("type")
            if d.get("isSidechain"): continue
            if t=="system" and d.get("subtype")=="compact_boundary":
                if not seen and size<=span and d.get("parentUuid") is None: start=d.get("uuid")   # this file continues a compacted one
                continue
            if t=="system" and d.get("subtype")=="turn_duration":
                if cur:
                    src=cur["src"]
                    if src=="task": src=last or "human"          # a background job's result goes to whoever the job was run for
                    if src!="notice": last=src
                    x=cur.get("text")
                    if x and (src in ("human","report") or src=="xsession" and ctl and ASK_USER.search(x.split("\n\n",1)[0])):
                        w={"ts":_iso(d.get("timestamp") or ""),"src":src,"text":first_sentence(x)[:300],"full":x[:600]}
                cur=None; cmd=False; continue
            a=d.get("attachment") if t=="attachment" else None
            if a and a.get("type")=="queued_command":       # sent while a turn was running
                s=turn_src(a,_prompt_text(d,a.get("prompt")),ctl)
            elif t=="assistant":
                x=next((b["text"].strip() for b in reversed((d.get("message") or {}).get("content") or [])
                        if isinstance(b,dict) and b.get("type")=="text" and b.get("text","").strip()),None)
                if x:
                    if cur is None and cmd: cur={"src":"human"}   # a typed /command that runs a turn (a skill)
                    if cur is not None: cur["text"]=x
                continue
            elif t=="user":
                c=(d.get("message") or {}).get("content")
                if isinstance(c,list) and any(isinstance(x,dict) and x.get("type")=="tool_result" for x in c): continue
                if d.get("turnCompanion") or d.get("isCompactSummary"): continue
                txt=(c if isinstance(c,str) else "\n".join(x.get("text","") for x in c if isinstance(x,dict) and x.get("type")=="text") if isinstance(c,list) else "").strip()
                o=(d.get("origin") or {}).get("kind")
                if txt.startswith(("<command-name>","<command-message>","<bash-input>")) and (o=="human" or o is None and not d.get("isMeta")):
                    w=None; cmd=human=True; continue                 # the user typed a /command or a !command: they are at the session
                if txt.startswith("[Request interrupted"): w=cur=None; human=True; continue
                if o is None and d.get("isMeta") and not txt.startswith(("[Cross-session","<task-notification","<cross-session-message")): continue
                s=turn_src(d,txt,ctl)
            else: continue
            if s is None: continue
            seen=True
            if s=="human": w=None; human=True                # the user answered: what waited before no longer does
            if cur is None: cur={"src":s}
            elif RANK[s]>RANK.get(cur["src"],0): cur["src"]=s   # a message arriving mid-turn only raises the turn's source
        if w or human: return w
        if size<=span:
            # an idle session compacted into a new file (Claude Code 2.1.296+): the reply that waits sits in the old one
            v={*visited,path}
            if start: _DEPS.add(os.path.dirname(path))      # the answer now depends on the project's other transcripts (#149)
            p=start and len(v)<4 and compacted_from(path,start,v)
            return wait_of(p,ctl,v) if p else None
    return None
def story_of(path):
    """the storyline's latest chapter: its heading and its 'stuck at · next' block"""
    lines=read(path, 4000)
    if not lines: return None
    hs=[i for i,l in enumerate(lines) if l.startswith("## ")]
    if not hs: return None
    ch=lines[hs[-1]:]; parts=[p.strip() for p in ch[0][3:].split(" · ")]
    nxt=[]
    for i in [i for i,l in enumerate(ch) if "卡在哪" in l or re.search(r"stuck|next step",l,re.I)][-1:]:
        rest=re.sub(r"^\**[^:：]*[:：]\**\s*","",ch[i]).strip()
        nxt+=[x.strip() for x in re.split(r"(?:^|(?<=[。;；\s]))\d{1,2}[.)、]\s*",rest) if x.strip()]   # "1. … 2. …" on one line
        for l in ch[i+1:]:
            if re.match(r"\s*(\d+[.)]|[-*])\s",l): nxt.append(re.sub(r"^\s*(\d+[.)]|[-*])\s+","",l).strip())
            elif l.strip() or nxt: break
    return {"chapter":parts[0],"when":parts[1] if len(parts)>2 else "","title":" · ".join(parts[2:]) if len(parts)>2 else " · ".join(parts[1:]),
            "next":[x[:300] for x in nxt[:5]],"file":"_beacons/story/"+os.path.basename(path),"mtime":int(os.path.getmtime(path))}
def card_of(root, role, rel, transcript, recent=None):
    """recent = (recent_of's result,) when the caller has it already (#149)"""
    b=os.path.join(root,"_beacons")
    goal=handoff_goal(root) if role=="controller" else goal_of(os.path.join(b,role,"assignment.md"))
    duty=duty_of(os.path.join(root,rel,"CLAUDE.md")) if rel!="." else None
    r=recent[0] if recent else recent_of(transcript, role=="controller")
    return {"goal":goal,"duty":duty,"recent":r,"ball":ball_of(r and r["rep"]),"story":story_of(os.path.join(b,"story",role+".md"))}
# #191: a line's role comes from the workspace's _beacons/roles.tsv ("<role><TAB><folder>" a line, the skill's own map)
# when the session's folder is listed there or sits under a listed folder: a line may work in a folder not named after
# its role (theory/model_1D_feasibility is role theory2). The longest listed folder wins, so a parent folder listed
# above its child (row order is the skill's rule) cannot swallow it. The root is always the controller, whatever the
# file says. Not listed: the folder's name, as before.
def roles_map(root,_cache={}):
    """[(folder, role)] from root's roles.tsv, longest folder first; read again only when the file changes"""
    p=os.path.join(root,"_beacons","roles.tsv")
    try: mt=os.path.getmtime(p)
    except OSError: return []
    if _cache.get(root,(None,))[0]!=mt:
        rows=[]
        for l in read(p):
            if l.startswith("#") or "\t" not in l: continue
            role,folder=(x.strip() for x in l.split("\t")[:2])
            if role and role!="controller" and folder: rows.append((os.path.normpath(os.path.join(root,os.path.expanduser(folder))),role))   # `~` as sessions-here reads it
        _cache[root]=(mt,sorted(rows,key=lambda r:-len(r[0])))
    return _cache[root][1]
# ---- light workspaces: a workspace made from the board's button (or early by hand) has only beacon-size / check-pointers
# in _beacons/bin, and `upgrade` re-points the links it has, it adds none. Sleep / Wake take the skill's tool with
# `--root <the workspace>` then: from the release its links are pinned to (`upgrade` pins them), else from the current
# release. A pinned release without that tool (older than the tool) gives none: upgrading is head's `upgrade <workspace>`.
def skill_root(): return os.environ.get("CS_SKILL_ROOT") or os.path.expanduser("~/.claude/skills/controller-staff")
def pinned_to(root):
    """the release this workspace's _beacons/bin links are pinned to (v4.58), None for live links / no links"""
    b=os.path.join(root,"_beacons","bin")
    try: names=sorted(os.listdir(b))
    except OSError: return None
    for n in names:
        m=_re.search(r"/releases/(v[0-9][^/]*)/",os.path.realpath(os.path.join(b,n)))
        if m: return m.group(1)
    return None
def _x(p): return p if os.path.isfile(p) and os.access(p,os.X_OK) else None
def skill_tool(root, tool):
    """[argv prefix] for the skill's `tool` run on this workspace: its own _beacons/bin/<tool>; else the <tool> of the
    release its links are pinned to (the current release when they are not) with --root <root>; None when it has none"""
    own=_x(os.path.join(root,"_beacons","bin",tool))
    if own: return [own]
    rel=_x(os.path.join(skill_root(),"releases",pinned_to(root) or "current","bin",tool))
    return [rel,"--root",root] if rel else None
# The skill's sessions-here knows a session as a line only when it is the root (the controller), sits in a folder
# listed in roles.tsv, or (no roles.tsv) sits in <root>/<n>/ with a beacon folder _beacons/<n>/ (v4.27: any other folder
# under the root, a code repo or issues/, is no line). line-sleep finds its target the same way, so a session it cannot
# know is "not a registered line": the board greys its Sleep instead of sending a request line-sleep refuses.
SH_SKIP={"controller","staff-common","README","PROTOCOL","_role-template","archive","bin","story"}
def skill_knows(root, rel):
    if rel==".": return True
    b=os.path.join(root,"_beacons"); cwd=os.path.normpath(os.path.join(root,rel))
    tsv=os.path.join(b,"roles.tsv")
    if os.path.isfile(tsv):
        if any(cwd==f or cwd.startswith(f+os.sep) for f,_ in roles_map(root)): return True
        for l in read(tsv):                                    # a controller row of its own (worktree form) takes its folder by prefix
            x=l.split("\t")
            if len(x)>1 and x[0].strip()=="controller":
                f=os.path.normpath(os.path.join(root,os.path.expanduser(x[1].strip())))
                if cwd==f or cwd.startswith(f+os.sep): return True
        return False
    n=rel.split("/")[0]
    if n in SH_SKIP or n.startswith(("handoff-","log-")): return False
    d=os.path.join(root,n)
    return (os.path.isdir(os.path.join(b,n)) or os.path.isfile(os.path.join(b,n+".md"))) and os.path.isdir(d) and not os.path.islink(d)
def relative_roles(root):
    """#220: [(folder, role)] of a workspace with no roles.tsv, as the skill's sessions-here reads it (relative mode):
    each _beacons/<n>/ whose <root>/<n>/ is a real folder; the same rule as skill_knows"""
    b=os.path.join(root,"_beacons")
    try: names=sorted(os.listdir(b))
    except OSError: return []
    return [(os.path.join(root,n),n) for n in names if os.path.isdir(os.path.join(b,n)) and skill_knows(root,n)]
def role_of(rel,root=None):
    if rel==".": return "controller"
    if root:
        cwd=os.path.normpath(os.path.join(root,rel))
        for folder,role in roles_map(root):
            if cwd==folder or cwd.startswith(folder+os.sep): return role
    first=rel.split("/")[0]
    return first if first in ("monitor","research","fix") else os.path.basename(rel)
NO_ITEM=re.compile(r"[(（\[]?\s*(无|暂无|空|none|n/?a|nothing|-+|—+)\s*[)）\]]?[。.]?",re.I)
# a template's example line ("- <MM-DD> · <question>? ...", its parts still <…> blanks) is no item: the same rule as
# the skill's boot-report (the line starts "<…> · <…>"), so a workspace that was just created shows nothing waiting
BLANK=re.compile(r"<[^<>]+>\s*·\s*<[^<>]+>")
# #166: a placeholder that goes on to say why the list is empty ("(空;R15 已归 HANDBOOK §5)", "无(09-14 结案)。") is
# no item either: the line *opens* with the empty word and a break right after it, so "无网格法…?" / "空间…" still count
NO_ITEM_LEAD=re.compile(r"[(（\[]?\s*(无|暂无|空|none|nothing|n/?a)\s*([(（)）\];；,，。.:：—]|$)",re.I)
# #166: a pointer line ("全部条目 → archive/…") only says where items went: no date and no question, just an arrow into
# an archive. A real item that ends "→ archive/…" keeps its date or its question mark and still counts.
POINTER=re.compile(r"(→|->)\s*`?\S*archive/")
DATED=re.compile(r"(?<!\d)\d{2}-\d{2}(?!\d)")
def is_item(x):
    x=x.strip()
    if not x or NO_ITEM.fullmatch(x) or BLANK.match(x) or NO_ITEM_LEAD.match(x): return False
    return not (POINTER.search(x) and not DATED.search(x) and "?" not in x and "？" not in x)
def rulings_of(path):
    """#156: the '- ' items of a beacon's pending_rulings section; a placeholder ('- (无)', '- none') is no item"""
    out=[]
    for l in section(read(path), "pending_rulings"):
        if l.lstrip().startswith("- "):
            x=l.strip()[2:].strip()
            if is_item(x): out.append(x)
    return out
def workspace_meta(root):
    """pending = the controller's items as before (the Overview table); waiting (#156) = the same items and every
    line's own (_beacons/<role>/beacon.md), each with the role it belongs to"""
    b=os.path.join(root,"_beacons"); meta={"pending":[], "waiting":[], "handoff":None}
    for l in section(read(os.path.join(b,"controller.md")), "pending_rulings"):
        if l.lstrip().startswith("- ") and is_item(l.strip()[2:]): meta["pending"].append(l.strip()[2:])   # #166
    try:                                   # older instances keep a JSON beacon with pending_rulings* keys
        j=json.load(open(os.path.join(b,"controller.json"),encoding="utf-8"))
        for k,v in j.items():
            if k.startswith("pending_rulings") and v:
                meta["pending"] += [str(x) for x in (v if isinstance(v,list) else [v])]
    except Exception as e: swallowed("controller_json",e)
    meta["waiting"]=[{"role":"controller","text":x} for x in meta["pending"] if is_item(x)]
    for f in sorted(glob.glob(os.path.join(b,"*","beacon.md"))):
        role=os.path.basename(os.path.dirname(f))
        if role not in ("archive","story"): meta["waiting"] += [{"role":role,"text":x} for x in rulings_of(f)]
    hs=glob.glob(os.path.join(b,"handoff-*.md"))+glob.glob(os.path.join(b,"controller-handoff-*.md"))
    if hs:
        h=max(hs,key=os.path.getmtime); lines=read(h, 120)
        nxt=[l for l in section(lines,"0.") if l.strip()] or [l for l in lines[1:] if l.strip()][:6]
        meta["handoff"]={"file":os.path.basename(h),"title":(lines[0] if lines else "").lstrip("# ").strip(),"next":nxt[:8]}
    meta["branches"]=branches_of(root)   # #161
    meta["background"]=background_of(root)   # #170
    return meta

# ---- background workspaces (#170): a workspace that runs unattended and leaves nothing for the user carries
# _beacons/background.json, e.g. {"kind":"background","output_glob":"outbox/weekly-*.md","label":"digest"}. The page
# lists it in a quiet band of its own, outside the top counts; deleting the file makes it an ordinary workspace again.
# What the band shows comes from the newest file matching output_glob: its date (from the name, else its mtime) and a
# "summary: <short sentence>" line when it has one.
OUT_DAY=re.compile(r"(\d{4}-\d{2}-\d{2})")
SUMMARY=re.compile(r"^\s*(?:[-*]\s*)?(?:\*\*)?summary(?:\s*[:\uff1a]\s*\*\*|\*\*\s*[:\uff1a]|\s*[:\uff1a])\s*(.+?)\s*$",re.I)
def background_of(root):
    """None for an ordinary workspace; else {label, file, date, summary}, file/date/summary None while nothing is out"""
    p=os.path.join(root,"_beacons","background.json")
    if not os.path.isfile(p): return None
    try: j=json.load(open(p,encoding="utf-8"))
    except Exception as e: swallowed("background_json",e); j={}   # a broken marker still says "unattended"
    if not isinstance(j,dict): j={}
    if j.get("kind","background")!="background": return None
    out={"label":str(j.get("label") or "output"),"file":None,"date":None,"summary":None}
    pat=j.get("output_glob")
    files=[f for f in glob.glob(os.path.join(root,pat)) if os.path.isfile(f)] if isinstance(pat,str) and pat else []
    def day(f):
        m=OUT_DAY.search(os.path.basename(f))
        return m.group(1) if m else time.strftime("%Y-%m-%d",time.localtime(os.path.getmtime(f)))
    if files:
        f=max(files,key=lambda f:(day(f),os.path.getmtime(f)))
        out.update(file=os.path.relpath(f,root),date=day(f))
        for l in read(f,60):
            m=SUMMARY.match(l)
            if m: out["summary"]=m.group(1)[:120]; break
    return out

# ---- branch lines (#161): which line branched from which, where the parent stopped, what a closed branch concluded.
# The skill's branch-line writes both ends: the parent's beacon (controller.md for the controller) has a "## branches"
# section, one line per branch: "- <date> · 岔出 <branch role> · 父线停在：<sentence>", with " · 已收 <date> · 结论：<sentence>"
# appended once the branch is closed; the branch's own beacon (or work order) says "岔自: <parent role>".
BRANCH=re.compile(r"^- (\d{4}-\d{2}-\d{2}) · 岔出 (\S+) · 父线停在[:\uff1a](.*?)(?: · 已收 (\d{4}-\d{2}-\d{2}) · 结论[:\uff1a](.*))?$")
BRANCH_FROM=re.compile(r"\s*(?:[-*]\s*)?(?:\*\*)?岔自(?:\*\*)?\s*[:\uff1a]\s*`?([A-Za-z0-9_.-]+)")
def branches_of(root):
    """every beacon's branches entries, in file order: parent, role, date, stopped, closed (date or None), result"""
    b=os.path.join(root,"_beacons"); out=[]
    files=[(os.path.join(b,"controller.md"),"controller")]+[(f,os.path.basename(os.path.dirname(f))) for f in sorted(glob.glob(os.path.join(b,"*","beacon.md")))]
    for f,parent in files:
        if parent in ("archive","story") or not os.path.isfile(f): continue
        for l in section(read(f), "branches"):
            m=BRANCH.match(l.rstrip())
            if m: out.append({"parent":parent,"role":m.group(2),"date":m.group(1),"stopped":m.group(3).strip(),
                              "closed":m.group(4),"result":(m.group(5) or "").strip() or None})
    return out
def branched_from(root, role):
    """the role this line branched from (its beacon first: a work order is replaced by the next one), else None"""
    for f in ("beacon.md","assignment.md"):
        p=os.path.join(root,"_beacons",role,f)
        if not os.path.isfile(p): continue
        for l in read(p, 80):
            m=BRANCH_FROM.match(l)
            if m: return m.group(1)
    return None

def fresh_of(path):
    """#144: True when the session has not answered once yet (just /clear-ed or newly started): its transcript holds no
    assistant record and is not a compaction's continuation. Unknown transcript: False"""
    if not path: return False
    try:
        with open(path,"rb") as h:
            if os.fstat(h.fileno()).st_size==0: return True
            with mmap.mmap(h.fileno(),0,access=mmap.ACCESS_READ) as mm:
                return mm.find(b'"type":"assistant"')<0 and mm.find(b'"compact_boundary"')<0
    except OSError as e: swallowed("fresh",e,quiet=True); return False
def transcript_of(sid):
    """Locate a session transcript by id: Claude Code encodes the cwd as a dir name by replacing every
    non-alphanumeric char with '-', so look the file up by id instead of re-deriving the encoding."""
    if not sid: return None
    hits=glob.glob(os.path.expanduser(f"~/.claude/projects/*/{sid}.jsonl"))
    return max(hits,key=os.path.getmtime) if hits else None
# #102: the session -> tmux pane mapping is one function of four inputs, so test/collector/ can replay recorded ones.
# The collector passes Live() maps that read /proc and ~/.claude/sessions/ on each lookup, exactly as before.
class Live(dict):
    """a lookup computed on every access and never stored; a failed read raises KeyError like a missing key"""
    def __init__(self, load): super().__init__(); self.load=load
    def __missing__(self, k): return self.load(k)
def _os(f):
    def load(pid):
        try: return f(pid)
        except OSError: raise KeyError(pid)
    return load
def _session(pid):
    r=session_file(pid)
    if r is None: raise KeyError(pid)
    return r
def pane_rows(out):
    """`list-panes` lines "window pane-id pane-pid session|window name" as [session, window, pane id, pane pid, window name]"""
    rows=[]
    for l in out.splitlines():
        i,pid,pp,rest=l.split(" ",3); s,_,w=rest.partition("|"); rows.append([s,i,pid,pp,w])
    return rows
def map_sessions(agents, panes, proc, sessions):
    """agents = `claude agents --json`; panes = `list-panes` rows [session, window, pane id, pane pid, window name];
    proc = {"ppid","exe","cmdline","cwd","start"} keyed by pid (exe and cmdline only matter for claude processes;
    start = /proc/<pid> mtime); sessions = ~/.claude/sessions/<pid>.json by pid.
    Returns [(record, (tmux session, window index, pane id) or None)] sorted by start time."""
    kids={}
    for c,pp in proc["ppid"].items(): kids.setdefault(pp,[]).append(c)
    def session_file(pid):
        try: return sessions[pid]
        except KeyError: return None
    pane_by_pid = {}
    for p in panes:                      # grouped sessions share panes: prefer the session name without a -NN alias suffix
        pid=int(p[3]); cur=pane_by_pid.get(pid)
        if cur is None or (_re.search(r'-\d+$', cur[0]) and not _re.search(r'-\d+$', p[0])):
            pane_by_pid[pid]=(p[0],p[1],p[2])     # session, window index, pane id (%N)
    def ancestors(pid):
        out=[]
        while pid>1:
            out.append(pid); pid=proc["ppid"].get(pid,0)
        return out
    def is_claude(pid):
        try: return "/claude/versions/" in proc["exe"][pid]
        except KeyError: return False
    def pane_claudes(root):
        """topmost claude processes in a pane's process tree (a claude's own children are not separate lines)"""
        out, todo = [], [root]
        while todo:
            c=todo.pop()
            if is_claude(c): out.append(c)
            else: todo += kids.get(c,[])
        return out
    # Lines come from the panes: every claude process inside a tmux pane is a line, whether or not the
    # registry still lists it. The registry (then the per-pid session file) only fills in name/status/sid.
    # Registry entries with no pane (background continuations) are kept, marked terminal=False.
    reg={a["pid"]:a for a in agents}
    def attach_target(pid):
        """the background session a `claude attach <id|name>` process shows, or None. The argument is the job id,
        or the name or part of it (claude attach --help); only a unique match counts"""
        try: argv=proc["cmdline"][pid]
        except KeyError: return None
        if len(argv)<3 or argv[1]!="attach": return None
        q=argv[2]
        hit=[a for a in agents if a.get("kind")=="background" and q in (a.get("id"),a.get("sessionId"))]
        if not hit: hit=[a for a in agents if a.get("kind")=="background" and q.lower() in (a.get("name") or "").lower()]
        return hit[0] if len(hit)==1 else None
    def argv_name(c):
        """#183: the name a claude was started with (`--name X`, `-n X`, `--name=X`), else None"""
        try: argv=proc["cmdline"][c]
        except KeyError: return None
        for i,x in enumerate(argv[1:],1):
            if x.startswith("--name="): return x[7:] or None
            if x in ("--name","-n") and i+1<len(argv): return argv[i+1] or None
        return None
    def pane_record(c):
        a=reg.get(c) or session_file(c)
        if a: return a
        # #183: neither the registry nor a session file knows it yet (a first run before sign-in): the name it was
        # started with, if any, rather than its folder's name (on a fresh machine that is the user's home folder).
        # #203: Claude Code has not reported a state for it yet (still starting, or held on a first-run / trust screen):
        # "starting", not "idle", so the board does not offer a line that is not up yet as free for work
        try: r={"pid":c,"cwd":proc["cwd"][c],"status":"starting","startedAt":proc["start"][c]*1000}
        except KeyError: return None
        n=argv_name(c)
        return {**r,"name":n} if n else r
    procs=[]                                   # (record, pane location or None)
    seen=set()
    attaches=[]                                # (attach pid, background session it shows, pane) (#50)
    for pane_pid,loc in pane_by_pid.items():
        for c in pane_claudes(pane_pid):
            if c in seen: continue
            b=attach_target(c)
            if b: attaches.append((c,b,loc)); seen.add(c); continue
            a=pane_record(c)
            if not a: continue
            seen.add(c); procs.append((a,loc))
    # a background continuation whose parent still holds a pane never took over (the pane process parked
    # its job, the successor has the same jobId): it is the same conversation, so it is not a second line.
    # The conversation lives on in the successor, though: its sessionId follows /clear, the parked pane
    # process's record does not (#14), so the pane line takes sessionId and status from the successor.
    by_job={}
    for a in agents:
        j=(session_file(a["pid"]) or {}).get("jobId")
        if j and a["pid"] not in seen: by_job[j]=a
    for i,(a,loc) in enumerate(procs):
        s=by_job.get((session_file(a["pid"]) or {}).get("parkedJobId") or "")
        if s and s.get("sessionId"): procs[i]=({**a,"sessionId":s["sessionId"],"status":s.get("status",a.get("status")),"waitingFor":s.get("waitingFor")},loc)
    parked={(session_file(c) or {}).get("parkedJobId") for c in seen}-{None}
    # an attach client is not a session of its own: the attached session's line gets its pane. If that session has
    # a pane already (a second attach, or a parked frontend holding its job), the client stays a line of its own,
    # so its pane is not lost from the board
    attached={}                                # background session pid -> (pane, attach pid)
    for c,b,loc in attaches:
        if b["pid"] in attached or b["pid"] in seen or (session_file(b["pid"]) or {}).get("jobId") in parked:
            a=pane_record(c)
            if a: procs.append((a,loc))
        else: attached[b["pid"]]=(loc,c)
    for a in agents:
        if a["pid"] in seen: continue
        if (session_file(a["pid"]) or {}).get("jobId") in parked: continue
        # the pane is the nearest one above, unless another claude process sits in between: then this session is
        # hosted by it (a background session under the daemon, which runs below whichever session started it) and
        # has no pane of its own; that pane belongs to the host's line (#49)
        loc,front=attached.get(a["pid"],(None,None))
        if front: a={**a,"front":front}
        for p in ([] if loc else ancestors(a["pid"])[1:]):
            if p in pane_by_pid: loc=pane_by_pid[p]; break
            if is_claude(p): break
        procs.append((a,loc))
    procs.sort(key=lambda x:x[0].get("startedAt",0))
    return procs
# ---- #149: what a round reads out of a transcript (fresh, wait, the card's recent) is kept between rounds, which are
# separate processes, in one JSON file on the runtime tmpfs, and reused while the transcript's (size, mtime_ns) stands.
# Only transcript-derived fields are kept: status, work orders, beacons and tmux are read live every round. The file is
# dropped whole when this source file changes (its hash is the version), when it does not parse, or after a reboot; a
# round without it computes everything, as before. Entries of sessions that are gone are not carried over.
CACHE_FILE=os.environ.get("CSB_COLLECTOR_CACHE") or os.path.join(os.environ.get("XDG_RUNTIME_DIR") or LOG_DIR,"csb-collector-cache.json")
_DEPS=set()        # project dirs wait_of() searched for a compacted transcript while computing the current entry
def _version():
    import hashlib
    with open(os.path.abspath(__file__),"rb") as f: return hashlib.sha1(f.read()).hexdigest()
def cache_load():
    try:
        with open(CACHE_FILE,encoding="utf-8") as f: c=json.load(f)
        if c["version"]==_version() and isinstance(c["entries"],dict): return c["entries"]
    except FileNotFoundError: pass
    except Exception as e: swallowed("cache.load",e,quiet=True)
    return {}
def cache_save(entries):
    try:
        tmp=f"{CACHE_FILE}.{os.getpid()}.tmp"
        with open(tmp,"w",encoding="utf-8") as f: json.dump({"version":_version(),"entries":entries},f,ensure_ascii=False)
        os.replace(tmp,CACHE_FILE)                     # tmpfs: nothing to fsync; a torn file would only cost one full round
    except Exception as e: swallowed("cache.save",e)
def _stat_key(path):
    st=os.stat(path); return [st.st_size,st.st_mtime_ns]
def _dir_key(d):
    """the transcripts of a project dir, by name, size and mtime: changes when any of them does"""
    out=[]
    for f in sorted(glob.glob(os.path.join(d,"*.jsonl"))):
        try: out.append([os.path.basename(f)]+_stat_key(f))
        except OSError: pass
    return out
def transcript_fields(path, ctl, card, old, new):
    """(fresh, wait, recent, ok) of a transcript; recent is None unless <card>, ok is False when reading it for the
    card failed. Taken from the last round's entry in <old>
    when the file has not changed since, else computed and stored in <new>. The quiet skips counted while computing
    are stored with the entry and counted again on a hit, so board.json's error counts do not depend on the cache."""
    k=f"{path}|{int(ctl)}"; key=None
    if path:
        try: key=_stat_key(path)
        except OSError: pass
    e=old.get(k) if key else None
    if e and e.get("key")==key and (e.get("card") or not card) and all(_dir_key(d)==dk for d,dk in e.get("deps",{}).items()):
        new[k]=e
        for site,n in e.get("skipped",{}).items(): errs["skipped"][site]=errs["skipped"].get(site,0)+n
        return e["fresh"],e["wait"],e["recent"] if card else None,True
    _DEPS.clear(); sk0=dict(errs["skipped"]); sw0=sum(errs["swallowed"].values())
    deps0={d:_dir_key(d) for d in ([os.path.dirname(path)] if key else [])}    # read before computing: a change meanwhile shows next round
    fresh=fresh_of(path)
    try: wait=wait_of(path,ctl)
    except Exception as ex: swallowed("wait",ex,what=path); wait=None
    recent=None; ok=True
    try: recent=recent_of(path,ctl) if card else None
    except Exception as ex: swallowed("card",ex,what=path); ok=False     # a file replaced mid-read: no card this round, not no board
    if key and sum(errs["swallowed"].values())==sw0:        # a round that hit a real error is not kept: it is tried again
        new[k]={"key":key,"card":bool(card),"fresh":fresh,"wait":wait,"recent":recent,
                "deps":{d:deps0.get(d) or _dir_key(d) for d in _DEPS},
                "skipped":{s:n-sk0.get(s,0) for s,n in errs["skipped"].items() if n>sk0.get(s,0)}}
    return fresh,wait,recent,ok
REGNAME=os.path.expanduser("~/.claude/skills/controller-staff/reference/bin/regname")
def regname(root,_cache={}):
    """workspace registration name from the skill's regname (#107: <project>-<shell> under ~/workspace/<project>/,
    else the root's basename), once per root a round; regname missing or failing gives the basename"""
    if root not in _cache:
        try:
            r=subprocess.run([REGNAME,root],capture_output=True,text=True,timeout=5)
            _cache[root]=r.stdout.strip() if r.returncode==0 and r.stdout.strip() else None
            if not _cache[root]: swallowed("regname",RuntimeError(f"exit {r.returncode}"),quiet=True)
        except Exception as e: swallowed("regname",e,quiet=True); _cache[root]=None
    return _cache[root] or os.path.basename(root)

# ---- #179: a workspace is on the board even with no session running in it. The skill's registry (instances.tsv under
# its releases folder, one "<name><TAB><root>" a line, written by promote and the migrations) is read once a round; no
# folder is scanned. A registered root already on the board through a session is left as it is (its key stays the one
# regname gave); one whose folder or _beacons/ is gone is left out, as actions.registered() does.
def instances_file():
    return os.path.join(os.environ.get("CS_SKILL_ROOT") or os.path.expanduser("~/.claude/skills/controller-staff"),"releases","instances.tsv")
def registered_roots():
    """[(name, root)] of the registry, in its order; [] when there is none"""
    try:
        with open(instances_file(),encoding="utf-8") as f: rows=[l.rstrip("\n").split("\t") for l in f if not l.startswith("#")]
    except FileNotFoundError: return []
    except Exception as e: swallowed("instances",e); return []
    return [(r[0].strip(),r[1].strip()) for r in rows if len(r)>=2 and r[0].strip() and os.path.isabs(r[1].strip())]
def add_registered(ws):
    have={os.path.realpath(w["root"]) for w in ws.values() if w.get("root")}
    for name,root in registered_roots():
        real=os.path.realpath(root)
        if real in have or name in ws or not os.path.isdir(os.path.join(real,"_beacons")): continue
        shell=os.path.basename(real); project=name[:-len(shell)-1] if name!=shell and name.endswith("-"+shell) else None
        try: meta=workspace_meta(real)
        except Exception as e: swallowed("registered.meta",e,what=real); meta={"pending":[],"waiting":[],"handoff":None}
        ws[name]={"root":real,"tmux":"","shell":shell,"project":project,"lines":[],**meta}; have.add(real)

# ---- #209: a line with no session running is still on the board, asleep. The lines a workspace has are its root (the
# controller) and every role in its _beacons/roles.tsv whose folder exists; one with no live session in this round is
# listed under "asleep" with when it was last active (its newest transcript in Claude Code's project folder for that
# folder, else its work order's mtime), the newest session id there (what a wake resumes) and its last work order's
# title / state. Nothing is scanned beyond those folders; no process is started.
def project_dir(folder):
    """Claude Code's transcript folder for a cwd: every non-alphanumeric char of the real path becomes '-'"""
    return os.path.expanduser("~/.claude/projects/"+re.sub(r"[^A-Za-z0-9]","-",os.path.realpath(folder)))
def newest_transcript(folder):
    """(mtime, session id) of the newest top-level *.jsonl in folder's project dir; (None, None) when there is none"""
    best=(None,None)
    try:
        with os.scandir(project_dir(folder)) as it:
            for e in it:
                if e.name.endswith(".jsonl") and e.is_file():
                    m=e.stat().st_mtime
                    if best[0] is None or m>best[0]: best=(m,e.name[:-6])
    except FileNotFoundError: pass
    except Exception as e: swallowed("asleep.scan",e,what=folder)
    return best
# #214: a line with no live session is asleep only when it was put down to come back to — a line-sleep bookmark, or a
# work order whose job is not done — or when it is the controller; otherwise its job is done and it is closed: not drawn
# (listed apart under "closed", so the tab of a line just /exit-ed can still start it again). Nothing is deleted.
# "Done" is the skill's own closed states (line-sleep is_closed: delivered / archived / closed / cancelled) plus the
# completed spellings older workspaces wrote ("✅ 已完成", "完成"); a paused order was put down to come back: asleep.
DONE_STATE=re.compile(r"^[^\w]*(delivered|closed|archived|cancel+ed|done|completed|已完成|完成|已交付|已关闭)",re.I)
def order_done(state):
    return bool(DONE_STATE.match(state or ""))
# B264: a line on standby has no work in hand, so it is not "not done" either: the state says so (standby / idle /
# 待命 / 空闲 first, or 无在途工单), or the state is blank and the title says 无在途工单 ("(无在途工单)上一单见 …").
# The same table as the skill's line-sleep IDLE_JQ / order_free (v4.95), which no longer skips such a line as "order
# not delivered"; both have the same cases in a unit test. active / assigned / queued / anything unclear stays open.
IDLE_STATE=re.compile(r"^[\W\ufe0f]*(?:(?:standby|idle)\b|待命|空闲|(?:无|没有)在途工单)",re.I)
def order_free(state, title=""):
    """no work in hand: the order is done, or it says the line is on standby"""
    st=(state or "").strip()
    return order_done(st) or bool(IDLE_STATE.match(st)) or (not st and bool(IDLE_STATE.match((title or "").strip())))
# ---- B264 step 3: automatic sleep. The settings file is shared with the skill's line-sleep --auto and the head's
# ws-sweep (one file; CS_SLEEP_CONFIG points elsewhere in tests); missing file or key = the default.
def sleep_cfg():
    d={"auto_sleep_days":3,"expire_days":30,"mode":"list"}
    try:
        with open(os.environ.get("CS_SLEEP_CONFIG") or os.path.expanduser("~/.config/controller-staff/sleep.json"),encoding="utf-8") as f: j=json.load(f)
        if isinstance(j,dict): d.update({k:j[k] for k in d if k in j})
    except (OSError,ValueError): pass
    if not isinstance(d["expire_days"],(int,float)) or d["expire_days"]<=0: d["expire_days"]=30
    return d
# #231: which workspace is the head (the one that looks after the others' shared layer: pinned first on Home, centred
# and drawn in the head accent in Flow) is the machine's setting, not the code's: "workspace" in
# ~/.config/controller-staff/head.json (CS_HEAD_CONFIG points elsewhere in tests), a registration name as on the board.
# Missing file or key = null: no workspace is set apart.
def head_ws():
    try:
        with open(os.environ.get("CS_HEAD_CONFIG") or os.path.expanduser("~/.config/controller-staff/head.json"),encoding="utf-8") as f: j=json.load(f)
    except FileNotFoundError: return None
    except (OSError,ValueError) as e: swallowed("head.cfg",e); return None
    w=j.get("workspace") if isinstance(j,dict) else None
    return w.strip() if isinstance(w,str) and w.strip() else None
def keep_awake(root, role):
    """the line is marked never to be put to sleep automatically: _beacons/<role>/keep-awake (the controller's
    _beacons/controller.keep-awake), an empty file the board's "Don't auto-sleep" makes or removes"""
    return os.path.exists(os.path.join(root,"_beacons","controller.keep-awake" if role=="controller" else os.path.join(role,"keep-awake")))
def asleep_of(root, live_roles, handoff=None, now=None, closed=None, expire_days=None):
    """[{role, cwd, last, days, sid, title, state, name, parent}] of root's lines with no live session, controller first;
    the closed ones (#214) go to `closed` when a list is given, else are left out. B264: a line put to sleep
    automatically (bookmark by=auto) whose work order is done and that nobody woke for expire_days is closed too
    (`expired`); one the user put to sleep (manual / workspace) never expires, nor does one whose order is not done"""
    now=now or time.time(); out=[]
    lines=[(root,"controller")]+sorted(((f,r) for f,r in roles_map(root)), key=lambda x: x[1])
    if not os.path.isfile(os.path.join(root,"_beacons","roles.tsv")): lines+=relative_roles(root)   # #220: a light workspace's lines
    for folder,role in lines:
        if role in live_roles or not os.path.isdir(folder): continue
        last,sid=newest_transcript(folder)
        has_order=False
        if role=="controller": asg={"title":(handoff or {}).get("title","")} if handoff else {}
        else:
            p=os.path.join(root,"_beacons",role,"assignment.md"); asg=assignment(p); has_order=os.path.isfile(p)
            if last is None:
                try: last=os.path.getmtime(p)
                except OSError: pass
        rel=os.path.relpath(folder,root)
        row={"role":role,"cwd":rel,"last":int(last) if last else None,
             "days":int((now-last)//86400) if last else None,"sid":sid,
             "title":asg.get("title",""),"state":asg.get("state","")}
        bm=bookmark_of(root,role,folder)          # #211: put to sleep by line-sleep: the conversation it slept in, and when
        if not (role=="controller" or bm or (has_order and not order_free(row["state"],row["title"]))):   # #214: closed
            if closed is not None: closed.append({k:row[k] for k in ("role","cwd","last","title","state")})
            continue
        if bm and expire_days and bm["by"]=="auto" and role!="controller" and has_order and order_free(row["state"],row["title"]) \
                and bm["at"] and now-bm["at"]>=expire_days*86400:                      # B264: expired
            if closed is not None: closed.append({**{k:row[k] for k in ("role","cwd","last","title","state")},"expired":True})
            continue
        row["keep_awake"]=keep_awake(root,role)
        if bm:
            row.update(sid=bm["sid"] or sid,slept=bm["at"],by=bm["by"])
            if bm["at"]: row["days"]=int((now-bm["at"])//86400)
        # #221: the grey row keeps the session name it had awake (its bookmark, else its work order's name), and
        # says which line it branched from, so the sidebar draws a family together whichever of them sleeps
        nm=(bm or {}).get("name") or (order_name(os.path.join(root,"_beacons",role,"assignment.md")) if role!="controller" else None)
        if nm: row["name"]=nm
        par=branched_from(root,role) if role!="controller" else None
        if par: row["parent"]=par
        out.append(row)
    return out
def bookmark_of(root, role, folder):
    """{sid, at, by} from the line's line-sleep bookmark (_beacons/<role>/asleep.json, the controller's
    _beacons/controller.asleep.json); sid only when its transcript is still there; None without a bookmark"""
    p=os.path.join(root,"_beacons","controller.asleep.json" if role=="controller" else os.path.join(role,"asleep.json"))
    try:
        with open(p,encoding="utf-8") as f: d=json.load(f)
    except (OSError,ValueError): return None
    if not isinstance(d,dict): return None
    sid=str(d.get("session_id") or "")
    ok=re.fullmatch(r"[0-9a-f-]{36}",sid) and os.path.isfile(os.path.join(project_dir(folder),sid+".jsonl"))
    at=d.get("slept_epoch"); by=d.get("by"); nm=d.get("name")
    return {"sid":sid if ok else None,"at":int(at) if isinstance(at,(int,float)) else None,"by":by if by in ("manual","workspace","auto") else None,
            "name":nm.strip()[:80] if isinstance(nm,str) and nm.strip() else None}   # #221
ORDER_NAME=re.compile(r"^\s*(?:-\s*)?\*{0,2}name\*{0,2}\s*[:\uff1a]\s*`?([^`\s]+)",re.M|re.I)
def order_name(path):
    """#221: the session name a work order gives its line (`- **name**: <name>`), None without one"""
    m=ORDER_NAME.search("\n".join(read(path,80)))
    return m.group(1)[:80] if m else None
def add_asleep(ws, now=None):
    exp=sleep_cfg()["expire_days"]
    for w in ws.values():
        if w.get("other") or not w.get("root"): continue
        closed=[]
        try: w["asleep"]=asleep_of(w["root"],{l["role"] for l in w["lines"]},w.get("handoff"),now,closed,exp)
        except Exception as e: swallowed("asleep",e,what=w["root"]); w["asleep"]=[]
        w["closed"]=closed                                              # #214: not drawn; a just-ended tab may start it again
        w["can_sleep"]=bool(skill_tool(w["root"],"line-sleep"))      # #211: Sleep needs the skill's line-sleep (v4.90); #220: its own or the current release's
        if not w["can_sleep"]: w["sleep_pin"]=pinned_to(w["root"])    # #220: why not, in the menu's words: pinned to an old release, or the skill has none

# ---- #216: a round must never make a live line vanish from the shared board.json. Two guards:
# (1) board.json records the tmux socket its round looked at. A round on another socket (a test calling actions with
#     CS_TMUX_SOCKET set to a sandbox server, whose refresh_soon runs this file) sees none of the real panes; it must not
#     overwrite a board.json the main loop wrote on its own socket within SOCKET_HOLD s. CSB_SOCKET_SWITCH=1 overrides.
# (2) a line of the last board.json that this round did not list, while its claude process still runs, is carried over
#     as it was (at most CARRY_MAX rounds, marked "carried"), so it never turns into asleep / closed on one bad read.
SOCKET_HOLD=300; CARRY_MAX=3
def foreign_round(cur, mtime, now=None, sock=None):
    """True when this round's socket differs from the one the last board.json (written within SOCKET_HOLD s) used"""
    if os.environ.get("CSB_SOCKET_SWITCH"): return False
    sock=sock or SOCKET; now=now or time.time()
    prev=cur.get("tmux_socket") if isinstance(cur,dict) else None
    return bool(prev) and prev!=sock and mtime is not None and now-mtime<SOCKET_HOLD
def alive_claude(pid):
    try: return "/claude/versions/" in os.readlink(f"/proc/{pid}/exe")
    except OSError: return False
def carry_lines(ws, cur, alive=alive_claude):
    """[(ws key, role, pid)] carried from cur (the last board.json) into ws: its lines whose pid this round did not list
    but whose claude process still runs, CARRY_MAX rounds at most"""
    if not isinstance(cur,dict): return []
    have={l.get("pid") for w in ws.values() for l in w.get("lines",[])}; out=[]
    for k,ow in (cur.get("workspaces") or {}).items():
        if not isinstance(ow,dict) or ow.get("other"): continue
        for l in ow.get("lines") or []:
            p=l.get("pid") if isinstance(l,dict) else None
            if not isinstance(p,int) or p in have or (l.get("carried") or 0)>=CARRY_MAX or not alive(p): continue
            w=ws.get(k)
            if w is None: w=ws[k]={**{x:y for x,y in ow.items() if x not in ("asleep","closed")},"lines":[]}
            w["lines"].append({**l,"carried":(l.get("carried") or 0)+1}); have.add(p); out.append((k,l.get("role"),p))
    return out

def main():
    """one collection round: tmux + `claude agents` -> board.json (#103: top level only defines, so tests can import)"""
    agents = json.loads(sh("claude agents --json") or "[]")
    # numbers first, then the session name up to '|': a session name can have blanks in it
    panes = pane_rows(sh(TMUX+" list-panes -a -F '#I #{pane_id} #{pane_pid} #S|#W'"))
    ppid_of={}
    for l in sh("ps -e -o pid=,ppid=").splitlines():
        c,pp=map(int,l.split()); ppid_of[c]=pp
    win_act={}
    for l in sh(TMUX+" list-windows -a -F '#S:#I #{window_activity}'").splitlines():
        k,v=l.rsplit(" ",1); win_act[k]=int(v)
    reg={a["pid"]:a for a in agents}
    proc={"ppid":ppid_of,"exe":Live(_os(lambda p:os.readlink(f"/proc/{p}/exe"))),
          "cmdline":Live(_os(lambda p:open(f"/proc/{p}/cmdline","rb").read().decode(errors="replace").split("\0"))),
          "cwd":Live(_os(lambda p:os.readlink(f"/proc/{p}/cwd"))),"start":Live(_os(lambda p:os.stat(f"/proc/{p}").st_mtime))}
    procs=map_sessions(agents,panes,proc,Live(_session))
    old=cache_load(); new={}                    # #149
    ws={}
    for a,loc in procs:
        sess = loc[0] if loc else "(not in tmux)"
        cwd=a["cwd"]; root=None; d=cwd
        while d and d!="/":                       # walk up to the nearest dir containing _beacons/ = a controller-staff workspace; skip sessions outside one
            if os.path.isdir(os.path.join(d,"_beacons")): root=d; break
            d=os.path.dirname(d)
        # pane-level target (#28): two claude sessions split in one window are two targets. The pane part is the
        # pane id (%N), not the index: indexes shift when a neighbouring pane closes, ids are never reused
        target=f"{loc[0]}:{loc[1]}.{loc[2]}" if loc else None
        if not root:                             # #129: a session outside every workspace is listed under "other" when it has a tmux pane; no beacons to read
            if not loc: continue
            key,rel,role="other",cwd,"other"
            w=ws.setdefault(key,{"root":"","tmux":"","shell":"Other sessions","project":None,"other":True,"lines":[],"pending":[],"waiting":[],"handoff":None})
            asg={}
        else:
            key=regname(root)
            rel=os.path.relpath(cwd,root) if cwd!=root else "."
            role=role_of(rel,root)
            # #109: the card titles the shell (root's basename) and shows the project prefix of a v5 registration name as a tag
            shell=os.path.basename(root); project=key[:-len(shell)-1] if key!=shell and key.endswith("-"+shell) else None
            w=ws.setdefault(key,{"root":root,"tmux":sess,"shell":shell,"project":project,"lines":[],**workspace_meta(root)})
            asg=assignment(os.path.join(root,"_beacons",role,"assignment.md")) if role!="controller" else {}
        act=win_act.get(f"{loc[0]}:{loc[1]}") if loc else None
        w["lines"].append({                      # #203: a session with no state reported yet is "starting", not idle
            "name":a.get("name") or os.path.basename(cwd),"status":a.get("status") or "starting","pid":a["pid"],
            "cwd":rel,"role":role,"target":target,"terminal":target is not None,
            "registered":a["pid"] in reg,"front":a.get("front"),
            "since":time.strftime("%m-%d %H:%M",time.localtime(a["startedAt"]/1000)),
            "last":time.strftime("%m-%d %H:%M",time.localtime(act)) if act else None,
            "title":asg.get("title",""),"state":asg.get("state",""),
            "parent":branched_from(root,role) if root and role!="controller" else None,   # #161
            "sid":a.get("sessionId"),
            "transcript":transcript_of(a.get("sessionId"))})
        ln=w["lines"][-1]
        if root: ln["keep_awake"]=keep_awake(root,role)                      # B264: "Don't auto-sleep"
        if root and not skill_knows(root,rel): ln["unreg"]=True              # #220: the skill's roster does not know it: Sleep greyed
        ln["fresh"],ln["wait"],recent,ok=transcript_fields(ln["transcript"],role=="controller",bool(root),old,new)
        _TAILS.clear(); _LINES.clear()
        if ln["status"]=="waiting":              # a dialog is open in the session (permission, question, ...): Claude Code's own state
            sf=session_file(a["pid"]) or {}
            ln["ask"]={"what":a.get("waitingFor") or sf.get("waitingFor") or "input needed","ts":int((sf.get("statusUpdatedAt") or 0)/1000) or None}
        if not root or not ok: ln["card"]=None; continue    # #129: nothing on disk describes an outside session
        try: w["lines"][-1]["card"]=card_of(root,role,rel,w["lines"][-1]["transcript"],(recent,))
        except Exception as e: swallowed("card",e,what=ln.get("sid")); w["lines"][-1]["card"]=None     # a file replaced mid-read (dispatch archives work orders): skip this card, not the board
    out=f"{ROOT}/board.json"
    try:
        with open(out,encoding="utf-8") as f: cur=json.load(f)
        cur_m=os.path.getmtime(out)
    except FileNotFoundError: cur,cur_m=None,None
    except Exception as e: swallowed("board.read",e,quiet=True); cur,cur_m=None,None
    if foreign_round(cur,cur_m):                 # #216
        log.warning("round on tmux socket %s not written: board.json was written on %s %.0f s ago",SOCKET,cur.get("tmux_socket"),time.time()-cur_m)
        print(f"not written: this round looked at tmux socket {SOCKET}, board.json is kept by the round on {cur.get('tmux_socket')}")
        return
    add_registered(ws)                           # #179
    for k,r,p in carry_lines(ws,cur):            # #216: listed last round, process still running: not gone
        log.warning("carried %s/%s pid %s: running but not listed this round",k,r,p)
    add_asleep(ws)                               # #209
    if errs["skipped"]: log.info("skipped this round: %s",json.dumps(errs["skipped"]))
    data={"generated":time.strftime("%Y-%m-%d %H:%M:%S"),"workspaces":ws,"head":head_ws(),"errors":errs,"tmux_socket":SOCKET}   # head: #231
    if new!=old: cache_save(new)
    # #99: write a sibling tmp, fsync, then rename, so readers never see half a file (out / cur read above, #216)
    # #149: a round that found nothing new does not write the file again; it only touches it, so the mtime still says
    # the collector is alive and the tray's directory watch still fires. "generated" is then the last change.
    txt=json.dumps(data,ensure_ascii=False,separators=(",",":")); body=lambda d: {k:v for k,v in d.items() if k!="generated"}
    if isinstance(cur,dict) and body(cur)==body(json.loads(txt)):
        os.utime(out)
    else:
        tmp=f"{out}.{os.getpid()}.tmp"     # #162: the server may run one round of its own beside the 30 s loop
        with open(tmp,"w",encoding="utf-8") as f: f.write(txt); f.flush(); os.fsync(f.fileno())
        os.replace(tmp,out)
    print(f"{len(procs)} sessions ({len(agents)} registered) → {len(ws)} workspaces")

def auto_restart():
    """#197: after the round, restart the board lines that have stayed restartable for 2 min (restart.auto_sweep)"""
    try:
        import restart
        with open(f"{ROOT}/board.json",encoding="utf-8") as f: ws=json.load(f)["workspaces"]
        jid=restart.auto_sweep(ws)
        if jid: log.info("automatic restart started: job %s",jid)
    except Exception as e: swallowed("auto_restart",e)

if __name__ == "__main__": main(); auto_restart()

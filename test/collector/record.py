"""Record the live inputs of map_sessions() into a sample (#102): python3 test/collector/record.py <name>
The expected lines are what the current code gives, so check them by eye before committing a new sample."""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "..", "csb")]
from test_collector import load_map, lines
from tmuxsock import SOCKET

def sh(*c): return subprocess.run(c, capture_output=True, text=True).stdout
agents = json.loads(sh("claude", "agents", "--json") or "[]")
panes = [l.split(" ", 4) for l in sh("tmux", "-S", SOCKET, "list-panes", "-a", "-F", "#S #I #{pane_id} #{pane_pid} #W").splitlines()]
ppid = {}
for l in sh("ps", "-e", "-o", "pid=,ppid=").splitlines():
    c, pp = map(int, l.split()); ppid[c] = pp
proc = {"ppid": ppid, "exe": {}, "cmdline": {}, "cwd": {}, "start": {}}
for pid in ppid:                       # only claude processes are looked up past exe; a missing exe reads as not claude
    try:
        exe = os.readlink(f"/proc/{pid}/exe")
        if "/claude/versions/" not in exe: continue
        proc["exe"][pid] = exe
        proc["cmdline"][pid] = open(f"/proc/{pid}/cmdline", "rb").read().decode(errors="replace").split("\0")
        proc["cwd"][pid] = os.readlink(f"/proc/{pid}/cwd")
        proc["start"][pid] = os.stat(f"/proc/{pid}").st_mtime
    except OSError: pass
sessions = {}
for pid in set(proc["exe"]) | {a["pid"] for a in agents}:
    try: sessions[pid] = json.load(open(os.path.expanduser(f"~/.claude/sessions/{pid}.json"), encoding="utf-8"))
    except (OSError, ValueError): pass
s = {"source": "recorded live " + subprocess.run(["date", "+%F %T"], capture_output=True, text=True).stdout.strip(),
     "agents": agents, "panes": panes, "proc": proc, "sessions": sessions}
s["expected"] = lines(load_map()(agents, panes, proc, sessions))
json.dump(s, open(os.path.join(HERE, f"sample-{sys.argv[1]}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(s["expected"]), "lines")

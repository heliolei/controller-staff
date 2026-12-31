"""Contract tests for the collector's session -> tmux pane mapping (#102).

Each sample-*.json holds the four inputs of csb/collector.py's map_sessions() and the lines it must give.
The collector only runs a round from main() (#116), so the module is imported as it is.
Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, json, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]   # csb/ too: the collector imports its sibling tmuxsock

def load_map():
    return importlib.import_module("csb.collector").map_sessions

def inputs(s):
    """JSON keys are strings: pids back to int"""
    proc = {k: {int(p): v for p, v in d.items()} for k, d in s["proc"].items()}
    return s["agents"], s["panes"], proc, {int(p): v for p, v in s["sessions"].items()}

def lines(procs):
    """what the board takes from each mapped line"""
    return [{"pid": a["pid"], "name": a.get("name"), "sid": a.get("sessionId"), "status": a.get("status", "idle"),
             "cwd": a["cwd"], "target": f"{loc[0]}:{loc[1]}.{loc[2]}" if loc else None, "front": a.get("front")}
            for a, loc in procs]

class Mapping(unittest.TestCase):
    def test_unreported_session_is_starting_not_idle(self):
        """#203: a claude in a pane that neither `claude agents` nor a session file knows yet has reported no state:
        it is "starting", never "idle" (the board would offer a line that is not up yet as free for work)"""
        V = "/Users/u/.local/share/claude/versions/2.1.300"
        proc = {"ppid": {100: 1, 101: 100}, "exe": {101: V}, "cmdline": {101: ["claude", "--name", "fix9"]},
                "cwd": {101: "/w/_lines/fix9"}, "start": {101: 4000.0}}
        (a, loc), = load_map()([], [["w", "2", "%7", "100", "bash"]], proc, {})
        self.assertEqual((a["status"], a.get("name"), loc), ("starting", "fix9", ("w", "2", "%7")))

def _case(path):
    def test(self):
        with open(path, encoding="utf-8") as f: s = json.load(f)
        self.assertEqual(lines(load_map()(*inputs(s))), s["expected"])
    return test

for f in sorted(os.listdir(HERE)):
    if f.startswith("sample-") and f.endswith(".json"):
        setattr(Mapping, "test_" + f[7:-5].replace("-", "_"), _case(os.path.join(HERE, f)))

if __name__ == "__main__":
    unittest.main()

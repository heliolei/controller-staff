"""/api/health shares one answer between windows, except a line's live status (#151).

The tmux probe runs once per HEALTH_TTL however many windows ask; `live` is read from the registry on every call.
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, json, os, sys, tempfile, time, types, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder, never the real ~/.cache/controller-staff-board
s = importlib.import_module("csb.server")

class Health(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.probes = 0
        def run(cmd, **kw):
            self.probes += 1
            return types.SimpleNamespace(returncode=0, stdout="a\nb\n", stderr="")
        fake = types.SimpleNamespace(run=run, TimeoutExpired=s.subprocess.TimeoutExpired)
        for name, value in (("subprocess", fake), ("board", lambda: {}), ("SESS_ENV", self.dir.name), ("HEALTH_TTL", 0.2),
                            ("_health_kept", None), ("_health_at", 0.0)):
            self.addCleanup(setattr, s, name, getattr(s, name)); setattr(s, name, value)
        self.status("idle")

    def status(self, st):
        with open(os.path.join(self.dir.name, "42.json"), "w", encoding="utf-8") as f:
            json.dump({"pid": 42, "sessionId": "abc", "status": st, "statusUpdatedAt": 1}, f)

    def test_windows_share_one_probe(self):
        a, b, c = s.health(), s.health(), s.health()
        self.assertEqual(self.probes, 1)
        self.assertEqual((a["up"], a["sessions"]), (True, 2))
        self.assertEqual({k: v for k, v in b.items() if k != "live"}, {k: v for k, v in c.items() if k != "live"})

    def test_probe_again_after_ttl(self):
        s.health(); time.sleep(0.25); s.health()
        self.assertEqual(self.probes, 2)

    def test_live_is_never_kept(self):
        self.assertEqual(s.health()["live"]["lines"]["42"]["status"], "idle")
        self.status("busy")
        h = s.health()
        self.assertEqual(self.probes, 1)                                  # the kept answer was used ...
        self.assertEqual(h["live"]["lines"]["42"]["status"], "busy")      # ... and the status is the one on disk now

    def test_exited_is_in_the_shared_answer(self):              # #168
        self.assertEqual(s.health()["exited"], [])

class NoTmux(unittest.TestCase):
    """#237 (B301): with no tmux on PATH the probe raises FileNotFoundError; health still answers, tmux "missing"."""
    def setUp(self):
        def run(cmd, **kw): raise FileNotFoundError(2, "No such file or directory", cmd[0])
        fake = types.SimpleNamespace(run=run, TimeoutExpired=s.subprocess.TimeoutExpired)
        for name, value in (("subprocess", fake), ("board", lambda: {}), ("_health_kept", None), ("_health_at", 0.0)):
            self.addCleanup(setattr, s, name, getattr(s, name)); setattr(s, name, value)

    def test_health_answers_without_tmux(self):
        h = s.health()
        self.assertEqual((h["up"], h["tmux"], h["sessions"]), (False, "missing", 0))

    def test_tmux_installed_says_so(self):
        s.subprocess.run = lambda cmd, **kw: types.SimpleNamespace(returncode=1, stdout="", stderr="no server running")
        h = s.health()
        self.assertEqual((h["up"], h["tmux"]), (False, "installed"))

class Exited(unittest.TestCase):
    """#168: the pids of board.json lines whose process has ended, for the page to drop at the next health poll"""
    def test_only_ended_processes(self):
        p = s.subprocess.Popen([sys.executable, "-c", "pass"]); p.wait()        # a pid that has just ended
        b = {"workspaces": {"a": {"lines": [{"pid": os.getpid()}, {"pid": p.pid}, {"pid": 1}, {"pid": "x"}, {}]},
                            "b": None, "c": {"lines": None}}}
        self.assertEqual(s.exited(b), [p.pid])
        self.assertEqual(s.exited({}), [])

    def test_a_restarting_pid_is_not_listed(self):                     # #36: its tab follows it to the new pid
        p = s.subprocess.Popen([sys.executable, "-c", "pass"]); p.wait()
        self.addCleanup(setattr, s.restart, "recent_jobs", s.restart.recent_jobs)
        s.restart.recent_jobs = lambda: [{"oldpid": p.pid, "done": False}]
        self.assertEqual(s.exited({"workspaces": {"a": {"lines": [{"pid": p.pid}]}}}), [])

if __name__ == "__main__":
    unittest.main()

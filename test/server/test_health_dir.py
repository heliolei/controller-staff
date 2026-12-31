"""Health readings without CSB_HEALTH_DIR: the server has no built-in path to a health directory, reads nothing and
gives null for every reading, without an error (#7b: no machine-specific default).
Run: python3 -m unittest discover -s test/server -v
"""
import json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
CODE = """
import sys, json; sys.path[:0] = [%r, %r]
import isolate, importlib
s = importlib.import_module("csb.server")
s.board = lambda: {}
print(json.dumps({"dir": s.HEALTH_DIR, "fd": s.renderer_fd(), "stuck": s.stuck_procs(), "guard": s.guard_integrity(),
                  "backup": s.claude_backup(), "lint": s.beacon_lint(), "frozen": s.frozen(), "sleep": s.auto_sleep()}))
"""

def run(env):
    code = CODE % (os.path.abspath(REPO), os.path.abspath(HERE))
    out = subprocess.run([sys.executable, "-c", code], cwd=os.path.join(REPO, "csb"), env=env, capture_output=True, text=True, timeout=60)
    if out.returncode: raise AssertionError(out.stderr[-2000:])
    return json.loads(out.stdout.strip().splitlines()[-1])

class HealthDir(unittest.TestCase):
    def env(self, **kw):
        e = {k: v for k, v in os.environ.items() if k not in ("CSB_HEALTH_DIR", "CSB_BOARD_FD", "CSB_STUCK_PROCS")}
        e.update(kw); return e

    def test_unset_reads_nothing(self):
        r = run(self.env())
        self.assertIsNone(r.pop("dir"))
        self.assertIsNone(r["fd"]); self.assertIsNone(r["stuck"]); self.assertIsNone(r["guard"])

    def test_set_reads_the_directory(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "board-fd.json"), "w") as f: json.dump({"max": 7, "warn": True, "ts": "t"}, f)
            with open(os.path.join(d, "stuck-procs.json"), "w") as f: json.dump({"count": 0, "ts": "t"}, f)
            r = run(self.env(CSB_HEALTH_DIR=d))
        self.assertEqual(r["dir"], d)
        self.assertEqual(r["fd"], {"max": 7, "warn": True, "ts": "t"})
        self.assertEqual(r["stuck"]["count"], 0)

if __name__ == "__main__":
    unittest.main()

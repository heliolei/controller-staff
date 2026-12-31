"""restart.launch_script(): no per-second loop; exec the skill's line-hold when it marks the pane, else mark inline (#174).

Run: python3 -m unittest discover -s test/server -v
The script is run for real, outside tmux (no TMUX/TMUX_PANE: the inline marking is skipped), with a fake claude.
"""
import importlib, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
r = importlib.import_module("restart")

class Launch(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory(); self.addCleanup(self.t.cleanup); self.d = self.t.name
        self.old = r.LINE_HOLD; self.addCleanup(setattr, r, "LINE_HOLD", self.old)

    def script(self, cmd):
        return r.launch_script("t", "0" * 8 + "-0000-0000-0000-" + "0" * 12, "20261122-000000", "0022", self.d, cmd)

    def hold(self, body, name):
        p = os.path.join(self.d, name)
        with open(p, "w") as f: f.write("#!/bin/bash\n" + body)
        os.chmod(p, 0o755); return p

    def run_script(self, s):
        p = os.path.join(self.d, "launch.sh")
        with open(p, "w") as f: f.write(s)
        env = {k: v for k, v in os.environ.items() if k not in ("TMUX", "TMUX_PANE")}
        try: return subprocess.run(["bash", p], cwd=self.d, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=3).stdout
        except subprocess.TimeoutExpired as e: return (e.stdout or b"").decode() if isinstance(e.stdout, bytes) else (e.stdout or "")

    def test_no_loop(self):
        s = self.script("claude --resume x")
        for bad in ("while sleep", "pgrep", "stty", "kill -CONT", "& w=$!"): self.assertNotIn(bad, s)
        self.assertIn("trap '' TSTP TTIN TTOU", s)

    def test_execs_marking_line_hold_first(self):
        old = self.hold("echo OLD-HOLD \"$@\"\n", "old-hold")                       # no @cs_claude: an older line-hold
        new = self.hold("# sets @cs_claude\necho NEW-HOLD \"$@\"\n", "new-hold")
        r.LINE_HOLD = (old, new)
        out = self.run_script(self.script("echo CLAUDE"))
        self.assertIn("NEW-HOLD echo CLAUDE", out); self.assertNotIn("OLD-HOLD", out)
        self.assertNotIn("line exited", out)                                          # exec: the inline part never runs

    def test_inline_without_line_hold(self):
        r.LINE_HOLD = (os.path.join(self.d, "missing-1"), os.path.join(self.d, "missing-2"))
        s = self.script("echo CLAUDE")
        self.assertIn('set-option -p -t "$TMUX_PANE" @cs_claude 1', s)
        self.assertIn('set-option -p -u -t "$TMUX_PANE" @cs_claude', s)
        out = self.run_script(s)                                                      # holds (read loop) until the timeout
        self.assertIn("CLAUDE", out); self.assertIn("line exited; the controller resumes it", out)

    def test_paths_follow_skill_root(self):
        self.assertTrue(self.old[0].endswith("/releases/current/bin/line-hold"))
        self.assertTrue(self.old[1].endswith("/reference/bin/line-hold"))

if __name__ == "__main__": unittest.main()

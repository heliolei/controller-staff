"""restart.auto_sweep(): a board line restartable for 2 min without a break restarts by itself, shown or not (#197).

Run: python3 -m unittest discover -s test/server -v
Nothing real is checked or restarted: check() and start() are replaced, state goes to a temp folder.
"""
import os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import restart as R

def board(*lines):
    return {"W": {"lines": [{"pid": p, "target": f"W:{i}.%{i}", "status": st, "front": None} for i, (p, st) in enumerate(lines)]}}

class Auto(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup)
        for k, v in {"STATE": d.name, "AUTO_FILE": d.name + "/auto.json", "JOBS": d.name + "/jobs",
                     "latest": lambda: "2.1.337", "build_of": lambda pid: ("2.1.335", False)}.items():
            self.addCleanup(setattr, R, k, getattr(R, k)); setattr(R, k, v)
        self.ok, self.started, self.calls = {}, [], []
    def check(self, pid, target, ws): self.calls.append(pid); return {"ok": self.ok.get(pid, True)}
    def start(self, pid, target, ws, linepid): self.started.append(pid); return f"j{pid}"
    def round(self, b, t): return R.auto_sweep(b, now=t, checker=self.check, starter=self.start)

    def test_restartable_for_two_minutes_restarts_once_without_being_shown(self):
        b = board((11, "idle"))
        for t in range(0, 120, 30): self.assertIsNone(self.round(b, t))
        self.assertEqual(R.auto_left(11, now=90), 30)
        self.assertEqual(self.round(b, 120), "j11")
        for t in range(150, 400, 30): self.round(b, t)
        self.assertEqual(self.started, [11])

    def test_one_no_starts_the_count_again_after_the_backoff(self):
        b = board((11, "idle"))
        for t in (0, 30, 60): self.round(b, t)
        self.ok[11] = False; self.round(b, 90)            # typing: the input box is not empty
        self.ok[11] = True
        n = len(self.calls)
        for t in range(120, 390, 30): self.assertIsNone(self.round(b, t))   # not checked again for 5 min
        self.assertEqual(len(self.calls), n)
        for t in range(390, 510, 30): self.assertIsNone(self.round(b, t))
        self.assertEqual(self.round(b, 510), "j11")

    def test_busy_breaks_the_count_and_a_gap_is_not_quiet(self):
        self.round(board((11, "idle")), 0); self.round(board((11, "busy")), 30)
        self.assertIsNone(R.auto_left(11, now=31))
        self.round(board((11, "idle")), 60); self.round(board((11, "idle")), 300)   # 240 s without a round
        self.assertEqual(R.auto_left(11, now=300), 120)

    def test_one_restart_per_round_and_none_while_one_runs(self):
        b = board((11, "idle"), (12, "idle"))
        for t in range(0, 150, 30): self.round(b, t)
        self.assertEqual(self.started, [11])
        self.addCleanup(setattr, R, "recent_jobs", R.recent_jobs); R.recent_jobs = lambda: [{"done": False}]
        self.round(b, 150)
        self.assertEqual(self.started, [11])

    def test_a_failed_try_is_not_retried_even_after_the_session_was_busy(self):
        b = board((11, "idle"))
        for t in range(0, 150, 30): self.round(b, t)
        self.round(board((11, "busy")), 150)
        for t in range(180, 600, 30): self.round(b, t)
        self.assertEqual(self.started, [11])

    def test_already_on_the_installed_build_is_not_checked(self):
        R.build_of = lambda pid: ("2.1.337", False)
        for t in range(0, 300, 30): self.round(board((11, "idle")), t)
        self.assertEqual(self.started, []); self.assertIsNone(R.auto_left(11, now=300))

    def test_switched_off(self):
        os.environ["CSB_AUTO_RESTART"] = "0"; self.addCleanup(os.environ.pop, "CSB_AUTO_RESTART")
        for t in range(0, 300, 30): self.round(board((11, "idle")), t)
        self.assertEqual(self.started, [])

if __name__ == "__main__": unittest.main()

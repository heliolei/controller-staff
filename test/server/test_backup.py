"""claude_backup(): a reading taken while the backups catch up after a wake lights nothing, once (#152).

Run: python3 -m unittest discover -s test/server -v
"""
import datetime, importlib, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder, never the real ~/.cache/controller-staff-board
s = importlib.import_module("csb.server")

def ago(h):
    return (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=h)).isoformat(timespec="seconds")

class Backup(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.addCleanup(setattr, s, "HEALTH_DIR", s.HEALTH_DIR); s.HEALTH_DIR = self.dir.name

    def read(self, **j):
        with open(os.path.join(self.dir.name, "claude-backup.json"), "w", encoding="utf-8") as f: json.dump(j, f)
        return s.claude_backup()

    def test_catching_up_after_wake_lights_nothing(self):       # the reading of 2026-11-12 13:30:36, as the sweep writes it now
        b = self.read(restic_age_h=0.0, mirror_run_ok=False, mirror_age_h=None, pending=True, warn=False, ts=ago(0))
        self.assertEqual((b["warn"], b["pending"]), (False, True))

    def test_same_reading_without_pending_warns(self):          # what the sweep wrote before, and writes for a real failure
        b = self.read(restic_age_h=0.0, mirror_run_ok=False, mirror_age_h=None, warn=True, ts=ago(0))
        self.assertEqual((b["warn"], b["pending"]), (True, False))

    def test_pending_reading_that_went_old_warns(self):         # the sweep stopped after a pending reading
        b = self.read(restic_age_h=0.0, mirror_run_ok=False, mirror_age_h=None, pending=True, warn=False, ts=ago(3.5))
        self.assertEqual((b["warn"], b["pending"], b["stale"]), (True, False, True))

    def test_pending_must_be_true_itself(self):
        b = self.read(restic_age_h=0.0, mirror_run_ok=False, mirror_age_h=None, pending="yes", warn=False, ts=ago(0))
        self.assertTrue(b["warn"])

    def test_fresh_reading_is_quiet(self):
        b = self.read(restic_age_h=0.1, mirror_run_ok=True, mirror_age_h=0.1, pending=False, warn=False, ts=ago(0))
        self.assertEqual((b["warn"], b["pending"]), (False, False))

    def test_old_mirror_commit_alone_is_quiet(self):          # #240: the reading of 2026-12-13 11:17, ~/.claude unchanged for 3 h
        b = self.read(restic_age_h=0.2, mirror_run_ok=True, mirror_age_h=0.22, mirror_commit_age_h=3.22, pending=False, warn=False, ts=ago(0))
        self.assertEqual((b["warn"], b["mirror_commit_age_h"]), (False, 3.22))

    def test_old_mirror_run_still_warns(self):
        b = self.read(restic_age_h=0.2, mirror_run_ok=True, mirror_age_h=2.5, mirror_commit_age_h=0.1, pending=False, warn=False, ts=ago(0))
        self.assertTrue(b["warn"])

if __name__ == "__main__":
    unittest.main()

"""B264 step 3: "Don't auto-sleep" makes / removes the marker the skill's line-sleep --auto looks for, and nothing else;
the health reading of the last automatic-sleep round. Run: python3 -m unittest discover -s test/server -v
"""
import importlib, json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [os.path.join(REPO, "csb")]
actions = importlib.import_module("actions")

class KeepAwake(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory(); self.root = self.t.name
        os.makedirs(os.path.join(self.root, "_beacons", "line1"))
    def tearDown(self): self.t.cleanup()
    def test_on_off_for_a_staff_line_and_the_controller(self):
        p = os.path.join(self.root, "_beacons", "line1", "keep-awake")
        r = actions.keep_awake(self.root, "line1", True); self.assertTrue(r["ran"], r); self.assertTrue(os.path.isfile(p))
        self.assertEqual(os.path.getsize(p), 0)
        self.assertTrue(actions.keep_awake(self.root, "line1", True)["ran"])            # twice on: still one empty file
        r = actions.keep_awake(self.root, "line1", False); self.assertTrue(r["ran"]); self.assertFalse(os.path.exists(p))
        self.assertTrue(actions.keep_awake(self.root, "line1", False)["ran"])           # off when already off: fine
        c = os.path.join(self.root, "_beacons", "controller.keep-awake")
        self.assertTrue(actions.keep_awake(self.root, "controller", True)["ran"]); self.assertTrue(os.path.isfile(c))
        self.assertFalse(os.path.isdir(os.path.join(self.root, "_beacons", "controller")))   # no controller/ folder (it would read as a role)
    def test_no_beacon_folder_or_escape_is_refused_and_nothing_is_made(self):
        r = actions.keep_awake(self.root, "nope", True); self.assertFalse(r["ran"]); self.assertFalse(os.path.exists(os.path.join(self.root, "_beacons", "nope")))
        r = actions.keep_awake(self.root, "../../x", True); self.assertFalse(r["ran"])

class Reading(unittest.TestCase):
    def test_auto_sleep_reading_passes_the_shown_fields_only(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "auto-sleep.json"), "w") as f:
                json.dump({"ts": "T", "mode": "list", "auto_sleep_days": 3, "expire_days": 30, "would_sleep": [{"workspace": "w", "role": "r", "name": "n", "idle_days": 4.2, "why": "", "reason": "", "upgraded": True}],
                           "skipped": [{"workspace": "w", "role": "s", "why": "busy", "reason": "a turn is running"}], "deferred": [], "slept": [], "errors": ["x"]}, f)
            code = ("import json,server;print(json.dumps(server.auto_sleep()))")
            out = subprocess.run([sys.executable, "-c", code], cwd=os.path.join(REPO, "csb"), env={**os.environ, "CSB_HEALTH_DIR": d}, capture_output=True, text=True, timeout=30)
            j = json.loads(out.stdout.strip().splitlines()[-1])
            self.assertEqual((j["mode"], j["days"], j["would_sleep"][0]["idle_days"], j["skipped"][0]["why"]), ("list", 3, 4.2, "busy"))
            self.assertNotIn("upgraded", j["would_sleep"][0]); self.assertNotIn("errors", j)

if __name__ == "__main__": unittest.main()

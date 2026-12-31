"""B264 step 3: a line put to sleep automatically (by=auto) whose work order is done and nobody woke for expire_days is
closed (not drawn); one the user put to sleep, or with work not done, or the controller, never expires. The
"Don't auto-sleep" marker shows on live and asleep lines. Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, json, os, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
C = importlib.import_module("csb.collector")
D = 86400

def put(p, txt=""):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f: f.write(txt)

class AutoSleep(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(); self.home0 = os.environ.get("HOME"); os.environ["HOME"] = os.path.join(self.t, "home")
        self.cfg0 = os.environ.get("CS_SLEEP_CONFIG"); os.environ["CS_SLEEP_CONFIG"] = os.path.join(self.t, "sleep.json")
        self.root = os.path.join(self.t, "ws"); self.now = time.time()
        orders = {"auto_done": "delivered", "auto_open": "assigned", "manual_done": "delivered", "ws_done": "delivered", "auto_fresh": "delivered", "auto_noorder": None}
        put(os.path.join(self.root, "_beacons", "roles.tsv"), "# layout: lines\n" + "".join(f"{r}\t_lines/{r}\n" for r in orders))
        for r, st in orders.items():
            os.makedirs(os.path.join(self.root, "_lines", r))
            if st: put(os.path.join(self.root, "_beacons", r, "assignment.md"), f"- state: {st}\n- title: job {r}\n")
        for r, by, age in (("auto_done", "auto", 31), ("auto_open", "auto", 90), ("manual_done", "manual", 400), ("ws_done", "workspace", 400),
                           ("auto_fresh", "auto", 5), ("auto_noorder", "auto", 90), ("controller", "auto", 90)):
            put(os.path.join(self.root, "_beacons", "controller.asleep.json" if r == "controller" else os.path.join(r, "asleep.json")),
                json.dumps({"session_id": "x", "slept_epoch": int(self.now - age * D), "by": by}))
    def tearDown(self):
        for k, v in (("HOME", self.home0), ("CS_SLEEP_CONFIG", self.cfg0)):
            if v is None: os.environ.pop(k, None)
            else: os.environ[k] = v

    def test_only_auto_done_and_old_expires(self):
        closed = []
        z = C.asleep_of(self.root, set(), None, self.now, closed, 30)
        self.assertEqual([c["role"] for c in closed], ["auto_done"]); self.assertTrue(closed[0]["expired"])
        self.assertEqual(sorted(a["role"] for a in z), ["auto_fresh", "auto_noorder", "auto_open", "controller", "manual_done", "ws_done"])
        self.assertEqual({a["role"]: a["by"] for a in z}["auto_fresh"], "auto")
    def test_expire_days_from_the_settings_file(self):
        put(os.environ["CS_SLEEP_CONFIG"], '{"expire_days": 3}')
        ws = {"w": {"root": self.root, "lines": [], "handoff": None}}
        C.add_asleep(ws, self.now)
        self.assertEqual(sorted(c["role"] for c in ws["w"]["closed"]), ["auto_done", "auto_fresh"])
        put(os.environ["CS_SLEEP_CONFIG"], 'not json')
        C.add_asleep(ws, self.now)
        self.assertEqual([c["role"] for c in ws["w"]["closed"]], ["auto_done"])   # bad file: the default 30 days
    def test_the_users_sleep_never_expires(self):
        closed = []
        z = C.asleep_of(self.root, set(), None, self.now, closed, 1)
        self.assertIn("manual_done", [a["role"] for a in z]); self.assertIn("ws_done", [a["role"] for a in z])
        self.assertNotIn("auto_open", [c["role"] for c in closed]); self.assertNotIn("controller", [c["role"] for c in closed])
    def test_keep_awake_marker(self):
        put(os.path.join(self.root, "_beacons", "auto_open", "keep-awake")); put(os.path.join(self.root, "_beacons", "controller.keep-awake"))
        z = {a["role"]: a for a in C.asleep_of(self.root, set(), None, self.now, [], 30)}
        self.assertTrue(z["auto_open"]["keep_awake"]); self.assertTrue(z["controller"]["keep_awake"]); self.assertFalse(z["ws_done"]["keep_awake"])
        self.assertTrue(C.keep_awake(self.root, "controller")); self.assertFalse(C.keep_awake(self.root, "manual_done"))

if __name__ == "__main__": unittest.main()

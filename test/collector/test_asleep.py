"""#209: lines with no session running are listed as asleep (root + roles.tsv), with last activity, session id, work order.
Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, os, re, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
C = importlib.import_module("csb.collector")
D = 86400

def put(p, txt="", mtime=None):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f: f.write(txt)
    if mtime: os.utime(p, (mtime, mtime))

class Asleep(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(); self.home0 = os.environ.get("HOME"); os.environ["HOME"] = os.path.join(self.t, "home")
        self.root = os.path.join(self.t, "ws"); self.now = time.time()
        put(os.path.join(self.root, "_beacons", "roles.tsv"),
            "# layout: lines\nline1\t_lines/line1\nline2\t_lines/line2\ngone\t_lines/gone\n")
        for r in ("line1", "line2"): os.makedirs(os.path.join(self.root, "_lines", r))
        put(os.path.join(self.root, "_beacons", "line1", "assignment.md"), "- **state**: delivered\n- **title**: Add mean\n")
        put(os.path.join(self.root, "_beacons", "line2", "assignment.md"), "- state: assigned\n- title: Half done\n", self.now - 9 * D)
    def tearDown(self):
        if self.home0 is None: os.environ.pop("HOME", None)
        else: os.environ["HOME"] = self.home0

    def tx(self, folder, sid, age):
        put(os.path.join(C.project_dir(folder), sid + ".jsonl"), "{}\n", self.now - age)

    def test_lists_root_and_roles_without_a_live_session(self):
        self.tx(self.root, "c-old", 5 * D); self.tx(self.root, "c-new", 2 * D)
        self.tx(os.path.join(self.root, "_lines", "line1"), "l1", 3.5 * D)
        os.makedirs(os.path.join(C.project_dir(os.path.join(self.root, "_lines", "line1")), "l1-sub"))   # a folder is no transcript
        put(os.path.join(self.root, "_beacons", "line1", "assignment.md"), "- **state**: assigned\n- **title**: Add mean\n")   # #214: not done, so asleep
        z = C.asleep_of(self.root, {"line2"}, {"title": "Handoff 12-07"}, self.now)
        self.assertEqual([a["role"] for a in z], ["controller", "line1"])   # line2 is live; gone has no folder
        c, l1 = z
        self.assertEqual((c["sid"], c["days"], c["title"], c["cwd"]), ("c-new", 2, "Handoff 12-07", "."))
        self.assertEqual((l1["sid"], l1["days"], l1["title"], l1["state"], l1["cwd"]), ("l1", 3, "Add mean", "assigned", "_lines/line1"))

    def test_no_transcript_falls_back_to_the_work_order(self):
        z = {a["role"]: a for a in C.asleep_of(self.root, set(), None, self.now)}
        self.assertEqual((z["line2"]["sid"], z["line2"]["days"], z["line2"]["state"]), (None, 9, "assigned"))
        self.assertEqual((z["controller"]["last"], z["controller"]["days"], z["controller"]["title"]), (None, None, ""))

    def test_221_grey_row_keeps_its_session_name_and_its_parent(self):
        import json
        b = os.path.join(self.root, "_beacons")
        put(os.path.join(b, "line1", "asleep.json"), json.dumps({"role": "line1", "name": "background-survey", "session_id": "", "slept_epoch": int(self.now) - 60, "by": "auto"}))
        put(os.path.join(b, "line2", "assignment.md"), "- **state**: assigned\n- **title**: Half done\n- **name**: half-from-line1\n- **岔自**: line1\n")
        put(os.path.join(b, "controller.asleep.json"), json.dumps({"role": "controller", "name": "ws", "session_id": "", "slept_epoch": int(self.now), "by": "manual"}))
        z = {a["role"]: a for a in C.asleep_of(self.root, set(), None, self.now)}
        self.assertEqual((z["line1"].get("name"), z["line1"].get("parent")), ("background-survey", None))   # from its bookmark
        self.assertEqual((z["line2"].get("name"), z["line2"].get("parent")), ("half-from-line1", "line1"))       # from its work order
        self.assertEqual((z["controller"].get("name"), z["controller"].get("parent")), ("ws", None))
        os.remove(os.path.join(b, "controller.asleep.json"))
        self.assertNotIn("name", {a["role"]: a for a in C.asleep_of(self.root, set(), None, self.now)}["controller"])   # no bookmark, no work order: no name

    def test_project_dir_encoding(self):
        self.assertTrue(C.project_dir("/a/b_c.d").endswith("/.claude/projects/-a-b-c-d"))

    def test_add_asleep_skips_other_and_keeps_live_roles(self):
        ws = {"w": {"root": self.root, "lines": [{"role": "controller"}, {"role": "line1"}], "handoff": None},
              "other": {"root": "", "other": True, "lines": []}}
        C.add_asleep(ws, self.now)
        self.assertEqual([a["role"] for a in ws["w"]["asleep"]], ["line2"])
        self.assertEqual(ws["w"]["closed"], [])
        self.assertNotIn("asleep", ws["other"])

    # ---- #214: asleep = put down to come back to (a bookmark, or work not done), or the controller; else closed, not drawn ----
    def roles(self, **orders):
        rows = "".join(f"{r}\t_lines/{r}\n" for r in orders)
        put(os.path.join(self.root, "_beacons", "roles.tsv"), "# layout: lines\n" + rows)
        for r, st in orders.items():
            os.makedirs(os.path.join(self.root, "_lines", r), exist_ok=True)
            if st is not None: put(os.path.join(self.root, "_beacons", r, "assignment.md"), f"- state: {st}\n- title: job {r}\n")
    def bookmark(self, role):
        put(os.path.join(self.root, "_beacons", "controller.asleep.json" if role == "controller" else os.path.join(role, "asleep.json")),
            '{"session_id": "x", "slept_epoch": %d, "by": "manual"}' % int(self.now - 2 * D))

    def test_four_cases_bookmark_open_order_done_order_controller(self):
        self.roles(slept="delivered 2026-12-01", open="assigned", done="delivered(09-12 12:10)", nobody=None)
        self.bookmark("slept")
        closed = []
        z = C.asleep_of(self.root, set(), None, self.now, closed)
        self.assertEqual([a["role"] for a in z], ["controller", "open", "slept"])   # done order, no bookmark: closed; no work order at all: closed
        self.assertEqual([c["role"] for c in closed], ["done", "nobody"])
        self.assertEqual((closed[0]["title"], closed[0]["state"], closed[0]["cwd"]), ("job done", "delivered(09-12 12:10)", "_lines/done"))
        self.assertEqual(set(closed[0]), {"role", "cwd", "last", "title", "state"})
        self.assertEqual([a["role"] for a in C.asleep_of(self.root, set(), None, self.now)], ["controller", "open", "slept"])   # without a list: left out

    def test_done_spellings_close_a_line_and_a_paused_one_stays_asleep(self):
        self.roles(a="✅ 已完成(2026-09-04;用户直聊)", b="✅ 完成(09-04 23:xx 交付)", c="closed 2026-10-25(线退出)", d="cancelled", e="PAUSED 2026-09-30 by user", f="DELIVERED")
        closed = []
        z = C.asleep_of(self.root, set(), None, self.now, closed)
        self.assertEqual([a["role"] for a in z], ["controller", "e"])
        self.assertEqual(sorted(c["role"] for c in closed), ["a", "b", "c", "d", "f"])

    # ---- B264: a line on standby has no work in hand: closed when it has no session, like a delivered one ----
    # (state, title, free?) - the same table as the skill's reference/bin/line-sleep-test (line-sleep --order-free)
    STANDBY_TABLE = [
        ("STANDBY(2026-11-21 用户令「恢复之」:line2 会话原 sid 接回;#86 弧已交付,等新单)", "(无在途工单)上一单见 archive/", True),
        ("standby", "x", True), ("idle 2026-12-01", "x", True), ("待命(等新单)", "x", True), ("✅ 空闲", "x", True),
        ("(无在途工单)", "x", True), ("", "(无在途工单)上一单见 archive/assignment-2026-10-25-retired", True), (" ", "没有在途工单", True),
        ("delivered 2026-12-09", "x", True), ("cancelled", "x", True),
        ("active", "x", False), ("ACTIVE", "(无在途工单)", False), ("assigned 2026-12-01(会前只待命:回执、开机后待命)", "中英两稿同步线", False),
        ("assigned 2026-12-09 · 本线待命答问", "x", False), ("queued", "x", False), ("dispatched 2026-12-02", "x", False),
        ("进行中(做完待命)", "x", False), ("standbyX", "x", False), ("", "job", False), (" ", "reader-notes", False), ("看不懂的写法", "x", False),
    ]
    def test_standby_table_same_as_line_sleep(self):
        for st, ti, free in self.STANDBY_TABLE:
            self.assertEqual(C.order_free(st, ti), free, (st, ti))
        self.assertFalse(C.order_free("PAUSED 2026-09-30 by user", "x"))   # paused stays asleep on the board (put down to come back)

    def test_a_standby_line_with_no_session_is_closed_and_an_active_one_stays_asleep(self):
        self.roles(sb="STANDBY(2026-11-21 等新单)", act="active", asg="assigned 2026-12-05")
        put(os.path.join(self.root, "_beacons", "notitle", "assignment.md"), "- title: (无在途工单)上一单见 archive/x\n")
        os.makedirs(os.path.join(self.root, "_lines", "notitle"), exist_ok=True)
        with open(os.path.join(self.root, "_beacons", "roles.tsv"), "a", encoding="utf-8") as f: f.write("notitle\t_lines/notitle\n")
        closed = []
        z = C.asleep_of(self.root, set(), None, self.now, closed)
        self.assertEqual([a["role"] for a in z], ["controller", "act", "asg"])
        self.assertEqual(sorted(c["role"] for c in closed), ["notitle", "sb"])

    def test_a_standby_line_put_to_sleep_stays_drawn_and_expires_like_a_done_one(self):
        self.roles(sb="standby")
        put(os.path.join(self.root, "_beacons", "sb", "asleep.json"), '{"session_id": "x", "slept_epoch": %d, "by": "auto"}' % int(self.now - 31 * D))
        closed = []
        self.assertEqual([a["role"] for a in C.asleep_of(self.root, set(), None, self.now, closed, 30)], ["controller"])
        self.assertEqual(closed, [{"role": "sb", "cwd": "_lines/sb", "last": closed[0]["last"], "title": "job sb", "state": "standby", "expired": True}])
        self.assertEqual([a["role"] for a in C.asleep_of(self.root, set(), None, self.now, [], 40)], ["controller", "sb"])   # not yet expired: drawn, with its bookmark

    def test_a_controller_that_never_ran_has_no_last_and_no_session(self):
        # home-always: what the home page reads as "never started" (Start controller on the card): no transcript, no
        # bookmark; once one transcript is there, it is an ordinary asleep controller (Wake)
        c = C.asleep_of(self.root, {"line1", "line2"}, None, self.now)[0]
        self.assertEqual((c["role"], c["last"], c["sid"]), ("controller", None, None))
        self.tx(self.root, "c1", 60)
        c = C.asleep_of(self.root, {"line1", "line2"}, None, self.now)[0]
        self.assertEqual((c["sid"], c["last"] is not None), ("c1", True))

    def test_a_workspace_with_only_its_controller_left_still_shows_it(self):
        self.roles(x="delivered", y="delivered")
        ws = {"w": {"root": self.root, "lines": [], "handoff": None}}
        C.add_asleep(ws, self.now)
        self.assertEqual([a["role"] for a in ws["w"]["asleep"]], ["controller"])
        self.assertEqual([c["role"] for c in ws["w"]["closed"]], ["x", "y"])

if __name__ == "__main__": unittest.main()

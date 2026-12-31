"""#211: Sleep — a live line or a whole workspace put to sleep through the skill's line-sleep, and Wake reading the
bookmark line-sleep leaves. Stand-ins as in test_wake.py (own tmux server, fake HOME, stand-in claude / dispatch /
sessions-here / line-sleep); the real line-sleep is walked in the sandbox smoke (the maintainers' smoke plan, outside this repository).
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, json, os, sys, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE]
import test_wake as W  # noqa: E402  (its stand-ins and its Wake fixture)
a, C = W.a, W.C

A = "aaaaaaaa-0000-4000-8000-000000000001"; B = "bbbbbbbb-0000-4000-8000-000000000002"
SLEEP = """#!/bin/bash
echo "$*" >> "$FAKE_SLEEP"
[ -n "$FAKE_SLEEP_OUT" ] && { cat "$FAKE_SLEEP_OUT"; exit 0; }
echo "line-sleep: human words go to stderr" >&2
echo '{"ok":true,"exit":0,"dry_run":true,"results":[{"role":"line1","name":"harmean","pid":42,"result":"would-sleep","reason":"","code":0,"warnings":[]}]}'
"""

class Sleep(W.Wake):
    def setUp(self):
        super().setUp(); t = self.tmp.name
        self.env["FAKE_SLEEP"] = os.path.join(t, "sleep")
    def bookmark(self, role, sid, by="manual"):
        p = os.path.join(self.root, "_beacons", "controller.asleep.json" if role == "controller" else os.path.join(role, "asleep.json"))
        with open(p, "w") as f: json.dump({"role": role, "session_id": sid, "slept_epoch": int(time.time()) - 3 * 86400, "by": by}, f)
        return p
    def sleep_tool(self, body=SLEEP):
        p = os.path.join(self.root, "_beacons", "bin", "line-sleep")
        with open(p, "w") as f: f.write(body)
        os.chmod(p, 0o755)

    # ---- Wake reads the bookmark ----
    def test_bookmark_session_is_resumed_not_the_newest_and_then_dropped(self):
        self.order("assigned 2026-12-09"); self.transcript(A); time.sleep(0.05); self.transcript(B)    # B is newer: #210 would resume it
        bm = self.bookmark("line1", A)
        r = self.go()
        self.assertEqual((r["mode"], r["stage"], r["sid"]), ("resume", "started", A), r)
        self.assertIn("slept in", r["note"])
        args = self.read("FAKE_ARGS").split(); self.assertEqual(args[args.index("--resume") + 1], A)
        self.assertFalse(os.path.exists(bm), "the bookmark stays after the wake")

    def test_bookmark_whose_conversation_is_gone_falls_back_to_the_newest(self):
        self.order("assigned"); self.transcript(B); self.bookmark("line1", A)
        r = self.go(); self.assertEqual((r["mode"], r["sid"]), ("resume", B), r)

    def test_delivered_line_with_a_bookmark_still_gets_a_clean_session(self):
        self.order("delivered 12-09"); self.transcript(A); bm = self.bookmark("line1", A)
        r = self.go(); self.assertEqual((r["mode"], r["how"]), ("fresh", "launch"), r)      # rule 5: a done order starts clean (wake-refused: not through dispatch)
        self.assertFalse(os.path.exists(bm))

    def test_clean_wake_marks_itself_a_wake_when_dispatch_knows_wake(self):
        p = os.path.join(self.root, "_beacons", "bin", "dispatch")
        with open(p) as f: body = f.read()
        with open(p, "w") as f: f.write(body.replace("# a stand-in dispatch", "# --wake) understood; a stand-in dispatch"))
        self.order("assigned 12-08"); r = self.go()      # an order in hand, no conversation on disk: the dispatch path
        self.assertEqual(r["stage"], "started", r)
        self.assertEqual(self.read("FAKE_DISPATCH").split(), ["line1", "--tmux", "--wake"])

    def test_controller_mid_talk_resumes_the_bookmarked_conversation(self):
        d = C.project_dir(self.root); os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, A + ".jsonl"), "w") as f: f.write("{}\n")
        os.utime(os.path.join(d, A + ".jsonl"), (time.time() - 7200, time.time() - 7200))
        self.controller_talk(100, 3600); bm = self.bookmark("controller", A, "workspace")
        r = self.go("controller", self.root)
        self.assertEqual((r["mode"], r["sid"]), ("resume", A), r); self.assertIn("slept in", r["note"])
        self.assertFalse(os.path.exists(bm))

    # ---- the sleep action ----
    def test_preview_runs_line_sleep_dry_run_and_hands_back_its_json(self):
        self.sleep_tool()
        r = a.sleep("ws", self.root, "line1", "preview", self.env)
        self.assertEqual((r["ran"], r["verb"], r["dry_run"], r["results"][0]["result"]), (True, "sleep", True, "would-sleep"), r)
        self.assertEqual(self.read("FAKE_SLEEP").split(), ["line1", "--dry-run", "--json"])

    def test_confirmed_adds_yes_and_a_workspace_takes_all_never_yes(self):
        self.sleep_tool()
        a.sleep("ws", self.root, "line1", "confirmed", self.env)
        self.assertEqual(self.read("FAKE_SLEEP").split(), ["line1", "--yes", "--json"])
        os.remove(self.env["FAKE_SLEEP"])
        a.sleep("ws", self.root, None, "sleep", self.env)
        self.assertEqual(self.read("FAKE_SLEEP").split(), ["--all", "--json"])
        with self.assertRaises(a.Refused): a.sleep("ws", self.root, None, "confirmed", self.env)
        with self.assertRaises(a.Refused): a.sleep("ws", self.root, "line1", "--force", self.env)

    def test_a_workspace_without_line_sleep_is_told_to_upgrade(self):
        r = a.sleep("ws", self.root, "line1", "preview", self.env)
        self.assertFalse(r["ran"]); self.assertTrue(r.get("upgrade")); self.assertIn("v4.90", r["reason"])

    def test_no_json_from_line_sleep_is_said(self):
        self.sleep_tool("#!/bin/bash\necho oops\nexit 5\n")
        r = a.sleep("ws", self.root, "line1", "sleep", self.env)
        self.assertFalse(r["ran"]); self.assertIn("no JSON (exit 5)", r["reason"])

    # ---- the collector shows what the bookmark says ----
    def test_asleep_row_carries_the_bookmark_and_the_workspace_says_it_can_sleep(self):
        with open(os.path.join(self.root, "_beacons", "roles.tsv"), "w") as f: f.write("line1\t" + self.folder + "\n")
        self.order("assigned"); self.transcript(A); time.sleep(0.05); self.transcript(B); self.bookmark("line1", A, "workspace")
        z = {x["role"]: x for x in C.asleep_of(self.root, set())}["line1"]
        self.assertEqual((z["sid"], z["by"], z["days"]), (A, "workspace", 3), z)
        ws = {"ws": {"root": self.root, "lines": []}}; C.add_asleep(ws); self.assertFalse(ws["ws"]["can_sleep"])
        self.sleep_tool(); C.add_asleep(ws); self.assertTrue(ws["ws"]["can_sleep"])

class LightWorkspace(Sleep):
    """#220: a light workspace (its _beacons/bin holds only beacon-size / check-pointers) runs the skill's current
    release with --root; one pinned to a release keeps that release; a session the skill's roster does not know is
    greyed as "not a registered line". The fake skill lives under the fake HOME (CS_SKILL_ROOT unset)."""
    def setUp(self):
        super().setUp()
        self.cur = os.path.join(os.environ["HOME"], ".claude", "skills", "controller-staff", "releases", "current", "bin")
        os.makedirs(self.cur)
        self.k0 = os.environ.pop("CS_SKILL_ROOT", None); self.addCleanup(lambda: self.k0 and os.environ.__setitem__("CS_SKILL_ROOT", self.k0))
        b = os.path.join(self.root, "_beacons", "bin")
        for n in os.listdir(b): os.remove(os.path.join(b, n))        # light: none of the Sleep / Wake tools of its own
        for n in ("beacon-size", "check-pointers"): os.symlink("/nonexistent/reference/bin/" + n, os.path.join(b, n))
    def put(self, d, n, body):
        p = os.path.join(d, n)
        with open(p, "w") as f: f.write(body)
        os.chmod(p, 0o755)

    def test_sleep_runs_the_current_release_with_root(self):
        self.put(self.cur, "line-sleep", SLEEP)
        r = a.sleep("ws", self.root, "line1", "preview", self.env)
        self.assertTrue(r["ran"], r)
        self.assertEqual(self.read("FAKE_SLEEP").split(), ["--root", self.root, "line1", "--dry-run", "--json"])
        a.sleep("ws", self.root, None, "sleep", self.env)
        self.assertIn("--root " + self.root + " --all --json", self.read("FAKE_SLEEP"))

    def test_collector_can_sleep_through_the_release_but_not_when_pinned(self):
        ws = {"ws": {"root": self.root, "lines": []}}
        C.add_asleep(ws); self.assertFalse(ws["ws"]["can_sleep"]); self.assertIsNone(ws["ws"]["sleep_pin"])    # the skill has none either
        self.put(self.cur, "line-sleep", SLEEP); C.add_asleep(ws); self.assertTrue(ws["ws"]["can_sleep"])
        os.remove(os.path.join(self.root, "_beacons", "bin", "beacon-size"))
        os.symlink("/x/releases/v4.58/bin/beacon-size", os.path.join(self.root, "_beacons", "bin", "beacon-size"))
        C.add_asleep(ws); self.assertFalse(ws["ws"]["can_sleep"]); self.assertEqual(ws["ws"]["sleep_pin"], "v4.58")   # v4.58 has no line-sleep
        r = a.sleep("ws", self.root, "line1", "preview", self.env)
        self.assertFalse(r["ran"]); self.assertIn("pinned to v4.58", r["reason"]); self.assertIn("upgrade", r["reason"])
        pin = os.path.join(os.environ["HOME"], ".claude", "skills", "controller-staff", "releases", "v4.58", "bin"); os.makedirs(pin)
        self.put(pin, "line-sleep", SLEEP.replace("echo \"$*\"", "echo pinned \"$*\""))          # the pinned release has one: that one runs
        C.add_asleep(ws); self.assertTrue(ws["ws"]["can_sleep"])
        a.sleep("ws", self.root, "line1", "preview", self.env)
        self.assertEqual(self.read("FAKE_SLEEP").split()[:3], ["pinned", "--root", self.root])

    def test_wake_dispatches_through_the_current_release_with_root(self):
        for n, body in (("dispatch", W.DISPATCH), ("sessions-here", W.ROSTER), ("line-hold", W.HOLD)): self.put(self.cur, n, body)
        self.order("assigned 12-08"); r = self.go()      # in hand, nothing on disk: dispatch (a done order is launched, wake-refused)
        self.assertEqual((r["how"], r["stage"]), ("dispatch", "started"), r)
        self.assertEqual(self.read("FAKE_DISPATCH").split(), ["--root", self.root, "line1", "--tmux"])

    def test_wake_resume_reads_launch_from_the_release(self):
        for n, body in (("dispatch", W.DISPATCH), ("sessions-here", W.ROSTER), ("line-hold", W.HOLD)): self.put(self.cur, n, body)
        self.order("assigned 2026-12-09"); self.transcript(A)
        r = self.go(); self.assertEqual((r["mode"], r["how"], r["stage"]), ("resume", "launch", "started"), r)
        args = self.read("FAKE_ARGS").split(); self.assertEqual(args[args.index("--model") + 1], "claude-test-9")   # the release's dispatch default

    def test_a_slept_line_of_a_workspace_without_roles_tsv_is_drawn_asleep(self):
        os.makedirs(os.path.join(self.root, "work")); os.makedirs(os.path.join(self.root, "_beacons", "work"))
        bm = os.path.join(self.root, "_beacons", "work", "asleep.json")
        with open(bm, "w") as f: json.dump({"role": "work", "session_id": A, "slept_epoch": int(time.time()), "by": "manual"}, f)
        rows = {x["role"]: x for x in C.asleep_of(self.root, set())}
        self.assertIn("work", rows); self.assertEqual(rows["work"]["by"], "manual")
        self.assertNotIn("archive", rows); self.assertNotIn("line1", rows)    # _lines/line1 is no line without roles.tsv

    def test_skill_knows_only_what_sessions_here_knows(self):
        r = self.root; os.makedirs(os.path.join(r, "04_mail")); os.makedirs(os.path.join(r, "work")); os.makedirs(os.path.join(r, "_beacons", "work"))
        self.assertTrue(C.skill_knows(r, "."))
        self.assertFalse(C.skill_knows(r, "04_mail"))                  # no roles.tsv, no beacon folder: not a line
        self.assertTrue(C.skill_knows(r, "work")); self.assertTrue(C.skill_knows(r, "work/sub"))
        self.assertFalse(C.skill_knows(r, "_lines/line1"))             # relative mode takes the first folder only (_lines has no beacon folder)
        with open(os.path.join(r, "_beacons", "roles.tsv"), "w") as f: f.write("line1\t" + self.folder + "\n")
        self.assertTrue(C.skill_knows(r, "_lines/line1")); self.assertFalse(C.skill_knows(r, "work"))   # a table: only its rows

for _n in [n for n in vars(W.Wake) if n.startswith("test_")]: setattr(Sleep, _n, None)   # test_wake's own tests run there, not twice
for _n in [n for n in vars(Sleep) if n.startswith("test_")]: setattr(LightWorkspace, _n, None)   # Sleep's own run there

if __name__ == "__main__": unittest.main()

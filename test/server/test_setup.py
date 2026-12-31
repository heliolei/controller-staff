"""Setup actions (#159): create-workspace and start-controller. A folder reaches the server only as a ticket of
/api/pick (the host's token); the refusals written in the board; a preview writes nothing; one apply per preview.
The skill's promote and start-controller are stand-ins here; the real ones are walked in the sandbox smoke.
Run: python3 -m unittest discover -s test/server -v
"""
import hashlib, http.client, importlib, json, os, sys, tempfile, threading, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder, never the real ~/.cache/controller-staff-board
s = importlib.import_module("csb.server")
a = s.actions

PROMOTE = r'''#!/bin/bash
# stand-in for the skill's promote --json: logs its argv, writes only with --apply
echo "$*" >> "$CS_SKILL_ROOT/argv.log"
dir="${@: -1}"; apply=0; for x in "$@"; do [ "$x" = --apply ] && apply=1; done
if [ -n "$FAKE_RC" ]; then echo "{\"ok\":false,\"rc\":$FAKE_RC,\"reason\":\"made to fail\",\"rolled_back\":\"clean\",\"left\":[]}"; exit "$FAKE_RC"; fi
[ $apply = 1 ] && mkdir -p "$dir/_beacons" && echo x > "$dir/_beacons/controller.md"
echo "{\"ok\":true,\"rc\":0,\"stage\":\"$([ $apply = 1 ] && echo applied || echo planned)\",\"reason\":\"fine\",\"root\":\"$dir\",\"name\":\"$(basename "$dir")\",\"dirs\":[\"_beacons\"],\"files\":[{\"path\":\"_beacons/controller.md\",\"fill\":null}],\"links\":[],\"kept\":[],\"settings\":\"create\",\"created\":$([ $apply = 1 ] && echo true || echo false),\"rolled_back\":null,\"left\":[]}"
'''
START = r'''#!/bin/bash
# stand-in for the skill's start-controller --json: logs its argv and answers what the file $FAKE_SCREEN names:
# started | trust (started once --user-trusts is passed) | waiting | garbage | any other word = a refusal with that code
echo "$*" >> "$CS_SKILL_ROOT/start.log"
what=$(cat "$FAKE_SCREEN"); for x in "$@"; do [ "$x" = --user-trusts ] && [ "$what" = trust ] && what=started; done
case "$what" in
  started) echo '{"ok":true,"rc":0,"stage":"started","code":"started","tmux":"thesis","name":"thesis","sent":"/boot","lines":[]}'; exit 0;;
  trust) echo '{"ok":false,"rc":10,"stage":"trust","code":"trust","tmux":"thesis","name":"thesis","lines":["Is this a project you created or one you trust?"," ❯ No, exit","   Yes, I trust this folder"]}'; exit 10;;
  waiting) echo '{"ok":false,"rc":11,"stage":"waiting","code":"waiting","lines":["loading"]}'; exit 11;;
  garbage) echo "not json"; exit 0;;
  *) echo "{\"ok\":false,\"rc\":3,\"stage\":\"refused\",\"code\":\"$what\",\"reason\":\"the script's own words\",\"tmux\":\"thesis\"}"; exit 3;;
esac
'''
def put(p, text):
    with open(p, "w", encoding="utf-8") as f: f.write(text)
def get(p):
    with open(p, encoding="utf-8") as f: return f.read()
def tree(root):
    out = []
    for d, _, fs in sorted(os.walk(root)):
        out.append(d)
        for f in sorted(fs):
            p = os.path.join(d, f); out.append((p, hashlib.sha256(get(p).encode()).hexdigest(), os.stat(p).st_mtime_ns))
    return out

class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.path.expanduser("~/.cache")); self.addCleanup(self.tmp.cleanup); t = self.tmp.name
        self.skill = os.path.join(t, "skill"); self.ws = os.path.join(t, "thesis"); self.bin = os.path.join(t, "bin")
        self.rel = os.path.join(self.skill, "releases", "current", "bin")        # the tools live in the current release, as on a user's machine
        os.makedirs(os.path.join(self.skill, "releases", "v9.9", "bin")); os.symlink("v9.9", os.path.join(self.skill, "releases", "current"))
        os.makedirs(self.ws); os.makedirs(self.bin)
        for p, body in ((os.path.join(self.rel, "promote"), PROMOTE), (os.path.join(self.rel, "start-controller"), START)):
            with open(p, "w", encoding="utf-8") as f: f.write(body)
            os.chmod(p, 0o755)
        with open(os.path.join(self.ws, "notes.txt"), "w") as f: f.write("mine")
        self.screen = os.path.join(t, "screen"); put(self.screen, "started\n")
        old = {k: os.environ.get(k) for k in ("CS_SKILL_ROOT", "FAKE_SCREEN", "FAKE_RC")}
        os.environ.update(CS_SKILL_ROOT=self.skill, FAKE_SCREEN=self.screen); os.environ.pop("FAKE_RC", None)
        self.addCleanup(lambda: [os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v) for k, v in old.items()])
        a._picks.clear(); self.addCleanup(a._picks.clear)
        self.refreshed = []; real = a.refresh_soon; a.refresh_soon = lambda name, **kw: self.refreshed.append(name)     # #162: no real collector in a test
        self.addCleanup(lambda: setattr(a, "refresh_soon", real))
    def env(self): return {**a.child_env("/nowhere/tmux.sock"), "PATH": self.bin + ":/usr/bin:/bin"}
    def argv(self): return get(os.path.join(self.skill, "argv.log")).splitlines()
    def calls(self): return get(os.path.join(self.skill, "start.log")).splitlines()

class Folder(Base):
    def test_what_the_board_refuses_before_any_script(self):
        home = os.path.expanduser("~"); made = os.path.join(self.tmp.name, "made"); os.makedirs(os.path.join(made, "_beacons"))
        for path, word in ((home, "home folder itself"), ("/", "root of the file system"), (os.path.dirname(home), "contains your home"),
                           (os.path.join(home, ".claude"), "~/.claude"), (os.path.join(home, ".claude", "skills"), "~/.claude"), (made, "a workspace already"),
                           ("/usr", "another user"), ("thesis", "not an absolute path"), (os.path.join(self.ws, "notes.txt"), "not a folder"),
                           (os.path.join(self.ws, "nowhere"), "not a folder"), (None, "not an absolute path"), (["/tmp"], "not an absolute path")):
            r = a.pick(path)
            self.assertIn(word, r.get("refused", ""), path); self.assertNotIn("pick", r)
        self.assertEqual(a._picks, {})
    def test_a_link_to_a_refused_folder_is_refused_too(self):
        link = os.path.join(self.tmp.name, "link"); os.symlink(os.path.expanduser("~"), link)
        self.assertIn("home folder itself", a.pick(link)["refused"])
    def test_a_good_folder_gets_a_ticket(self):
        r = a.pick(self.ws)
        self.assertEqual(r["path"], os.path.realpath(self.ws)); self.assertRegex(r["pick"], r"^[A-Za-z0-9_-]{16,}$")

class Parse(Base):
    def test_a_request_is_verb_ticket_and_one_flag(self):
        k = a.pick(self.ws)["pick"]
        self.assertEqual(a.parse_setup({"verb": "create-workspace", "pick": k}), ("create-workspace", k, False))
        self.assertEqual(a.parse_setup({"verb": "create-workspace", "pick": k, "apply": True}), ("create-workspace", k, True))
        self.assertEqual(a.parse_setup({"verb": "start-controller", "pick": k, "trust": True}), ("start-controller", k, True))
    def test_what_is_refused(self):
        k = a.pick(self.ws)["pick"]; ok = {"verb": "create-workspace", "pick": k}
        for bad in ({**ok, "path": self.ws}, {**ok, "root": "/"}, {**ok, "name": "x"}, {**ok, "trust": True}, {**ok, "apply": False}, {**ok, "apply": "yes"},
                    {**ok, "apply": 1}, {**ok, "pick": self.ws}, {**ok, "pick": ""}, {**ok, "pick": None}, {"verb": "create-workspace"},
                    {"verb": "start-controller", "pick": k, "apply": True}, {"verb": "start-controller", "pick": k, "cmd": "rm"}, {"verb": "promote", "pick": k}):
            with self.assertRaises(a.Refused, msg=repr(bad)) as c: a.parse_setup(bad)
            self.assertEqual(c.exception.code, 400, bad)
        with self.assertRaises(a.Refused) as c: a.parse_setup({**ok, "pick": "A" * 22})
        self.assertEqual(c.exception.code, 404)
    def test_a_ticket_expires(self):
        k = a.pick(self.ws)["pick"]; a._picks[k]["ts"] -= a.PICK_TTL + 1
        with self.assertRaises(a.Refused) as c: a.parse_setup({"verb": "create-workspace", "pick": k})
        self.assertEqual(c.exception.code, 404)

class Create(Base):
    def test_a_preview_writes_nothing(self):
        k = a.pick(self.ws)["pick"]; before = tree(self.ws)
        r = a.create(k, False, self.env())
        self.assertEqual((r["ran"], r["ok"], r["stage"], r["name"], r["files"]), (True, True, "planned", "thesis", ["_beacons/controller.md"]))
        self.assertEqual(tree(self.ws), before); self.assertEqual(self.argv(), ["--json " + os.path.realpath(self.ws)])
    def test_apply_only_after_a_preview_and_only_once(self):
        k = a.pick(self.ws)["pick"]
        with self.assertRaises(a.Refused) as c: a.create(k, True, self.env())
        self.assertEqual(c.exception.code, 409); self.assertFalse(os.path.exists(os.path.join(self.ws, "_beacons")))
        a.create(k, False, self.env()); r = a.create(k, True, self.env())
        self.assertEqual((r["ok"], r["stage"], r["created"]), (True, "applied", True)); self.assertEqual(get(os.path.join(self.ws, "notes.txt")), "mine")
        for again in (True, False):                                  # the second click of the same button
            with self.assertRaises(a.Refused) as c: a.create(k, again, self.env())
            self.assertEqual(c.exception.code, 409)
        self.assertEqual(sum("--apply" in l for l in self.argv()), 1)
    def test_a_workspace_is_created_without_claude_code(self):
        # home-always: creating needs the skill's promote and nothing of Claude Code; the controller is started apart
        env = {**self.env(), "PATH": self.bin + ":/usr/bin:/bin"}
        self.assertIsNone(__import__("shutil").which("claude", path=env["PATH"]))
        self.assertEqual({c["id"]: c for c in a.checks(env)}["claude"]["detail"], "not found")
        k = a.pick(self.ws)["pick"]; a.create(k, False, env); r = a.create(k, True, env)
        self.assertEqual((r["ok"], r["stage"], r["name"]), (True, "applied", "thesis"))
        self.assertTrue(os.path.isfile(os.path.join(self.ws, "_beacons", "controller.md")))
        self.assertFalse(os.path.exists(os.path.join(self.skill, "start.log")))      # nothing started with it
        self.assertEqual(self.refreshed, [])
    def test_a_failed_apply_needs_a_new_preview(self):
        k = a.pick(self.ws)["pick"]; a.create(k, False, self.env()); os.environ["FAKE_RC"] = "6"
        r = a.create(k, True, self.env())
        self.assertEqual((r["ran"], r["ok"], r["rc"], r["rolled_back"]), (True, False, 6, "clean")); self.assertEqual(a._picks[k]["state"], "picked")
        with self.assertRaises(a.Refused): a.start(k, False, self.env(), wait=2)
    def test_a_folder_that_became_a_workspace_meanwhile_is_refused(self):
        k = a.pick(self.ws)["pick"]; os.makedirs(os.path.join(self.ws, "_beacons"))
        r = a.create(k, False, self.env()); self.assertFalse(r["ran"]); self.assertIn("workspace already", r["reason"])
        self.assertFalse(os.path.exists(os.path.join(self.skill, "argv.log")))
    def test_no_skill_is_a_sentence(self):
        k = a.pick(self.ws)["pick"]; os.environ["CS_SKILL_ROOT"] = os.path.join(self.tmp.name, "none")
        r = a.create(k, False, self.env()); self.assertFalse(r["ran"]); self.assertIn("not installed", r["reason"])

class Start(Base):
    def made(self):
        k = a.pick(self.ws)["pick"]; a.create(k, False, self.env()); a.create(k, True, self.env()); return k
    def test_not_before_the_workspace_exists(self):
        k = a.pick(self.ws)["pick"]
        with self.assertRaises(a.Refused) as c: a.start(k, False, self.env(), wait=2)
        self.assertEqual(c.exception.code, 409); self.assertFalse(os.path.exists(os.path.join(self.skill, "start.log")))
    def test_the_skills_script_gets_the_folder_and_nothing_else(self):
        k = self.made(); r = a.start(k, False, self.env(), wait=5)
        self.assertEqual((r["ran"], r["stage"], r["session"], r["tmux"], r["sent"]), (True, "started", "thesis", "thesis", "/boot"))
        self.assertEqual(self.calls(), ["--json --wait 5 " + os.path.realpath(self.ws)])
        with self.assertRaises(a.Refused): a.start(k, False, self.env(), wait=2)      # started once
        self.assertEqual(len(self.calls()), 1)
        self.assertEqual(self.refreshed, ["thesis"])     # #162: one collection round asked for, right after the start
    def test_the_trust_question_is_passed_on_only_as_the_users_answer(self):
        k = self.made(); put(self.screen, "trust\n")
        r = a.start(k, False, self.env(), wait=5)
        self.assertEqual(r["stage"], "trust"); self.assertIn("❯ No, exit", "\n".join(r["lines"])); self.assertNotIn("--user-trusts", self.calls()[-1])
        r = a.start(k, True, self.env(), wait=8)                                       # the user said yes
        self.assertEqual(r["stage"], "started"); self.assertEqual(self.calls()[-1], "--json --wait 8 --user-trusts " + os.path.realpath(self.ws))
    def test_no_prompt_yet_is_waiting_and_asking_again_goes_on(self):
        k = self.made(); put(self.screen, "waiting\n")
        r = a.start(k, False, self.env(), wait=2); self.assertEqual((r["stage"], r["lines"]), ("waiting", ["loading"]))
        put(self.screen, "started\n")
        self.assertEqual(a.start(k, False, self.env(), wait=5)["stage"], "started")
    def test_refusals_in_the_boards_words_or_the_scripts(self):
        k = self.made()
        for code, word in (("name-taken", "'thesis' exists already"), ("no-claude", "Claude Code"), ("no-tmux", "tmux is not installed"), ("trust-stuck", "tmux attach -t thesis"),
                           ("something-new", "the script's own words")):
            put(self.screen, code + "\n"); r = a.start(k, False, self.env(), wait=2)
            self.assertFalse(r["ran"]); self.assertIn(word, r["reason"])
        put(self.screen, "garbage\n"); r = a.start(k, False, self.env(), wait=2); self.assertFalse(r["ran"]); self.assertIn("no JSON", r["reason"])
        put(self.screen, "started\n"); self.assertEqual(a.start(k, False, self.env(), wait=2)["stage"], "started")      # a refusal does not use the ticket up
    def test_a_skill_without_the_script_is_a_sentence(self):
        k = self.made(); os.remove(os.path.join(self.rel, "start-controller"))
        r = a.start(k, False, self.env(), wait=2); self.assertFalse(r["ran"]); self.assertIn("no start-controller script", r["reason"])
    def test_the_development_head_is_never_used(self):
        self.assertEqual((a.promote_tool(), a.start_tool()), (os.path.join(self.rel, "promote"), os.path.join(self.rel, "start-controller")))
        dev = os.path.join(self.skill, "reference", "bin"); os.makedirs(dev)
        for f in ("promote", "start-controller"): os.rename(os.path.join(self.rel, f), os.path.join(dev, f))       # only the development head carries them
        self.assertEqual((a.promote_tool(), a.start_tool()), (None, None))

class RefreshSoon(unittest.TestCase):
    """#162: right after a start the collector runs until the workspace is on the board, then stops; never two at once"""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.path.expanduser("~/.cache")); self.addCleanup(self.tmp.cleanup); t = self.tmp.name
        self.board = os.path.join(t, "board.json"); self.log = os.path.join(t, "runs")
        old = a.BOARD_JSON; a.BOARD_JSON = self.board; self.addCleanup(lambda: setattr(a, "BOARD_JSON", old))
        self.real = sys.modules["actions"].refresh_soon if "actions" in sys.modules else a.refresh_soon
    def fake(self, appear_on):
        """a stand-in collector: counts its runs and puts 'thesis' on the board from run `appear_on` on"""
        sc = os.path.join(self.tmp.name, "collect.sh")
        put(sc, f'#!/bin/bash\necho x >> {self.log}\nn=$(wc -l < {self.log})\n'
                f'if [ $n -ge {appear_on} ]; then echo \'{{"workspaces":{{"thesis":{{}}}}}}\' > {self.board}; else echo \'{{"workspaces":{{}}}}\' > {self.board}; fi\n')
        os.chmod(sc, 0o755); return [sc]
    def runs(self): return len(get(self.log).splitlines()) if os.path.exists(self.log) else 0
    def test_stops_once_the_workspace_is_there(self):
        th = self.real("thesis", at=(0, 0.2, 0.4), argv=self.fake(2)); th.join(5)
        self.assertEqual(self.runs(), 2)
    def test_gives_up_after_the_last_try(self):
        th = self.real("thesis", at=(0, 0.1, 0.2), argv=self.fake(99)); th.join(5)
        self.assertEqual(self.runs(), 3)
    def test_one_at_a_time(self):
        th = self.real("thesis", at=(0, 0.3), argv=self.fake(99))
        self.assertIsNone(self.real("thesis", at=(0,), argv=self.fake(99))); th.join(5)
        self.assertEqual(self.runs(), 2)

class Checks(Base):
    def test_three_lines_read_from_the_machine(self):
        os.remove(os.path.join(self.skill, "releases", "current"))                                           # a skill with no current release
        c = {x["id"]: x for x in a.checks({"PATH": "/nonexistent"})}
        self.assertEqual([c["claude"]["ok"], c["tmux"]["ok"], c["skill"]["ok"]], [False, False, False])
        self.assertTrue(all(x["fix"] for x in c.values()))
        os.symlink("v9.9", os.path.join(self.skill, "releases", "current"))
        self.assertTrue({x["id"]: x for x in a.checks({"PATH": "/nonexistent"})}["skill"]["ok"])
    def test_registered_counts_rows_whose_folder_exists(self):
        self.assertEqual(a.registered(), 0); os.makedirs(os.path.join(self.skill, "releases"), exist_ok=True)
        with open(os.path.join(self.skill, "releases", "instances.tsv"), "w") as f: f.write(f"thesis\t{self.ws}\ngone\t{self.ws}/gone\n")
        self.assertEqual(a.registered(), 1)

class Http(Base):
    def setUp(self):
        super().setUp()
        self.srv = s.ThreadingHTTPServer(("127.0.0.1", 0), s.H); self.port = self.srv.server_address[1]; self.origin = f"http://127.0.0.1:{self.port}"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start(); self.addCleanup(self.srv.server_close); self.addCleanup(self.srv.shutdown)
        old = {n: getattr(s, n, None) for n in ("PORT", "ACT_TOKEN", "HOST_TOKEN")}
        s.PORT, s.ACT_TOKEN, s.HOST_TOKEN = self.port, "act-" + "x" * 40, "host-" + "y" * 40
        self.addCleanup(lambda: [setattr(s, n, v) for n, v in old.items()])
    def post(self, path, body, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        c.request("POST", path, json.dumps(body), {"Content-Type": "application/json", **headers}); r = c.getresponse()
        out = (r.status, json.loads(r.read() or b"{}")); c.close(); return out
    def test_only_the_host_can_name_a_folder(self):
        body = {"path": self.ws}
        self.assertEqual(self.post("/api/pick", body, **{"X-CSB-Host-Token": s.HOST_TOKEN}), (403, {"error": "bad origin"}))
        self.assertEqual(self.post("/api/pick", body, Origin="http://evil.example", **{"X-CSB-Host-Token": s.HOST_TOKEN}), (403, {"error": "bad origin"}))
        self.assertEqual(self.post("/api/pick", body, Origin=self.origin), (403, {"error": "bad token"}))
        self.assertEqual(self.post("/api/pick", body, Origin=self.origin, **{"X-CSB-Host-Token": s.ACT_TOKEN}), (403, {"error": "bad token"}))   # the page's token is not the host's
        self.assertEqual(self.post("/api/pick", {"path": self.ws, "apply": True}, Origin=self.origin, **{"X-CSB-Host-Token": s.HOST_TOKEN})[0], 400)
        self.assertEqual(a._picks, {})
        st, r = self.post("/api/pick", body, Origin=self.origin, **{"X-CSB-Host-Token": s.HOST_TOKEN})
        self.assertEqual((st, r["path"]), (200, os.path.realpath(self.ws)))
    def test_act_wants_origin_token_and_a_ticket(self):
        k = a.pick(self.ws)["pick"]; body = {"verb": "create-workspace", "pick": k}; before = tree(self.ws)
        self.assertEqual(self.post("/api/act", body, **{"X-CSB-Token": s.ACT_TOKEN}), (403, {"error": "bad origin"}))
        self.assertEqual(self.post("/api/act", body, Origin=self.origin), (403, {"error": "bad token"}))
        self.assertEqual(self.post("/api/act", body, Origin=self.origin, **{"X-CSB-Token": s.HOST_TOKEN}), (403, {"error": "bad token"}))
        h = {"Origin": self.origin, "X-CSB-Token": s.ACT_TOKEN}
        self.assertEqual(self.post("/api/act", {"verb": "create-workspace", "path": self.ws}, **h)[0], 400)             # a path from the page
        self.assertEqual(self.post("/api/act", {"verb": "create-workspace", "pick": k, "apply": True}, **h)[0], 409)    # no preview yet
        self.assertEqual(self.post("/api/act", {"verb": "start-controller", "pick": k}, **h)[0], 409)
        self.assertFalse(os.path.exists(os.path.join(self.skill, "argv.log"))); self.assertEqual(tree(self.ws), before)
        st, r = self.post("/api/act", body, **h); self.assertEqual((st, r["ok"], r["stage"]), (200, True, "planned")); self.assertEqual(tree(self.ws), before)

if __name__ == "__main__": unittest.main()

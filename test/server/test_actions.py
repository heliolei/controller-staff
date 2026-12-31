"""Workflow actions (#157): /api/act runs the workspace's own script as a dry run and nothing else; a POST without
the page's Origin is refused on every route; /api/act also wants the window token.
Run: python3 -m unittest discover -s test/server -v
"""
import http.client, importlib, json, os, stat, sys, tempfile, threading, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder, never the real ~/.cache/controller-staff-board
s = importlib.import_module("csb.server")
a = s.actions

def tool(root, name, body):
    d = os.path.join(root, "_beacons", "bin"); os.makedirs(d, exist_ok=True)
    p = os.path.join(d, name)
    with open(p, "w", encoding="utf-8") as f: f.write("#!/bin/bash\n" + body + "\n")
    os.chmod(p, 0o755); return p

class Parse(unittest.TestCase):
    def test_a_request_is_ws_pid_verb_and_nothing_else(self):
        self.assertEqual(a.parse({"ws": "w", "pid": 42, "verb": "check-clear"}), ("w", "42", "check-clear"))
        self.assertEqual(a.parse({"ws": "w", "pid": "42", "verb": "check-close"}), ("w", "42", "check-close"))
    def test_what_is_refused(self):
        ok = {"ws": "w", "pid": 42, "verb": "check-clear"}
        for bad in ({**ok, "force": True}, {**ok, "args": ["--force"]}, {**ok, "verb": "clear"}, {**ok, "verb": "line-clear --force"},
                    {**ok, "verb": ["check-clear"]}, {**ok, "pid": "42 --force"}, {**ok, "pid": "--force"}, {**ok, "pid": "; rm -rf x"},
                    {**ok, "pid": "fix1"}, {**ok, "pid": True}, {**ok, "pid": -5}, {**ok, "pid": 0}, {**ok, "pid": 4.2}, {**ok, "pid": ""},
                    {**ok, "pid": "12345678901"}, {**ok, "ws": ""}, {**ok, "ws": 3}, {"pid": 42, "verb": "check-clear"}, [1], "x", None):
            with self.assertRaises(a.Refused, msg=repr(bad)) as c: a.parse(bad)
            self.assertEqual(c.exception.code, 400)
    def test_the_table_holds_dry_runs_only(self):
        self.assertEqual(a.VERBS, {"check-clear": "line-clear", "check-close": "line-close"})

class Run(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup); self.root = self.dir.name
        self.env = a.child_env("/nowhere/tmux.sock")
    def test_argv_is_tool_pid_dry_run(self):
        tool(self.root, "line-clear", 'printf "%s|" "$@"; echo; echo "cwd=$PWD sock=$CS_TMUX_SOCKET"')
        r = a.run(self.root, "42", "check-clear", self.env)
        self.assertEqual((r["ran"], r["rc"], r["tool"], r["version"]), (True, 0, "line-clear", None))
        self.assertEqual(r["lines"], ["42|--dry-run|", f"cwd={os.path.realpath(self.root)} sock=/nowhere/tmux.sock"])
    def test_a_refusal_comes_back_as_written(self):
        tool(self.root, "line-close", 'echo "line-close: 拒绝 —— 输入框有未发草稿" >&2; exit 9')
        r = a.run(self.root, "42", "check-close", self.env)
        self.assertEqual((r["ran"], r["rc"], r["lines"]), (True, 9, ["line-close: 拒绝 —— 输入框有未发草稿"]))
    def test_only_the_last_lines_are_kept(self):
        tool(self.root, "line-clear", "seq 30")
        r = a.run(self.root, "42", "check-clear", self.env)
        self.assertEqual((r["lines"][0], r["lines"][-1], len(r["lines"]), r["cut"]), ("19", "30", a.KEEP, 18))
    def test_no_tool_is_a_sentence_not_an_error(self):
        r = a.run(self.root, "42", "check-clear", self.env)
        self.assertEqual(r["ran"], False); self.assertIn("no _beacons/bin/line-clear", r["reason"])
    def test_a_tool_that_hangs_is_stopped(self):
        tool(self.root, "line-clear", "sleep 30")
        r = a.run(self.root, "42", "check-clear", self.env, timeout=0.3)
        self.assertEqual(r["ran"], False); self.assertIn("did not answer", r["reason"])
        self.assertTrue(a._lock.acquire(blocking=False)); a._lock.release()
    def test_the_release_a_pinned_tool_belongs_to(self):
        rel = os.path.join(self.root, "skill", "releases", "v4.58", "bin"); os.makedirs(rel)
        with open(os.path.join(rel, "line-clear"), "w") as f: f.write("#!/bin/bash\necho ok\n")
        os.chmod(os.path.join(rel, "line-clear"), 0o755)
        os.makedirs(os.path.join(self.root, "_beacons", "bin")); os.symlink(os.path.join(rel, "line-clear"), os.path.join(self.root, "_beacons", "bin", "line-clear"))
        self.assertEqual(a.run(self.root, "42", "check-clear", self.env)["version"], "v4.58")
    def test_the_child_gets_no_session_environment(self):
        os.environ["CLAUDE_TEST_X"] = "1"; os.environ["LINE_CLEAR_ASSIGN"] = "/x"; self.addCleanup(os.environ.pop, "CLAUDE_TEST_X"); self.addCleanup(os.environ.pop, "LINE_CLEAR_ASSIGN")
        e = a.child_env("/s", "/reg")
        self.assertNotIn("CLAUDE_TEST_X", e); self.assertNotIn("LINE_CLEAR_ASSIGN", e)
        self.assertEqual((e["CS_TMUX_SOCKET"], e["LINE_CLEAR_REG"], e["LINE_CLOSE_REG"]), ("/s", "/reg", "/reg"))
    def test_the_token_file_is_for_the_user_only(self):
        t = a.new_token(os.path.join(self.root, "run"), 7699); p = os.path.join(self.root, "run", "act-token-7699")
        self.assertEqual(open(p).read(), t); self.assertEqual(stat.S_IMODE(os.stat(p).st_mode), 0o600); self.assertGreaterEqual(len(t), 40)
        self.assertNotEqual(a.new_token(os.path.join(self.root, "run"), 7699), t)

class Http(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup); self.root = self.dir.name
        tool(self.root, "line-clear", 'echo "asked $*"')
        self.srv = s.ThreadingHTTPServer(("127.0.0.1", 0), s.H); self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close); self.addCleanup(self.srv.shutdown)
        b = {"workspaces": {"w": {"root": self.root, "lines": [{"pid": 42, "target": "w:0.%1"}]}}}
        for name, value in (("PORT", self.port), ("ACT_TOKEN", "tok-" + "x" * 40), ("board", lambda: b)):
            had = hasattr(s, name); old = getattr(s, name, None)
            self.addCleanup((lambda n, h, o: setattr(s, n, o) if h else delattr(s, n)), name, had, old); setattr(s, name, value)
        self.origin = f"http://127.0.0.1:{self.port}"
    def post(self, path, body, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10); self.addCleanup(c.close)
        c.request("POST", path, json.dumps(body), {"Content-Type": "application/json", **headers})
        r = c.getresponse(); return r.status, json.loads(r.read() or b"{}")
    def test_a_post_without_the_page_origin_is_refused_everywhere(self):
        for path in ("/api/send", "/api/restart", "/api/focus", "/api/viewing", "/api/raise", "/api/window", "/api/paths", "/api/open", "/api/image", "/api/act", "/api/star"):
            self.assertEqual(self.post(path, {"target": "w:0.%1", "text": "x"}, **{"X-CSB-Token": s.ACT_TOKEN}), (403, {"error": "bad origin"}), path)
        self.assertEqual(self.post("/api/send", {}, Origin="http://evil.example")[0], 403)
        self.assertEqual(self.post("/api/send", {}, Origin=f"http://127.0.0.1:{self.port + 1}")[0], 403)
    def test_translate_is_gone(self):   # #186: the Chat view's translation (#90) and its endpoint are removed
        self.assertEqual(self.post("/api/translate", {"sid": "x", "pid": 1, "idx": [0], "lang": "en"}, Origin=self.origin), (404, {"error": "not found"}))
        self.assertFalse(hasattr(s, "translate"))
    def test_act_wants_the_token(self):
        body = {"ws": "w", "pid": 42, "verb": "check-clear"}
        self.assertEqual(self.post("/api/act", body, Origin=self.origin), (403, {"error": "bad token"}))
        self.assertEqual(self.post("/api/act", body, Origin=self.origin, **{"X-CSB-Token": "wrong"})[0], 403)
        st, r = self.post("/api/act", body, Origin=self.origin, **{"X-CSB-Token": s.ACT_TOKEN})
        self.assertEqual((st, r["ran"], r["rc"], r["lines"]), (200, True, 0, ["asked 42 --dry-run"]))
    def test_no_token_set_refuses_everything(self):
        s.ACT_TOKEN = None
        self.assertEqual(self.post("/api/act", {"ws": "w", "pid": 42, "verb": "check-clear"}, Origin=self.origin, **{"X-CSB-Token": ""})[0], 403)
    def test_what_never_reaches_a_script(self):
        h = {"Origin": self.origin, "X-CSB-Token": s.ACT_TOKEN}
        self.assertEqual(self.post("/api/act", {"ws": "w", "pid": "42 --force", "verb": "check-clear"}, **h)[0], 400)
        self.assertEqual(self.post("/api/act", {"ws": "w", "pid": 42, "verb": "check-clear", "force": True}, **h)[0], 400)
        self.assertEqual(self.post("/api/act", {"ws": "w", "pid": 42, "verb": "clear"}, **h)[0], 400)
        self.assertEqual(self.post("/api/act", {"ws": "other", "pid": 42, "verb": "check-clear"}, **h)[0], 404)
        self.assertEqual(self.post("/api/act", {"ws": "w", "pid": 43, "verb": "check-clear"}, **h)[0], 409)   # not this workspace's session

class Frozen(unittest.TestCase):
    def test_only_failed_checks_are_passed_on(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup)
        self.addCleanup(setattr, s, "HEALTH_DIR", s.HEALTH_DIR); s.HEALTH_DIR = d.name
        self.assertIsNone(s.frozen())
        with open(os.path.join(d.name, "frozen.json"), "w") as f: json.dump({"ts": "t", "warn": 0, "items": [{"check": "fsum", "status": "ok"}]}, f)
        self.assertEqual((s.frozen()["warn"], s.frozen()["items"]), (False, []))
        with open(os.path.join(d.name, "frozen.json"), "w") as f: json.dump({"ts": "t", "warn": 1, "items": [{"check": "fsum", "status": "ok"}, {"check": "entries", "status": "changed", "detail": "x"}]}, f)
        self.assertEqual((s.frozen()["warn"], s.frozen()["items"]), (True, [{"check": "entries", "status": "changed", "detail": "x"}]))
        with open(os.path.join(d.name, "frozen.json"), "w") as f: f.write("{half")
        self.assertIsNone(s.frozen())

if __name__ == "__main__": unittest.main()

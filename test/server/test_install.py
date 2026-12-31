"""install-skills (#160): the board installs the skills it carries only into an empty place, only after install.sh's
own dry run was shown, and never takes a path or an option from the page. HOME is a temporary folder throughout;
install.sh is a stand-in here (it logs its argv), the real one is walked in the sandbox smoke.
Run: python3 -m unittest discover -s test/server -v
"""
import http.client, importlib, json, os, sys, tempfile, threading, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder, never the real ~/.cache/controller-staff-board
s = importlib.import_module("csb.server")
a = s.actions

INSTALL = r'''#!/bin/bash
# stand-in for the distribution repo's install.sh --json: logs its argv, writes only without --dry-run.
# $FAKE_PLAN names what it answers: add (default) | update | damaged | garbage | fail (the real run stops and rolls back)
echo "$*" >> "$FAKE_LOG"
T="$CLAUDE_HOME"; dry=0; for x in "$@"; do [ "$x" = --dry-run ] && dry=1; done
what=$(cat "$FAKE_PLAN" 2>/dev/null || echo add)
case $what in
  garbage) echo "not json"; exit 0;;
  damaged) echo '{"ok": false, "reason": "install.sh: payload is damaged (x does not match MANIFEST) — nothing was changed"}'; exit 1;;
  update) echo "{\"ok\":true,\"dry\":true,\"version\":\"base=v9.9\",\"target\":\"$T\",\"files\":1,\"changes\":[[\"backup\",\"skills/boot/SKILL.md -> .cs-install-backup-1/skills/boot/SKILL.md\"],[\"update\",\"skills/boot/SKILL.md\"]],\"settings\":null}"; exit 0;;
esac
if [ $dry = 0 ]; then
  [ "$what" = fail ] && { echo '{"ok": false, "reason": "install.sh: stopped at a failed step (PermissionError: x) — everything this run had written was removed again", "rolled_back": "clean", "left": []}'; exit 1; }
  B="$T/skills/controller-staff/releases"; mkdir -p "$B/v9.9/bin"; ln -s v9.9 "$B/current"
  printf '#!/bin/bash\n# speaks --json\n' > "$B/v9.9/bin/promote"; chmod 755 "$B/v9.9/bin/promote"
fi
extra=""; [ "$what" = more ] && extra='["add","skills/save/SKILL.md"],'
echo "{\"ok\":true,\"dry\":$([ $dry = 1 ] && echo true || echo false),\"version\":\"base=v9.9\",\"target\":\"$T\",\"files\":2,\"changes\":[$extra[\"add\",\"skills/controller-staff/SKILL.md\"],[\"add\",\"tools/cs-guard/guard-blast\"],[\"hook\",\"PreToolUse[Bash] \$HOME/.claude/tools/cs-guard/guard-blast\"]],\"settings\":\"create\"}"
'''
def put(p, text):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f: f.write(text)
def listing(root):
    return sorted((os.path.join(d, n), os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(root) for n in ds + fs)

class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup); t = self.tmp.name
        self.home = os.path.join(t, "home"); self.conf = os.path.join(self.home, ".claude"); self.sk = os.path.join(self.conf, "skills", "controller-staff")
        self.bundle = os.path.join(t, "bundle"); self.log = os.path.join(t, "argv.log"); self.plan = os.path.join(t, "plan")
        os.makedirs(self.conf)
        put(os.path.join(self.bundle, "install.sh"), INSTALL); put(os.path.join(self.bundle, "payload", "MANIFEST"), "")
        put(os.path.join(self.bundle, "payload", "VERSION"), "base=v9.9\nunreleased_entries=0\n")
        keys = ("HOME", "CS_SKILL_ROOT", "CS_SKILL_BUNDLE", "FAKE_LOG", "FAKE_PLAN"); old = {k: os.environ.get(k) for k in keys}
        os.environ.update(HOME=self.home, CS_SKILL_BUNDLE=self.bundle, FAKE_LOG=self.log, FAKE_PLAN=self.plan); os.environ.pop("CS_SKILL_ROOT", None)
        self.addCleanup(lambda: [os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v) for k, v in old.items()])
        self.addCleanup(lambda: os.chmod(self.conf, 0o755) if os.path.isdir(self.conf) else None)
        a._plan.update(sig=None, ts=0)
    def env(self): return a.child_env("/nowhere/tmux.sock")
    def argv(self):
        try:
            with open(self.log, encoding="utf-8") as f: return f.read().splitlines()
        except OSError: return []
    def skill_check(self): return {x["id"]: x for x in a.checks({"PATH": "/nonexistent"})}["skill"]
    def never(self, word):
        """no button, and neither a preview nor an apply reaches install.sh"""
        before = listing(self.home)
        self.assertIsNone(self.skill_check()["install"])
        for apply in (False, True):
            r = a.install(apply, self.env()); self.assertFalse(r["ran"]); self.assertIn(word, r["reason"])
        self.assertEqual(self.argv(), []); self.assertEqual(listing(self.home), before)

class Never(Base):
    def test_a_skill_folder_that_exists_whatever_is_in_it(self):
        os.makedirs(self.sk); self.never("exists already")
    def test_a_development_copy_with_releases(self):
        os.makedirs(os.path.join(self.sk, "releases")); self.never("releases of its own")
    def test_a_development_copy_with_a_frozen_list(self):
        put(os.path.join(self.sk, "reference", "frozen.txt"), "x\n"); self.never("releases of its own")
    def test_a_dangling_link_in_its_place(self):
        os.makedirs(os.path.dirname(self.sk)); os.symlink("/nowhere/at/all", self.sk); self.never("exists already")
    def test_a_claude_folder_that_cannot_be_written(self):
        os.chmod(self.conf, 0o555); self.never("cannot be written")
    def test_a_home_that_cannot_be_written_when_there_is_no_claude_folder(self):
        os.rmdir(self.conf); os.chmod(self.home, 0o555); self.addCleanup(os.chmod, self.home, 0o755); self.never("home folder cannot be written")
    def test_skills_read_from_another_place(self):
        os.environ["CS_SKILL_ROOT"] = os.path.join(self.tmp.name, "elsewhere"); self.never("CS_SKILL_ROOT")
    def test_an_app_that_carries_no_skills(self):
        os.environ["CS_SKILL_BUNDLE"] = os.path.join(self.tmp.name, "nothing"); self.never("carries no skills")
    def test_a_plan_that_would_replace_a_file(self):
        put(self.plan, "update"); r = a.install(False, self.env())
        self.assertFalse(r["ran"]); self.assertIn("would be replaced", r["reason"]); self.assertIn("skills/boot/SKILL.md", r["reason"])
        with self.assertRaises(a.Refused): a.install(True, self.env())                       # nothing was shown, so nothing to apply
        self.assertEqual(self.argv(), ["--json --dry-run"])

class Install(Base):
    def test_the_button_is_offered_only_for_an_empty_place(self):
        c = self.skill_check(); self.assertEqual((c["ok"], c["install"]), (False, "v9.9")); self.assertIn("can install them", c["fix"])
    def test_a_preview_writes_nothing_and_lists_everything(self):
        before = listing(self.home); r = a.install(False, self.env())
        self.assertEqual((r["ran"], r["ok"], r["stage"], r["version"], r["settings"]), (True, True, "planned", "v9.9", "create"))
        self.assertEqual(r["adds"], ["skills/controller-staff/SKILL.md", "tools/cs-guard/guard-blast"])
        self.assertEqual(r["hooks"], ["PreToolUse[Bash] $HOME/.claude/tools/cs-guard/guard-blast"]); self.assertEqual(r["target"], self.conf)
        self.assertEqual(self.argv(), ["--json --dry-run"]); self.assertEqual(listing(self.home), before)
    def test_apply_only_after_a_preview_and_only_once(self):
        with self.assertRaises(a.Refused) as e: a.install(True, self.env())
        self.assertEqual(e.exception.code, 409); self.assertFalse(os.path.exists(self.sk))
        a.install(False, self.env()); r = a.install(True, self.env())
        self.assertEqual((r["ok"], r["stage"], r["version"]), (True, "installed", "v9.9"))
        self.assertEqual(self.argv()[-1], "--json")                                          # the real run: no option of the page's, no path
        c = self.skill_check(); self.assertEqual((c["ok"], c["detail"], c["install"]), (True, "v9.9", None))
        n = len(self.argv()); r = a.install(True, self.env())                                # the second click of a double click
        self.assertFalse(r["ran"]); self.assertIn("releases of its own", r["reason"]); self.assertEqual(len(self.argv()), n)
    def test_a_plan_that_changed_since_the_preview_is_not_applied(self):
        a.install(False, self.env()); put(self.plan, "more")
        with self.assertRaises(a.Refused) as e: a.install(True, self.env())
        self.assertIn("changed since the preview", str(e.exception)); self.assertFalse(os.path.exists(self.sk))
        with self.assertRaises(a.Refused): a.install(True, self.env())                       # and a new preview is needed
    def test_a_failed_run_shows_the_scripts_sentence_and_needs_a_new_preview(self):
        a.install(False, self.env()); put(self.plan, "fail"); r = a.install(True, self.env())
        self.assertEqual((r["ran"], r["ok"], r["stage"], r["rolled_back"]), (True, False, "failed", "clean"))
        self.assertIn("stopped at a failed step (PermissionError: x)", r["reason"])
        with self.assertRaises(a.Refused): a.install(True, self.env())
    def test_what_the_script_refuses_is_shown_as_written(self):
        put(self.plan, "damaged"); r = a.install(False, self.env())
        self.assertEqual((r["ran"], r["ok"]), (True, False)); self.assertIn("payload is damaged", r["reason"])
        put(self.plan, "garbage"); r = a.install(False, self.env())
        self.assertFalse(r["ran"]); self.assertIn("answered no JSON", r["reason"])
    def test_one_action_at_a_time(self):
        self.assertTrue(a._lock.acquire(blocking=False)); self.addCleanup(lambda: a._lock.locked() and a._lock.release())
        with self.assertRaises(a.Refused) as e: a.install(False, self.env())
        self.assertEqual(e.exception.code, 409); a._lock.release(); self.assertEqual(self.argv(), [])
    def test_a_request_is_the_verb_and_apply(self):
        self.assertIs(a.parse_install({"verb": "install-skills"}), False); self.assertIs(a.parse_install({"verb": "install-skills", "apply": True}), True)
        for bad in ({"path": "/tmp/x"}, {"target": "/"}, {"apply": False}, {"apply": "yes"}, {"args": ["--uninstall"]}, {"pick": "x" * 20}):
            with self.assertRaises(a.Refused) as e: a.parse_install({"verb": "install-skills", **bad})
            self.assertEqual(e.exception.code, 400)

class Http(Base):
    def setUp(self):
        super().setUp()
        self.srv = s.ThreadingHTTPServer(("127.0.0.1", 0), s.H); self.port = self.srv.server_address[1]; self.origin = f"http://127.0.0.1:{self.port}"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start(); self.addCleanup(self.srv.server_close); self.addCleanup(self.srv.shutdown)
        old = {n: getattr(s, n, None) for n in ("PORT", "ACT_TOKEN", "HOST_TOKEN")}
        s.PORT, s.ACT_TOKEN, s.HOST_TOKEN = self.port, "act-" + "x" * 40, "host-" + "y" * 40
        self.addCleanup(lambda: [setattr(s, n, v) for n, v in old.items()])
    def post(self, body, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        c.request("POST", "/api/act", json.dumps(body), {"Content-Type": "application/json", **headers}); r = c.getresponse()
        out = (r.status, json.loads(r.read() or b"{}")); c.close(); return out
    def test_install_wants_origin_and_token_and_takes_no_path(self):
        body = {"verb": "install-skills"}; before = listing(self.home)
        self.assertEqual(self.post(body, **{"X-CSB-Token": s.ACT_TOKEN}), (403, {"error": "bad origin"}))                       # no Origin
        self.assertEqual(self.post(body, Origin="http://evil.example", **{"X-CSB-Token": s.ACT_TOKEN}), (403, {"error": "bad origin"}))
        self.assertEqual(self.post(body, Origin=self.origin), (403, {"error": "bad token"}))                                     # no token
        self.assertEqual(self.post(body, Origin=self.origin, **{"X-CSB-Token": s.HOST_TOKEN}), (403, {"error": "bad token"}))
        h = {"Origin": self.origin, "X-CSB-Token": s.ACT_TOKEN}
        self.assertEqual(self.post({"verb": "install-skills", "path": "/tmp/elsewhere"}, **h)[0], 400)
        self.assertEqual(self.post({"verb": "install-skills", "apply": True}, **h)[0], 409)                                      # no preview yet
        self.assertEqual(self.argv(), []); self.assertEqual(listing(self.home), before)
        st, r = self.post(body, **h); self.assertEqual((st, r["ok"], r["stage"]), (200, True, "planned")); self.assertEqual(listing(self.home), before)
        st, r = self.post({"verb": "install-skills", "apply": True}, **h); self.assertEqual((st, r["ok"], r["stage"]), (200, True, "installed"))

if __name__ == "__main__": unittest.main()

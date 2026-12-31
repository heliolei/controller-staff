"""update-skills (#163): the badge is offered only where the carried skills are newer than the installed release; the
update is install.sh's, previewed first, and refused when the plan would remove a release's files (workspaces run from
them) or anything at all in a skills folder install.sh did not install. HOME is a temporary folder; install.sh is a
stand-in that logs its argv (the real one is walked in the sandbox smoke).
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder, never the real ~/.cache/controller-staff-board
s = importlib.import_module("csb.server")
a = s.actions

INSTALL = r'''#!/bin/bash
# stand-in: logs argv; $FAKE_PLAN: plain | relremove | remove ; writes current -> v9.9 without --dry-run
echo "$*" >> "$FAKE_LOG"
T="$CLAUDE_HOME"; dry=0; for x in "$@"; do [ "$x" = --dry-run ] && dry=1; done
case $(cat "$FAKE_PLAN" 2>/dev/null || echo plain) in
  relremove) extra='["remove","skills/controller-staff/releases/v1.0/bin/promote (no longer in payload)"],';;
  remove) extra='["remove","skills/controller-staff/reference/bin/old-tool (no longer in payload)"],';;
  *) extra='["keep-release","skills/controller-staff/releases/v1.0/bin/promote"],';;
esac
[ $dry = 0 ] && ln -sfn v9.9 "$T/skills/controller-staff/releases/current" && mkdir -p "$T/skills/controller-staff/releases/v9.9"
echo "{\"ok\":true,\"dry\":$([ $dry = 1 ] && echo true || echo false),\"version\":\"base=v9.9\",\"target\":\"$T\",\"files\":3,\"changes\":[$extra[\"update\",\"skills/controller-staff/SKILL.md\"],[\"add\",\"skills/controller-staff/releases/v9.9/bin/promote\"]],\"settings\":null}"
'''
LOG = "## v9.9 · 2026-11-17 —— first thing · second thing\n- body\n## v1.5 · 2026-11-10 —— middle\n## v1.0 · 2026-11-01 —— the installed one\n"

def put(p, text, mode=0o644):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f: f.write(text)
    os.chmod(p, mode)
def listing(root):
    return sorted((os.path.join(d, n), os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(root) for n in ds + fs)

class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.path.expanduser("~/.cache")); self.addCleanup(self.tmp.cleanup); t = self.tmp.name
        self.home = os.path.join(t, "home"); self.conf = os.path.join(self.home, ".claude"); self.sk = os.path.join(self.conf, "skills", "controller-staff")
        os.makedirs(os.path.join(self.sk, "releases", "v1.0", "bin")); os.symlink("v1.0", os.path.join(self.sk, "releases", "current"))
        put(os.path.join(self.conf, ".cs-install", "state.json"), json.dumps({"files": {"skills/controller-staff/SKILL.md": {"id": ["f", "x"]}}}))
        self.bundle = os.path.join(t, "bundle"); self.log = os.path.join(t, "argv.log"); self.plan = os.path.join(t, "plan")
        put(os.path.join(self.bundle, "install.sh"), INSTALL, 0o755); put(os.path.join(self.bundle, "payload", "MANIFEST"), "")
        put(os.path.join(self.bundle, "payload", "VERSION"), "base=v9.9\n")
        put(os.path.join(self.bundle, "payload", "claude", "skills", "controller-staff", "CHANGELOG.md"), LOG)
        old = {k: os.environ.get(k) for k in ("HOME", "CS_SKILL_ROOT", "CS_SKILL_BUNDLE", "FAKE_LOG", "FAKE_PLAN")}
        os.environ.update(HOME=self.home, CS_SKILL_BUNDLE=self.bundle, FAKE_LOG=self.log, FAKE_PLAN=self.plan); os.environ.pop("CS_SKILL_ROOT", None)
        self.addCleanup(lambda: [os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v) for k, v in old.items()])
        a._uplan.update(sig=None, ts=0); a._upd_cache.update(key=None, v=None)
    def calls(self):
        if not os.path.exists(self.log): return []
        with open(self.log) as f: return f.read().splitlines()
    def env(self): return a.child_env("/nowhere/tmux.sock")

class Offer(Base):
    def test_offered_when_the_carried_version_is_newer(self):
        u = a.skill_update()
        self.assertEqual((u["offer"]["available"], u["offer"]["installed"]), ("v9.9", "v1.0"))
        self.assertEqual([n["version"] for n in u["offer"]["notes"]], ["v9.9", "v1.5"])      # after the installed one, up to the carried one
        self.assertEqual(u["offer"]["notes"][0]["items"], ["first thing", "second thing"])
        self.assertEqual(self.calls(), [])      # installed by install.sh: no dry run just to show the badge
    def test_notes_read_headings_with_a_note_after_the_version(self):     # #199: "## v4.84(开发头,未发版)· date —— …"
        put(os.path.join(self.bundle, "payload", "claude", "skills", "controller-staff", "CHANGELOG.md"),
            "## v9.9(开发头,未发版)· 2026-12-01 —— full-width note · second\n## v1.5 (dev) · 2026-11-10 —— ascii note\n## v1.0 · 2026-11-01 —— the installed one\n")
        n = a.skill_update()["offer"]["notes"]
        self.assertEqual([(x["version"], x["date"]) for x in n], [("v9.9", "2026-12-01"), ("v1.5", "2026-11-10")])
        self.assertEqual(n[0]["items"], ["full-width note", "second"])
    def notes(self, text):
        put(os.path.join(self.bundle, "payload", "claude", "skills", "controller-staff", "CHANGELOG.md"), text)
        return [(x["version"], x["date"], x["items"]) for x in a.skill_update()["offer"]["notes"]]
    def test_notes_of_a_heading_without_text_are_empty(self):     # the exported CHANGELOG: v4.119 showed "28", the day of its date
        self.assertEqual(self.notes("## v9.9 · 2026-12-28\n## v9.8 · 2026-12-27 \n## v9.7 · 2026-12-27 —— \n## v1.0 · 2026-11-01\n"),
                         [("v9.9", "2026-12-28", []), ("v9.8", "2026-12-27", []), ("v9.7", "2026-12-27", [])])
    def test_notes_mix_headings_with_and_without_text(self):
        self.assertEqual(self.notes("## v9.9 · 2026-12-28 —— one line\n## v9.8 · 2026-12-27\n## v9.7 · 2026-12-26(live 15:37)—— two · three\n"),
                         [("v9.9", "2026-12-28", ["one line"]), ("v9.8", "2026-12-27", []), ("v9.7", "2026-12-26", ["two", "three"])])
    def test_installed_version_with_or_without_an_offer(self):     # #167: the home page's quiet "skills vX"
        self.assertEqual(a.skill_update()["installed"], "v1.0")
        os.environ["CS_SKILL_BUNDLE"] = os.path.join(self.tmp.name, "none")
        u = a.skill_update(); self.assertIsNone(u["offer"]); self.assertEqual(u["installed"], "v1.0")
        os.remove(os.path.join(self.sk, "releases", "current")); self.assertIsNone(a.skill_update()["installed"])
    def never(self, why_part):
        before = listing(self.home); u = a.skill_update()
        self.assertIsNone(u["offer"]); self.assertIn(why_part, u["why"])
        r = a.update(False, self.env()); self.assertFalse(r["ran"]); self.assertIn(why_part, r["reason"])
        self.assertEqual(self.calls(), []); self.assertEqual(listing(self.home), before)
    def test_not_when_equal(self):
        os.rename(os.path.join(self.sk, "releases", "v1.0"), os.path.join(self.sk, "releases", "v9.9")); os.remove(os.path.join(self.sk, "releases", "current"))
        os.symlink("v9.9", os.path.join(self.sk, "releases", "current")); self.never("not older")
    def test_not_when_installed_is_newer(self):
        os.rename(os.path.join(self.sk, "releases", "v1.0"), os.path.join(self.sk, "releases", "v10.0")); os.remove(os.path.join(self.sk, "releases", "current"))
        os.symlink("v10.0", os.path.join(self.sk, "releases", "current")); self.never("not older")
    def test_not_over_a_development_copy(self):
        put(os.path.join(self.sk, "reference", "frozen.txt"), "x"); os.remove(os.path.join(self.conf, ".cs-install", "state.json")); self.never("development copy")
    def test_the_payloads_own_frozen_list_is_not_a_development_copy(self):
        put(os.path.join(self.sk, "reference", "frozen.txt"), "x")      # install.sh puts it there too
        self.assertIsNotNone(a.skill_update()["offer"])
    def test_not_when_skills_are_read_elsewhere(self):
        os.environ["CS_SKILL_ROOT"] = os.path.join(self.tmp.name, "elsewhere"); self.never("CS_SKILL_ROOT")
    def test_not_without_a_carried_copy(self):
        os.environ["CS_SKILL_BUNDLE"] = os.path.join(self.tmp.name, "none"); self.never("carries no skills")
    def test_not_installed_is_the_install_flow(self):
        import shutil; shutil.rmtree(self.sk); self.never("not installed")
    def test_not_ours_and_the_plan_removes(self):
        os.remove(os.path.join(self.conf, ".cs-install", "state.json")); put(self.plan, "remove")
        u = a.skill_update(); self.assertIsNone(u["offer"]); self.assertIn("not installed by this app", u["why"])
        self.assertEqual(len(self.calls()), 1); a.skill_update(); self.assertEqual(len(self.calls()), 1)   # one dry run per version pair
    def test_not_ours_but_nothing_removed_is_offered(self):
        os.remove(os.path.join(self.conf, ".cs-install", "state.json"))
        self.assertIsNotNone(a.skill_update()["offer"]); self.assertEqual(self.calls(), ["--json --dry-run"])

class Update(Base):
    def test_preview_writes_nothing_then_apply_runs_once(self):
        before = listing(self.home); r = a.update(False, self.env())
        self.assertEqual((r["ran"], r["ok"], r["stage"], r["version"], r["installed"]), (True, True, "planned", "v9.9", "v1.0"))
        self.assertEqual(r["updates"], ["skills/controller-staff/SKILL.md"]); self.assertEqual(r["keeps"], ["skills/controller-staff/releases/v1.0/bin/promote"])
        self.assertEqual(listing(self.home), before)
        r = a.update(True, self.env()); self.assertEqual((r["ok"], r["stage"]), (True, "updated"))
        self.assertEqual(self.calls(), ["--json --dry-run", "--json --dry-run", "--json"])
        self.assertEqual(os.readlink(os.path.join(self.sk, "releases", "current")), "v9.9")
        self.assertIsNone(a.skill_update()["offer"])      # equal now: the badge goes
    def test_no_apply_without_a_preview(self):
        with self.assertRaises(a.Refused) as c: a.update(True, self.env())
        self.assertEqual(c.exception.code, 409); self.assertEqual(self.calls(), [])
    def test_a_plan_that_removes_a_release_is_never_run(self):
        put(self.plan, "relremove"); r = a.update(False, self.env())
        self.assertFalse(r["ran"]); self.assertIn("installed release", r["reason"])
        with self.assertRaises(a.Refused): a.update(True, self.env())
        self.assertEqual(self.calls(), ["--json --dry-run"])
    def test_a_changed_plan_is_not_applied(self):
        a.update(False, self.env()); put(self.plan, "remove")      # ours: a plain remove is allowed, but the plan differs now
        with self.assertRaises(a.Refused) as c: a.update(True, self.env())
        self.assertIn("changed since the preview", str(c.exception)); self.assertNotIn("--json", self.calls()[-1:] and [x for x in self.calls() if x == "--json"])

class Http(unittest.TestCase):
    def test_unknown_field_refused(self):
        with self.assertRaises(a.Refused): a.parse_install({"verb": "update-skills", "path": "/x"})
        with self.assertRaises(a.Refused): a.parse_install({"verb": "update-skills", "apply": "yes"})

if __name__ == "__main__": unittest.main()

"""#175: New session — a tmux session with an empty `claude --name <name>` in a folder the user names. Runs against a
tmux server of its own (-S in a temp folder) with a stand-in `claude`; the real one is walked in the sandbox smoke.
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, json, os, shutil, subprocess, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169
s = importlib.import_module("csb.server")
a = s.actions

CLAUDE = '#!/bin/bash\necho "$*" > "$FAKE_ARGS"\nenv > "$FAKE_ARGS.env"\nexec sleep 300\n'

@unittest.skipUnless(shutil.which("tmux"), "tmux not installed")
class NewSession(unittest.TestCase):
    def setUp(self):
        au = dict(a._auth); a._auth.update(ts=time.time(), v=None); self.addCleanup(lambda: a._auth.update(au))   # gate-new-session: sign-in not read (the stand-in claude has no `auth status`)
        self.tmp = tempfile.TemporaryDirectory(dir=os.path.expanduser("~/.cache")); self.addCleanup(self.tmp.cleanup); t = self.tmp.name
        self.sock = os.path.join(t, "s"); self.bin = os.path.join(t, "bin"); self.dir = os.path.join(t, "q"); os.makedirs(self.bin); os.makedirs(self.dir)
        with open(os.path.join(self.bin, "claude"), "w") as f: f.write(CLAUDE)
        os.chmod(os.path.join(self.bin, "claude"), 0o755)
        self.args = os.path.join(t, "args")
        self.env = {**a.child_env(self.sock), "PATH": self.bin + os.pathsep + os.environ["PATH"], "FAKE_ARGS": self.args, "CLAUDECODE": "1"}
        old = {k: os.environ.get(k) for k in ("CSB_NEWSESS_STATE",)}
        os.environ["CSB_NEWSESS_STATE"] = self.state = os.path.join(t, "state", "new-session.json")
        self.addCleanup(lambda: [os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v) for k, v in old.items()])
        self.refreshed = []; real = a.refresh_soon
        a.refresh_soon = lambda name, **kw: self.refreshed.append((name, kw["until"]()))
        self.addCleanup(lambda: setattr(a, "refresh_soon", real))
        self.addCleanup(self.end)          # never kill-server (guard-blast): end each session, the server goes with the last
    def end(self):
        for n in self.tm("ls", "-F", "#{session_name}").stdout.split(): self.tm("kill-session", "-t", "=" + n)
    def tm(self, *x): return subprocess.run(["tmux", "-S", self.sock, *x], capture_output=True, text=True)
    def go(self, name="quick-1430", path=None): return a.new_session(name, self.dir if path is None else path, self.env, self.sock)

    def test_starts_claude_named_in_the_folder(self):
        r = self.go()
        self.assertTrue(r["ran"], r); self.assertEqual(r["dir"], os.path.realpath(self.dir))
        self.assertRegex(r["target"], r"^quick-1430:\d+\.%\d+$")
        for _ in range(50):
            if os.path.exists(self.args): break
            time.sleep(0.1)
        with open(self.args) as f: self.assertEqual(f.read().strip(), "--name quick-1430")   # no permission option added
        with open(self.args + ".env") as f: self.assertNotIn("CLAUDECODE=", f.read())
        self.assertEqual(self.tm("display-message", "-p", "-t", "=quick-1430:", "#{pane_current_path}").stdout.strip(), os.path.realpath(self.dir))
        self.assertEqual(self.refreshed, [("quick-1430", False)])
        self.assertEqual(a.ns_defaults()["dir"], os.path.realpath(self.dir))          # remembered for next time

    def test_name_taken_is_refused_in_the_name_box(self):
        self.tm("new-session", "-d", "-s", "taken", "sleep 300")
        r = self.go("taken"); self.assertFalse(r["ran"]); self.assertEqual(r["field"], "name"); self.assertIn("exists already", r["reason"])

    def test_bad_names(self):
        for n in ("", "a.b", "a:b", "a b", "-x", "x" * 41, "é"):
            r = self.go(n); self.assertFalse(r["ran"], n); self.assertEqual(r["field"], "name")
        self.assertEqual(self.tm("ls").returncode != 0 or self.tm("ls").stdout.strip() == "", True)

    def test_folders_refused(self):
        os.makedirs(os.path.join(self.dir, "ws", "_beacons")); os.makedirs(os.path.join(self.dir, "ws", "sub"))
        for p, word in ((os.path.join(self.dir, "nope"), "no folder"), ("relative/x", "full path"), ("", "type a folder"),
                        (os.path.join(self.dir, "ws", "sub"), "inside the workspace ws"), (os.path.expanduser("~/.claude"), ".claude")):
            r = self.go(path=p); self.assertFalse(r["ran"], p); self.assertEqual(r["field"], "path"); self.assertIn(word, r["reason"])

    def test_tilde_is_expanded_and_home_is_allowed(self):
        r = a.ns_refuse_dir("~"); self.assertEqual(r, (os.path.realpath(os.path.expanduser("~")), None))

    def test_defaults_first_time_and_after_the_folder_is_gone(self):
        home = os.path.expanduser("~"); self.assertEqual(a.ns_defaults(), {"dir": home, "home": home})
        os.makedirs(os.path.dirname(self.state))
        with open(self.state, "w") as f: json.dump({"dir": os.path.join(self.dir, "gone")}, f)
        self.assertEqual(a.ns_defaults()["dir"], home)

    def test_request_shape(self):
        self.assertEqual(a.parse_newsess({"verb": "new-session", "name": " q ", "path": "~"}), ("q", "~"))
        for bad in ({"verb": "new-session", "name": "q", "path": "~", "cmd": "x"}, {"verb": "new-session", "name": 1, "path": "~"}):
            with self.assertRaises(a.Refused): a.parse_newsess(bad)

if __name__ == "__main__": unittest.main()

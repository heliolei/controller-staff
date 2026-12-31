"""gate-new-session: while Claude Code says it is not signed in, no button of the board starts `claude` (+ New session,
Wake, Start controller), and each says the Start controller sentence naming its own button. A stand-in `claude` answers
`auth status` from $FAKE_AUTH and records every call; nothing reads or touches the real sign-in.
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, os, shutil, subprocess, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169
s = importlib.import_module("csb.server")
a = s.actions

CLAUDE = """#!/bin/bash
echo "$*" >> "$FAKE_CALLS"
if [ "$1 $2" = "auth status" ]; then echo "{\\"loggedIn\\": $(cat "$FAKE_AUTH")}"; exit 0; fi
exec sleep 300
"""
SENT = "Claude Code is not signed in: sign in first (run `claude` once in a terminal), then press {}."

@unittest.skipUnless(shutil.which("tmux"), "tmux not installed")
class Gate(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.path.expanduser("~/.cache")); self.addCleanup(self.tmp.cleanup); t = self.tmp.name
        self.sock = os.path.join(t, "s"); self.bin = os.path.join(t, "bin"); self.dir = os.path.join(t, "q"); os.makedirs(self.bin); os.makedirs(self.dir)
        self.root = os.path.join(t, "ws"); os.makedirs(os.path.join(self.root, "_beacons")); os.makedirs(os.path.join(self.root, "_lines", "line1"))
        with open(os.path.join(self.bin, "claude"), "w") as f: f.write(CLAUDE)
        os.chmod(os.path.join(self.bin, "claude"), 0o755)
        self.calls = os.path.join(t, "calls"); self.auth = os.path.join(t, "auth"); self.signed(False)
        self.env = {**a.child_env(self.sock), "PATH": self.bin + os.pathsep + os.environ["PATH"], "FAKE_CALLS": self.calls, "FAKE_AUTH": self.auth}
        old = os.environ.get("CSB_NEWSESS_STATE"); os.environ["CSB_NEWSESS_STATE"] = os.path.join(t, "state", "ns.json")
        self.addCleanup(lambda: os.environ.pop("CSB_NEWSESS_STATE", None) if old is None else os.environ.__setitem__("CSB_NEWSESS_STATE", old))
        au = dict(a._auth); a._auth.update(ts=0, v=None); self.addCleanup(lambda: a._auth.update(au))
        real = a.refresh_soon; a.refresh_soon = lambda *x, **k: None; self.addCleanup(lambda: setattr(a, "refresh_soon", real))
        self.addCleanup(self.end)          # never kill-server (guard-blast): end each session, the server goes with the last
    def signed(self, v):
        with open(self.auth, "w") as f: f.write("true" if v else "false")
    def end(self):
        for n in self.sessions(): self.tm("kill-session", "-t", "=" + n)
    def tm(self, *x): return subprocess.run(["tmux", "-S", self.sock, *x], capture_output=True, text=True)
    def sessions(self): return self.tm("ls", "-F", "#{session_name}").stdout.split()
    def started(self):
        try:
            with open(self.calls) as f: return [l for l in f.read().splitlines() if l != "auth status"]
        except FileNotFoundError: return []
    def auth_reads(self):
        try:
            with open(self.calls) as f: return f.read().splitlines().count("auth status")
        except FileNotFoundError: return 0

    def test_new_session_is_refused_with_the_sentence(self):
        r = a.new_session("quick-1430", self.dir, self.env, self.sock)
        self.assertEqual((r["ran"], r["field"], r["reason"]), (False, None, SENT.format("+ New session")))
        self.assertEqual(self.sessions(), []); self.assertEqual(self.started(), [])
    def test_wake_is_refused_with_the_sentence(self):
        for role, folder in (("line1", os.path.join(self.root, "_lines", "line1")), ("controller", self.root)):
            r = a.wake("ws", self.root, role, folder, self.env, wait=2)
            self.assertEqual((r["ran"], r["reason"]), (False, SENT.format("Wake")), role)
        self.assertEqual(self.sessions(), []); self.assertEqual(self.started(), [])
        self.assertEqual(a._waking, set())        # a refusal leaves no line marked as being woken
    def test_start_controller_is_refused_with_the_sentence(self):
        k = "t" * 22; a._picks[k] = {"ts": time.time(), "name": "thesis", "path": self.root, "state": "created"}
        self.addCleanup(lambda: a._picks.pop(k, None))
        r = a.start(k, False, self.env, wait=2)
        self.assertEqual((r["ran"], r["reason"]), (False, SENT.format("Start controller")))
        self.assertEqual(a._picks[k]["state"], "created")      # the ticket is not used up: it works once signed in
    def test_page_and_server_say_the_same_sentence(self):
        with open(os.path.join(REPO, "web", "src", "lib", "setup.ts")) as f: ts = f.read()
        self.assertIn("'Claude Code is not signed in: sign in first (run \\`claude\\` once in a terminal), then press ${button}.'".replace("'", "`"), ts)
        self.assertEqual(a.not_signed_in("X"), SENT.format("X"))
    def test_signed_in_starts_as_before_and_reads_nothing_more(self):
        self.signed(True)
        r = a.new_session("quick-1430", self.dir, self.env, self.sock); self.assertTrue(r["ran"], r)
        self.assertEqual(self.auth_reads(), 1)                 # the first start reads once (no start page read it yet)
        a.new_session("quick-1431", self.dir, self.env, self.sock)
        self.assertEqual(self.auth_reads(), 1)                 # signed in: never read again by a start (the start page reads it)
    def test_a_start_page_reading_of_signed_in_costs_no_call(self):
        a._auth.update(ts=time.time(), v=True)
        r = a.new_session("quick-1430", self.dir, self.env, self.sock); self.assertTrue(r["ran"], r)
        self.assertEqual(self.auth_reads(), 0)
    def test_signing_in_lifts_the_gate_without_a_restart(self):
        self.assertFalse(a.new_session("quick-1430", self.dir, self.env, self.sock)["ran"])
        self.signed(True); a._auth["ts"] -= 11                 # the 'not signed in' reading is older than 10 s
        self.assertTrue(a.new_session("quick-1430", self.dir, self.env, self.sock)["ran"])
    def test_not_known_blocks_nothing(self):
        a._auth.update(ts=time.time(), v=None)
        self.assertTrue(a.new_session("quick-1430", self.dir, self.env, self.sock)["ran"])

if __name__ == "__main__":
    unittest.main()

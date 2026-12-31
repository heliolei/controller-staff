"""B345: a folder or a message is one literal argument to tmux, whatever is in it. tmux reads -c as a format, where
`#(command)` runs, and a ';' at the end of any argument as the end of the command. A tmux server of its own (-S in a temp
folder); New session and restart are the board's own functions, with stand-ins for claude and for restart's checks.
Run: python3 -m unittest discover -s test/server -v
"""
import os, shutil, sys, time, unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_newsession as N
a, s = N.a, N.s
r = s.restart

# a folder's name cannot hold '/', so the marker lands in whatever folder tmux runs the command in: see ran()
FOLDERS = ["p#(touch PWNED)q", "p##(touch PWNED)q", "#{E:#(touch PWNED)}", "a#{session_name}b", "a#[fg=red]b", "a##[b", "a#", "a###", "a#,}b",
           "a`touch PWNED`", "a$(touch PWNED)", "a\nb", "-dash", "a;", "a\\;", "%H ${HOME}", "it's \"q\""]

class Args(unittest.TestCase):
    def test_a_final_semicolon_is_escaped_and_nothing_else(self):
        for x, want in (("a;", "a\\;"), (";", "\\;"), ("a;b", "a;b"), ("a\\;", "a\\\\;"), ("", ""), ("#(x)", "#(x)")): self.assertEqual(s.tmux_arg(x), want)

@unittest.skipUnless(shutil.which("tmux"), "tmux not installed")
class RealTmux(N.NewSession):
    def setUp(self):
        super().setUp(); self.w = os.path.join(self.tmp.name, "w"); os.makedirs(self.w)
        self.tm("new-session", "-d", "-s", "keep", "-c", self.w, "sleep 300")
    def ran(self):
        time.sleep(0.15)
        places = [d for d, _, _ in os.walk(self.tmp.name)] + [os.path.expanduser("~"), os.getcwd(), "/tmp"]
        hit = [os.path.join(d, "PWNED") for d in places if os.path.exists(os.path.join(d, "PWNED"))]
        for p in hit: os.remove(p)
        return hit
    def cwd(self, target):
        """the folder the pane's process is in, from /proc: tmux prints a newline in a path as something else"""
        return os.readlink("/proc/%s/cwd" % self.tm("display-message", "-p", "-t", target, "#{pane_pid}").stdout.strip())
    def folder(self, n):
        d = os.path.join(self.w, n); os.makedirs(d, exist_ok=True); return os.path.realpath(d)

    def test_the_trap_works(self):                       # the same name unescaped does run: the tests below can fail
        self.tm("new-session", "-d", "-s", "trap", "-c", self.folder(FOLDERS[0]), "sleep 300"); self.assertTrue(self.ran())

    def test_new_session_opens_in_exactly_that_folder(self):
        for i, n in enumerate(FOLDERS):
            with self.subTest(n):
                d = self.folder(n); q = self.go("n%d" % i, d)
                self.assertTrue(q["ran"], q); self.assertEqual((self.cwd("=n%d:" % i), self.ran()), (d, []))

    def test_restart_relaunches_in_exactly_that_folder(self):
        sid = "0" * 8 + "-0000-0000-0000-" + "0" * 12; J = os.path.join(self.tmp.name, "t.jsonl"); open(J, "w").close()
        pane = self.tm("display-message", "-p", "-t", "=keep:", "#{pane_id}").stdout.strip()
        for n in FOLDERS:
            d = self.folder(n)
            c = dict(ok=True, reason="", sid=sid, pane=pane, panepid=1, cwd=d, transcript=J, name="line\nname", args=[], args_note="", engine=None, version="1", latest="2", chain=None)
            with self.subTest(n), mock.patch.multiple(r, TMUX=["tmux", "-S", self.sock], STATE=os.path.join(self.tmp.name, "st"), JOBS=os.path.join(self.tmp.name, "jobs"),
                    CLAUDE=os.path.join(self.bin, "claude"), LINE_HOLD=(), GUARD_ALLOW={**self.env, "TMUX_GUARD_ALLOW": "1"}, check=lambda *x: c, umask_of=lambda p: "0022",
                    input_box=lambda p: "", type_exit=lambda *x: None, holders=lambda *x: [os.getpid()], build_of=lambda p: ("2", False)):
                j = {"jid": "t", "log": []}; r.run(j, 1, "keep:0." + pane, "w")
                self.assertIn("relaunched in the same pane", j["log"], j); self.assertEqual((self.cwd("=keep:"), self.ran()), (d, []))

    def test_a_message_arrives_whole(self):
        out = os.path.join(self.tmp.name, "typed"); self.tm("respawn-pane", "-k", "-t", "=keep:", "cat > '%s'" % out)
        pane = self.tm("display-message", "-p", "-t", "=keep:", "#{pane_id}").stdout.strip(); said = ["x = 1;", ";", "-x", "--", "#(touch PWNED)", "a\\;", "plain"]
        with mock.patch.object(s, "TMUX", ["tmux", "-S", self.sock]), mock.patch.object(s, "at_prompt", lambda t: None):
            for m in said: s.send_text("keep:0." + pane, m)
        time.sleep(0.2)
        with open(out) as f: self.assertEqual(f.read().splitlines(), said)
        self.assertEqual(self.ran(), [])

def load_tests(loader, tests, pattern):
    """only this file's own tests: the inherited ones run in test_newsession.py"""
    return unittest.TestSuite(c(n) for c in (Args, RealTmux) for n in sorted(vars(c)) if n.startswith("test_"))

if __name__ == "__main__": unittest.main()

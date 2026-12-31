"""The names a workspace's controller may have (a folder's own name: O'Brien-lab), and the ones that must never reach
tmux or a shell. A tmux server of its own, the stand-ins of test_wake.py, a boot-report that answers with the folder's name.
Run: python3 -m unittest discover -s test/server -v
"""
import json, os, shlex, subprocess, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_wake as W
a, C = W.a, W.C

GOOD = ["O'Brien-lab", "L’Été à Paris", "计算 区", "v1.2 a:b", "R&D (1)", "e\u0301te\u0301"]
BAD = ["-x", "--resume", ".x", "a;touch PWNED", "$(touch PWNED)", "a$(touch PWNED)", "a`touch PWNED`", "#(touch PWNED)", "a#(touch PWNED)", "a#{pid}",
       "a|b", "a\"b", "a\\b", "a\nb", "a\tb", "a ", "", "x" * 81]
GATE = '#!/bin/bash\nn=$(basename "$PWD"; echo .); n=${n%$\'\\n\'.}\nprintf "gate=ok\\nrole=controller\\ntmux=%s\\nname=%s\\n" "$n" "$n"\n'
REFUSES = '#!/bin/bash\necho "$*" >> "$FAKE_START"\necho \'{"ok":false,"stage":"refused","code":"%s","tmux":%s,"name":null,"lines":[]}\'; exit 3\n'

class Rule(unittest.TestCase):
    def test_which_names_pass(self):
        for n in GOOD: self.assertTrue(a.WS_NAME.fullmatch(n), n)
        for n in BAD: self.assertFalse(a.WS_NAME.fullmatch(n), n)
    def test_the_scope_unit_name_is_plain_ascii(self):
        u = [x for x in a.cpu_prefix("O'Brien 区", {"PATH": os.environ["PATH"]}) if x.startswith("--unit=")]
        for x in u: self.assertRegex(x, r"^--unit=cs-staff-[A-Za-z0-9_-]+$")
    def test_collector_reads_a_session_name_with_blanks(self):
        self.assertEqual(C.pane_rows("0 %3 42 O'Brien lab two|my window | x\n1 %4 43 a|bash"),
                         [["O'Brien lab two", "0", "%3", "42", "my window | x"], ["a", "1", "%4", "43", "bash"]])

@unittest.skipUnless(W.shutil.which("tmux"), "tmux not installed")
class Names(W.Wake):
    def put(self, tool, body):
        p = os.path.join(self.root, "_beacons", "bin", tool)
        with open(p, "w") as f: f.write(body)
        os.chmod(p, 0o755)
    def at(self, name):
        """the workspace under this folder name"""
        r = os.path.join(self.tmp.name, "w", name); os.makedirs(os.path.dirname(r), exist_ok=True); os.rename(self.root, r); self.root = r; self.put("boot-report", GATE)
    def end(self):                       # the inherited one splits at blanks
        for n in self.sessions(): self.tm("kill-session", "-t", "=" + n)
    def sessions(self): return self.tm("ls", "-F", "#{session_name}").stdout.splitlines()

    def test_controller_is_resumed_whatever_its_folder_is_called(self):
        for n in GOOD:
            with self.subTest(n=n):
                self.at(n); self.controller_talk(100, None)
                r = self.go("controller", self.root); tn = n.replace(".", "_").replace(":", "_")
                self.assertEqual((r["ran"], r["mode"], r["stage"], r["tmux"], r["name"]), (True, "resume", "started", tn, n), r)
                self.assertEqual(self.sessions(), [tn]); self.assertIn("--name " + n + " --resume", self.read("FAKE_ARGS"))
                self.assertEqual(shlex.split(r["attach"])[-1], tn)
                self.assertEqual(self.tm("display-message", "-p", "-t", "=" + tn + ":", "#{pane_current_path}").stdout.strip(), os.path.realpath(self.root))
                self.end()

    def test_a_dangerous_name_is_refused_with_a_reason_and_a_command(self):
        for n in [x for x in BAD if x]:
            with self.subTest(n=n):
                self.at(n); self.controller_talk(100, None)
                r = self.go("controller", self.root)
                self.assertFalse(r["ran"], r); self.assertIn("nothing was started", r["reason"]); self.assertEqual(self.sessions(), [])
                w = shlex.split(r["cmd"])                                    # one cd, one tmux call: the name is one quoted word
                self.assertEqual(w[:3], ["cd", self.root, "&&"], w); self.assertEqual(w[-2:], ["--resume", "c0ffee00-ctl"])
                self.assertRegex(w[w.index("-s") + 1], r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
                self.assertFalse([f for _, _, fs in os.walk(self.tmp.name) for f in fs if "PWNED" in f])

    def test_a_folder_path_with_a_tmux_format_in_it_runs_nothing(self):
        r0 = os.path.join(self.tmp.name, "w", "p#(touch PWNED)", "ws"); os.makedirs(os.path.dirname(r0)); os.rename(self.root, r0); self.root = r0
        self.controller_talk(100, None); r = self.go("controller", self.root); self.assertEqual(r["stage"], "started", r)
        self.assertEqual(self.tm("display-message", "-p", "-t", "=ws-reg:", "#{pane_current_path}").stdout.strip(), os.path.realpath(r0))
        self.assertFalse([f for _, _, fs in os.walk(self.tmp.name) for f in fs if "PWNED" in f])

    def test_the_command_by_hand_works(self):
        self.at("a;b"); self.controller_talk(100, None); r = self.go("controller", self.root); self.assertFalse(r["ran"], r)
        subprocess.run(["bash", "-c", r["cmd"].replace("new-session", "new-session -d")], env=self.env, check=True, capture_output=True)
        self.assertEqual(self.sessions(), ["a_b-controller"]); self.assertIn("--resume c0ffee00-ctl", self.read("FAKE_ARGS"))

    def test_a_taken_name_gives_the_command_that_shows_that_session(self):
        self.at("O'Brien"); self.controller_talk(100, None); self.tm("new-session", "-d", "-s", "O'Brien", "sleep 300")
        r = self.go("controller", self.root); self.assertFalse(r["ran"]); self.assertIn("exists already", r["reason"])
        self.assertEqual(shlex.split(r["cmd"])[-3:], ["attach", "-t", "=O'Brien"])

    def test_an_older_start_controller_that_refuses_the_name_is_followed_by_the_current_one(self):
        self.at("O'Brien"); self.put("start-controller", REFUSES % ("bad-name", "null"))
        cur = os.path.join(self.tmp.name, "cur"); real = a.start_tool; a.start_tool = lambda: cur; self.addCleanup(lambda: setattr(a, "start_tool", real))
        with open(cur, "w") as f: f.write(W.START)
        os.chmod(cur, 0o755)
        r = self.go("controller", self.root); self.assertEqual((r["ran"], r["stage"]), (True, "started"), r)
        self.assertEqual(len(self.read("FAKE_START").splitlines()), 2)
        with open(cur, "w") as f: f.write(REFUSES % ("bad-name", "null"))       # refused by the current one too: reason and command
        r = self.go("controller", self.root); self.assertFalse(r["ran"]); self.assertIn("folder name", r["reason"]); self.assertTrue(r["cmd"].endswith("/boot"), r)

# only this file's cases: the inherited ones run in test_wake.py
for k in [k for k in dir(W.Wake) if k.startswith("test_")]: setattr(Names, k, None)
def load_tests(loader, tests, pattern):
    s = unittest.TestSuite()
    for c in (Rule, Names): s.addTests(loader.loadTestsFromTestCase(c))
    return s
if __name__ == "__main__": unittest.main()

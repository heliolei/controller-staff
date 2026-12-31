"""#233: the board has one window host, Electron. open_window (behind /api/window) starts an Electron window whatever
the page asks for, and never Google Chrome; the Chrome app id and the host choice are gone from the server.
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, os, subprocess, sys, unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder, never the real ~/.cache/controller-staff-board
s = importlib.import_module("csb.server")

class OpenWindow(unittest.TestCase):
    def run_open(self, rc):
        runs, pops = [], []
        def fake_run(cmd, **k): runs.append(cmd); return subprocess.CompletedProcess(cmd, rc, "", "")
        class P:
            def __init__(self, cmd, **k): pops.append(cmd)
            def wait(self): return 0
        with mock.patch.object(s.subprocess, "run", fake_run), mock.patch.object(s.subprocess, "Popen", P), \
             mock.patch.object(s, "PORT", 7680, create=True):   # set by main() in a running server
            s.open_window("my ws", "w:0.%1")
        return runs, pops
    def test_starts_electron_through_a_user_unit(self):
        runs, pops = self.run_open(0)
        self.assertEqual(len(runs), 1); self.assertEqual(pops, [])
        cmd = runs[0]; el = cmd[cmd.index("--") + 1:]
        self.assertEqual(cmd[:2], ["systemd-run", "--user"])
        self.assertTrue(el[0].endswith(os.path.join("electron", "node_modules", "electron", "dist", "electron")), el)
        self.assertEqual(el[2], "http://127.0.0.1:7680/app.html#ws=my%20ws&lock=1&t=w%3A0.%251")
    def test_without_a_user_manager_a_plain_child_and_still_electron(self):
        runs, pops = self.run_open(1)
        self.assertEqual(len(pops), 1); self.assertTrue(pops[0][0].endswith("dist/electron"), pops[0])
    def test_never_chrome(self):
        for rc in (0, 1):
            runs, pops = self.run_open(rc)
            self.assertNotIn("chrome", repr(runs + pops).lower().replace("chrome-sandbox", ""))
    def test_the_chrome_host_is_gone(self):
        for name in ("APP_ID", "HOSTS", "default_host"): self.assertFalse(hasattr(s, name), name)
        self.assertEqual(list(s.open_window.__code__.co_varnames[:s.open_window.__code__.co_argcount]), ["ws", "target"])

if __name__ == "__main__": unittest.main()

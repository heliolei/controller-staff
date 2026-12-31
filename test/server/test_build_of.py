"""restart.build_of(): the build a claude process runs, and whether its binary is really gone from disk (#208).

Run: python3 -m unittest discover -s test/server -v
"""
import importlib, os, sys, tempfile, unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
r = importlib.import_module("restart")

class BuildOf(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory(); self.addCleanup(self.t.cleanup)
        self.vdir = os.path.join(self.t.name, "claude", "versions"); os.makedirs(self.vdir)

    def run_as(self, link):
        with mock.patch.object(r.os, "readlink", return_value=link): return r.build_of(1234)

    def test_running_the_file_on_disk(self):
        p = os.path.join(self.vdir, "2.1.340"); open(p, "w").close()
        self.assertEqual(self.run_as(p), ("2.1.340", False))

    def test_rewritten_in_place_is_not_deleted(self):            # #208: new inode at the same path, same build
        p = os.path.join(self.vdir, "2.1.340"); open(p, "w").close()
        self.assertEqual(self.run_as(p + " (deleted)"), ("2.1.340", False))

    def test_removed_build_is_deleted(self):                     # the old build cleaned away: the mark stays
        p = os.path.join(self.vdir, "2.1.338")
        self.assertEqual(self.run_as(p + " (deleted)"), ("2.1.338", True))

    def test_live_process_on_a_rewritten_file(self):             # the real kernel case, not a mock
        p = os.path.join(self.vdir, "2.1.999"); src = "/bin/sleep"
        if not os.path.isfile(src): self.skipTest("no /bin/sleep")
        with open(src, "rb") as f, open(p, "wb") as g: g.write(f.read())
        os.chmod(p, 0o755)
        import subprocess
        proc = subprocess.Popen([p, "30"]); self.addCleanup(proc.kill)
        tmp = p + ".new"
        with open(src, "rb") as f, open(tmp, "wb") as g: g.write(f.read())
        os.chmod(tmp, 0o755); os.replace(tmp, p)                  # what an in-place reinstall does
        self.assertTrue(os.readlink(f"/proc/{proc.pid}/exe").endswith(" (deleted)"))
        self.assertEqual(r.build_of(proc.pid), ("2.1.999", False))
        os.remove(p)
        self.assertEqual(r.build_of(proc.pid), ("2.1.999", True))

    def test_no_such_process(self):
        with mock.patch.object(r.os, "readlink", side_effect=FileNotFoundError): self.assertEqual(r.build_of(1234), (None, False))

if __name__ == "__main__": unittest.main()

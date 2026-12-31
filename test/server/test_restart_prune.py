"""restart.prune(): old restart copies are removed by the retention rule, nothing else is (#120).

Run: python3 -m unittest discover -s test/server -v
"""
import importlib, os, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
r = importlib.import_module("restart")

NOW = time.mktime(time.strptime("20261118-120000", "%Y%m%d-%H%M%S"))
def sid(i): return f"{i:08x}-1111-2222-3333-444455556666"
def stamp(days_ago): return time.strftime("%Y%m%d-%H%M%S", time.localtime(NOW - days_ago * 86400))

class Prune(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory(); self.addCleanup(self.t.cleanup); self.d = self.t.name

    def copy(self, i, days_ago, launch=True):
        k = f"{sid(i)}.{stamp(days_ago)}"
        open(os.path.join(self.d, f"{k}.jsonl"), "w").write("x" * 10)
        if launch: open(os.path.join(self.d, f"launch-{k}.sh"), "w").write("y")
        return k

    def left(self): return sorted(os.listdir(self.d))

    def test_over_the_limit_only_the_oldest_go(self):
        ks = [self.copy(i, 30 + i) for i in range(13)]            # all older than 7 days; 0 is the newest
        gone = r.prune(self.d, keep=10, days=7, now=NOW)
        self.assertEqual(len(gone), 6)                             # 3 restarts × (jsonl + launch)
        for k in ks[:10]: self.assertIn(f"{k}.jsonl", self.left()); self.assertIn(f"launch-{k}.sh", self.left())
        for k in ks[10:]: self.assertNotIn(f"{k}.jsonl", self.left()); self.assertNotIn(f"launch-{k}.sh", self.left())

    def test_within_the_limit_nothing_goes(self):
        for i in range(10): self.copy(i, 100 + i)
        self.assertEqual(r.prune(self.d, keep=10, days=7, now=NOW), [])
        self.assertEqual(len(self.left()), 20)

    def test_recent_days_kept_beyond_the_count(self):           # union: 15 restarts in the last week all stay
        for i in range(15): self.copy(i, i * 0.4)
        old = self.copy(99, 8)
        r.prune(self.d, keep=10, days=7, now=NOW)
        self.assertEqual(len(self.left()), 30)
        self.assertNotIn(f"{old}.jsonl", self.left())

    def test_missing_or_empty_folder(self):
        self.assertEqual(r.prune(os.path.join(self.d, "nope"), now=NOW), [])
        self.assertEqual(r.prune(self.d, now=NOW), [])

    def test_other_entries_untouched(self):
        for i in range(12): self.copy(i, 30 + i, launch=(i % 2 == 0))
        os.makedirs(os.path.join(self.d, "jobs")); open(os.path.join(self.d, "jobs", "1-2.json"), "w").write("{}")
        others = ["restart.lock", "notes.txt", f"{sid(1)}.jsonl", f"{sid(1)}.20200101-000000.jsonl.bak",
                  f"launch-{sid(1)}.sh", "launch-notauuid.20200101-000000.sh"]
        for n in others: open(os.path.join(self.d, n), "w").write("z")
        os.makedirs(os.path.join(self.d, f"{sid(77)}.20200101-000000.jsonl"))   # a folder named like a copy
        os.symlink("/etc/hostname", os.path.join(self.d, f"{sid(78)}.20200101-000000.jsonl"))
        gone = r.prune(self.d, keep=10, days=7, now=NOW)
        self.assertEqual(len(gone), 3)                             # restarts 10 (jsonl + launch) and 11 (jsonl only)
        for n in others + ["jobs", f"{sid(77)}.20200101-000000.jsonl", f"{sid(78)}.20200101-000000.jsonl"]:
            self.assertIn(n, self.left())
        self.assertTrue(os.path.exists(os.path.join(self.d, "jobs", "1-2.json")))
        self.assertTrue(all(os.path.dirname(p) == self.d for p, _ in gone))

if __name__ == "__main__": unittest.main()

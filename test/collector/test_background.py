"""Background workspaces (#170): background_of() reads _beacons/background.json (the marker) and the newest output file.
Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, json, os, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
c = importlib.import_module("csb.collector")
MARK = {"kind": "background", "output_glob": "outbox/weekly-*.md", "label": "digest"}

class Background(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.root = self.dir.name; os.makedirs(os.path.join(self.root, "_beacons"))
    def put(self, rel, text):
        p = os.path.join(self.root, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f: f.write(text)
        return p
    def mark(self, j=MARK): self.put("_beacons/background.json", j if isinstance(j, str) else json.dumps(j))

    def test_no_marker_is_an_ordinary_workspace(self):
        self.put("outbox/weekly-2026-11-25.md", "summary: x\n")
        self.assertIsNone(c.background_of(self.root)); self.assertIsNone(c.workspace_meta(self.root)["background"])

    def test_marker_without_output_says_nothing_yet(self):
        self.mark(); self.put("outbox/README.md", "summary: not an output\n")
        self.assertEqual(c.background_of(self.root), {"label": "digest", "file": None, "date": None, "summary": None})

    def test_newest_output_by_the_date_in_its_name_with_its_summary(self):
        self.mark()
        self.put("outbox/weekly-2026-11-18.md", "# w\nsummary: old one\n")
        p = self.put("outbox/weekly-2026-11-25.md", "# weekly\n\n- **summary:** 3 proposals → head\nsummary: second line ignored\n")
        os.utime(p, (time.time() - 30 * 86400,) * 2)    # an older mtime does not beat the date in the name
        self.assertEqual(c.background_of(self.root), {"label": "digest", "file": "outbox/weekly-2026-11-25.md", "date": "2026-11-25", "summary": "3 proposals → head"})

    def test_output_without_summary_gives_only_the_date(self):
        self.mark({"output_glob": "out/*.md"}); p = self.put("out/report.md", "# no summary line\nsummary of the week, no colon\n")
        os.utime(p, (time.mktime((2026, 11, 20, 12, 0, 0, 0, 0, -1)),) * 2)
        self.assertEqual(c.background_of(self.root), {"label": "output", "file": "out/report.md", "date": "2026-11-20", "summary": None})

    def test_broken_marker_still_background_other_kind_is_not(self):
        self.mark("{not json")
        self.assertEqual(c.background_of(self.root)["file"], None)
        self.assertEqual(c.errs["swallowed"].pop("background_json"), 1)   # reported, and not left for test_cache to see
        self.mark({"kind": "something-else"}); self.assertIsNone(c.background_of(self.root))

    def test_removing_the_marker_makes_it_ordinary_again(self):
        self.mark(); self.assertIsNotNone(c.workspace_meta(self.root)["background"])
        os.remove(os.path.join(self.root, "_beacons", "background.json"))
        self.assertIsNone(c.workspace_meta(self.root)["background"])

if __name__ == "__main__": unittest.main()

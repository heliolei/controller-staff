"""#231: which workspace is the head comes from the machine's ~/.config/controller-staff/head.json ("workspace"), not
from the code; board.json carries it as "head" (null when unset). Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, os, shutil, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
C = importlib.import_module("csb.collector")

class Head(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(); self.cfg0 = os.environ.get("CS_HEAD_CONFIG")
        self.cfg = os.environ["CS_HEAD_CONFIG"] = os.path.join(self.t, "head.json")
        self.err0 = {k: dict(v) if isinstance(v, dict) else v for k, v in C.errs.items()}
    def tearDown(self):
        if self.cfg0 is None: os.environ.pop("CS_HEAD_CONFIG", None)
        else: os.environ["CS_HEAD_CONFIG"] = self.cfg0
        C.errs.clear(); C.errs.update(self.err0); shutil.rmtree(self.t)
    def put(self, txt):
        with open(self.cfg, "w", encoding="utf-8") as f: f.write(txt)

    def test_no_file_is_null_and_not_an_error(self):
        self.assertIsNone(C.head_ws()); self.assertNotIn("head.cfg", C.errs["swallowed"])
    def test_workspace_from_the_file(self):
        self.put('{"workspace": " hub "}'); self.assertEqual(C.head_ws(), "hub")
    def test_missing_blank_or_wrong_type_is_null(self):
        for txt in ('{}', '{"workspace": ""}', '{"workspace": 3}', '["hub"]'):
            self.put(txt); self.assertIsNone(C.head_ws(), txt)
    def test_bad_json_is_null_and_reported(self):
        self.put("not json"); self.assertIsNone(C.head_ws()); self.assertEqual(C.errs["swallowed"].get("head.cfg"), 1)

if __name__ == "__main__":
    unittest.main()

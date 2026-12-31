"""Workspace name on the board = the skill's regname (#107), basename when regname is missing.
Run: python3 -m unittest discover -s test/collector -v
"""
import ast, json, os, subprocess, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "..", "csb", "collector.py")
REGNAME = os.path.expanduser("~/.claude/skills/controller-staff/reference/bin/regname")

def load(regname_path):
    with open(SRC, encoding="utf-8") as f: tree = ast.parse(f.read())
    fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "regname")
    skipped = []
    ns = {"os": os, "subprocess": subprocess, "REGNAME": regname_path,
          "swallowed": lambda site, e, quiet=False, what=None: skipped.append(site)}
    exec(compile(ast.Module([fn], []), SRC, "exec"), ns)
    return ns["regname"], skipped

class Regname(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(HERE, "regname-v5.json"), encoding="utf-8") as f: self.cases = json.load(f)["cases"]
        self.ws = tempfile.mkdtemp()
        os.environ["REGNAME_WORKSPACE"] = self.ws
        os.environ["REGNAME_PROJECTS"] = "dev-tools"      # its built-in project list is the machine's own

    def tearDown(self):
        for k in ("REGNAME_WORKSPACE", "REGNAME_PROJECTS"): os.environ.pop(k, None)

    @unittest.skipUnless(os.access(REGNAME, os.X_OK), "skill regname not installed")
    def test_names(self):
        regname, skipped = load(REGNAME)
        for c in self.cases:
            self.assertEqual(regname(c["root"].replace("WS", self.ws, 1)), c["expected"], c["root"])
        self.assertEqual(skipped, [])

    def test_missing_regname_gives_basename(self):
        regname, skipped = load(os.path.join(self.ws, "no-such-regname"))
        self.assertEqual(regname(self.ws + "/dev-tools/web/web-app"), "web-app")
        self.assertEqual(skipped, ["regname"])

class ShellAndProject(unittest.TestCase):
    """#109: the workspace entry carries shell (root's basename) and project (prefix of a v5 name), as the collector computes them."""
    def split(self, key, root):
        shell = os.path.basename(root); project = key[:-len(shell)-1] if key != shell and key.endswith("-" + shell) else None
        return shell, project

    def test_v5_name_splits(self):
        self.assertEqual(self.split("acme-web-app", "/w/acme/code/web-app"), ("web-app", "acme"))
        self.assertEqual(self.split("dev-tools-controller-staff-board", "/w/dev-tools/code/controller-staff-board"), ("controller-staff-board", "dev-tools"))

    def test_plain_name_has_no_project(self):
        self.assertEqual(self.split("controller-staff", "/h/controller-staff"), ("controller-staff", None))
        self.assertEqual(self.split("data-pipeline", "/mnt/data/projects/code/data-pipeline"), ("data-pipeline", None))

    def test_collector_source_matches(self):
        with open(SRC, encoding="utf-8") as f: src = f.read()
        self.assertIn('project=key[:-len(shell)-1] if key!=shell and key.endswith("-"+shell) else None', src)

if __name__ == "__main__":
    unittest.main()

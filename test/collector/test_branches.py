"""Branch lines (#161): workspace_meta() reads every beacon's "## branches" entries (written by the skill's branch-line)
and branched_from() reads a line's parent from its own beacon, then from its work order.
Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
c = importlib.import_module("csb.collector")
FW = "："   # the full-width colon branch-line writes

class Branches(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.b = os.path.join(self.dir.name, "_beacons"); os.makedirs(self.b)
    def put(self, rel, text):
        p = os.path.join(self.b, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f: f.write(text)

    def test_open_and_closed_entries_of_every_beacon(self):
        self.put("controller.md", f"# c\n## pending_rulings\n- 11-17 · not a branch\n## branches(note)\n\n- 2026-11-17 · 岔出 ctl-pricing · 父线停在{FW}ordering the B190 review\n")
        self.put("research/beacon.md", "## inbox\n- 2026-11-17 · 岔出 nothing · 父线停在:wrong section\n## branches\n"
                 f"- 2026-11-16 · 岔出 research-mac-vm · 父线停在{FW}screenshots of sample 2 wait for you · 已收 2026-11-17 · 结论{FW}UTM for daily use; table in references/mac-vm.md\n"
                 "- 2026-11-17 · 岔出 research-oss · 父线停在:half of the licence table\nfree text, no entry\n- 11-17 · short date, no entry\n## completed\n")
        got = c.workspace_meta(self.dir.name)["branches"]
        self.assertEqual(got, [
            {"parent": "controller", "role": "ctl-pricing", "date": "2026-11-17", "stopped": "ordering the B190 review", "closed": None, "result": None},
            {"parent": "research", "role": "research-mac-vm", "date": "2026-11-16", "stopped": "screenshots of sample 2 wait for you",
             "closed": "2026-11-17", "result": "UTM for daily use; table in references/mac-vm.md"},
            {"parent": "research", "role": "research-oss", "date": "2026-11-17", "stopped": "half of the licence table", "closed": None, "result": None}])

    def test_a_stopped_sentence_may_hold_the_separator(self):
        self.put("fix1/beacon.md", f"## branches\n- 2026-11-17 · 岔出 fix1-x · 父线停在{FW}a · b · c · 已收 2026-11-18 · 结论{FW}d · e\n")
        b = c.branches_of(self.dir.name)[0]
        self.assertEqual([b["stopped"], b["closed"], b["result"]], ["a · b · c", "2026-11-18", "d · e"])

    def test_no_section_no_file_archive_and_story_give_nothing(self):
        self.put("fix1/beacon.md", "## inbox\n- x\n")
        self.put("archive/beacon.md", f"## branches\n- 2026-11-17 · 岔出 a-b · 父线停在{FW}x\n")
        self.put("story/beacon.md", f"## branches\n- 2026-11-17 · 岔出 a-c · 父线停在{FW}x\n")
        self.assertEqual(c.workspace_meta(self.dir.name)["branches"], [])

    def test_parent_from_the_beacon_then_the_work_order(self):
        self.put("research-mac-vm/beacon.md", "## 身份\n\n- 岔自: `research` · 2026-11-17 · 话题:mac-vm\n- role: `research-mac-vm`\n")
        self.put("research-mac-vm/assignment.md", "- **岔自**: other\n")
        self.put("fix1-x/assignment.md", "- **state**: assigned\n- **岔自**: fix1\n")
        self.put("fix1/beacon.md", "## 身份\n- role: `fix1`, 岔自 is only mentioned here\n")
        self.assertEqual([c.branched_from(self.dir.name, r) for r in ("research-mac-vm", "fix1-x", "fix1", "nosuch")], ["research", "fix1", None, None])

    def test_role_from_roles_tsv_when_the_folder_is_not_named_after_it(self):
        """#191: a line in theory/solver_algorithm is role algo (roles.tsv), so its branch (岔自: algo) finds it"""
        r = self.dir.name
        self.put("roles.tsv", "# most specific first\n"
                 f"algo\t{r}/theory/solver_algorithm\ntheory\t{r}/theory\nrel\tlit/x\nalgo-c\t{r}/algo-c\ncontroller\t{r}\n")
        self.put("algo-c/beacon.md", "## 身份\n- 岔自: `algo` · 2026-11-24\n")
        got = {rel: c.role_of(rel, r) for rel in ("theory/solver_algorithm", "theory/solver_algorithm/sub",
                                                    "theory", "theory/other", "lit/x", "algo-c", "_lines/fix1", ".")}
        self.assertEqual(got, {"theory/solver_algorithm": "algo", "theory/solver_algorithm/sub": "algo",
                               "theory": "theory", "theory/other": "theory", "lit/x": "rel", "algo-c": "algo-c",
                               "_lines/fix1": "fix1", ".": "controller"})
        self.assertEqual(c.branched_from(r, c.role_of("algo-c", r)), "algo")

    def test_a_parent_folder_listed_first_does_not_swallow_its_child(self):
        r = self.dir.name
        self.put("roles.tsv", f"controller\t{r}\ntheory\t{r}/theory\nalgo\t{r}/theory/algo_dir\n")
        self.assertEqual([c.role_of(x, r) for x in ("theory/algo_dir", "theory", "elsewhere")], ["algo", "theory", "elsewhere"])

if __name__ == "__main__": unittest.main()

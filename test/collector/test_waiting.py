"""What waits for the user, per line (#156): workspace_meta() reads pending_rulings from controller.md and from every
line's own beacon.md, and says whose each item is. `pending` (the Overview table) stays the controller's list.
Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
c = importlib.import_module("csb.collector")

class Waiting(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.b = os.path.join(self.dir.name, "_beacons"); os.makedirs(self.b)
    def put(self, rel, text):
        p = os.path.join(self.b, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f: f.write(text)
    def meta(self): return c.workspace_meta(self.dir.name)

    def test_controller_and_line_items_carry_their_role(self):
        self.put("controller.md", "# c\n## pending_rulings (notes)\n- 11-14 · delete the old repo? Suggest: delete\ntext, no item\n- 11-13 · rename?\n## standing_orders\n- not this\n")
        self.put("fix1/beacon.md", "## duty\n- not this\n## pending_rulings\n\n- 11-12 · ship **v2**?\n## inbox\n- nor this\n")
        m = self.meta()
        self.assertEqual(m["pending"], ["11-14 · delete the old repo? Suggest: delete", "11-13 · rename?"])
        self.assertEqual(m["waiting"], [{"role": "controller", "text": "11-14 · delete the old repo? Suggest: delete"},
                                        {"role": "controller", "text": "11-13 · rename?"}, {"role": "fix1", "text": "11-12 · ship **v2**?"}])

    def test_a_templates_example_line_is_no_item(self):
        """a workspace just created by promote: controller.md and a line's beacon still carry the template's example"""
        self.put("controller.md", "## pending_rulings\n- <MM-DD> · <问题>?建议:<≤12 字>(问题一句话 ≤24 字;…)\n- <MM-DD> · <一句话问题,≤24 字>\n## inbox\n")
        self.put("fix1/beacon.md", "## pending_rulings\n- <MM-DD> · <question>? Suggest: <X>\n- 11-14 · is <b> allowed in titles? Suggest: no\n## inbox\n")
        m = self.meta()
        self.assertEqual(m["pending"], []); self.assertEqual(m["waiting"], [{"role": "fix1", "text": "11-14 · is <b> allowed in titles? Suggest: no"}])
    def test_empty_sections_and_placeholders_give_nothing(self):
        self.put("controller.md", "## pending_rulings\n\n## inbox\n")
        self.put("fix1/beacon.md", "## pending_rulings\n- (无)\n- none\n- —\n## inbox\n")
        self.put("monitor/beacon.md", "## duty\n- no such section here\n")
        self.assertEqual(self.meta()["waiting"], [])

    def test_a_placeholder_that_explains_itself_is_no_item(self):
        """#166: '(空;… 已归 …)' / '无(09-14 结案)。' say the list is empty and why; a question that opens with 无/空 still counts"""
        self.put("controller.md", "## pending_rulings\n- 无 (总控侧暂无)\n- 11-14 · 无网格法要不要试?建议:不\n## inbox\n")
        self.put("work1/beacon.md", "## pending_rulings\n- (空;R15 / org 名已归 rounds/HANDBOOK.md §5「发布前待定」,总控 11-05 挪)\n## inbox\n")
        self.put("pilot/beacon.md", "## pending_rulings\n- 无(09-14 结案)。\n- none — closed\n- 空间步长取多少?\n## inbox\n")
        m = self.meta()
        self.assertEqual(m["pending"], ["11-14 · 无网格法要不要试?建议:不"])
        self.assertEqual(m["waiting"], [{"role": "controller", "text": "11-14 · 无网格法要不要试?建议:不"},
                                        {"role": "pilot", "text": "空间步长取多少?"}])

    def test_a_pointer_line_is_no_item_but_an_item_that_points_still_is(self):
        """#166: '全部条目 → archive/…' only says where items went; a dated item or a question ending '→ archive/…' counts"""
        self.put("fix1/beacon.md", "## pending_rulings\n- 全部条目 → archive/pending-2026-10.md\n- older ones -> `../archive/x.md`\n"
                 "- 09-14 · #191 next batch —— 卷宗 #191 → archive/standing-2026-10.md\n- keep the parked naming? → archive/p.md\n## inbox\n")
        self.assertEqual([w["text"] for w in self.meta()["waiting"]],
                         ["09-14 · #191 next batch —— 卷宗 #191 → archive/standing-2026-10.md", "keep the parked naming? → archive/p.md"])

    def test_old_format_items_without_the_dot_still_count(self):
        """lines written before the '- MM-DD · question' rule: a date with no '·', '⏳Nd' ahead, or a bare '搁置…' line"""
        self.put("study/beacon.md", "## pending_rulings\n- 10-02 Wu 2014 film thickness contradicts itself; which one\n"
                 "- ⏳16d 10-09 · LICENSE 用哪个 —— README\n- 搁置(11-18,未裁):驱动公共文件命名重议 → `work2/parked.md`\n## inbox\n")
        self.assertEqual(len(self.meta()["waiting"]), 3)

    def test_no_beacon_files_at_all(self):
        m = self.meta()
        self.assertEqual((m["pending"], m["waiting"]), ([], []))

    def test_json_beacon_of_an_older_instance_still_counts(self):
        self.put("controller.json", json.dumps({"pending_rulings": ["old one"], "pending_rulings_2": "old two"}))
        m = self.meta()
        self.assertEqual(m["pending"], ["old one", "old two"])
        self.assertEqual(m["waiting"], [{"role": "controller", "text": "old one"}, {"role": "controller", "text": "old two"}])

    def test_archive_and_story_directories_are_not_lines(self):
        self.put("archive/beacon.md", "## pending_rulings\n- 10-01 · an archived item\n")
        self.put("story/beacon.md", "## pending_rulings\n- 10-01 · not a line\n")
        self.assertEqual(self.meta()["waiting"], [])

if __name__ == "__main__":
    unittest.main()

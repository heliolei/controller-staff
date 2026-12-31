"""#207: "Quote into prompt" for a plain drag. Claude Code's own selection is copied with `tmux load-buffer -w -`; the
board takes tmux's newest buffer as the selection only when it is recent and still on the pane's screen.
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder
s = importlib.import_module("csb.server")

SCREEN = """● 另外，终端里按住 Shift 选中文字后右键「Quote into
  prompt」是 fix1 做的（#207，v0.1.178），也还没推送。

  │ 名称 │ 值 │
"""

class FreshSelection(unittest.TestCase):
    def test_recent_and_on_screen_counts_with_its_lines_wrapped_differently(self):
        t = "另外，终端里按住 Shift 选中文字后右键「Quote into prompt」是 fix1 做的（#207，v0.1.178），也还没推送。"
        self.assertEqual(s.fresh_selection((1000, t), SCREEN, 1005), t)
        self.assertEqual(s.fresh_selection((1000, "│ 名称 │ 值 │\n"), SCREEN, 1000), "│ 名称 │ 值 │\n")

    def test_an_old_buffer_is_never_taken(self):
        self.assertEqual(s.fresh_selection((1000, "也还没推送"), SCREEN, 1000 + s.SEL_AGE + 1), "")
        self.assertEqual(s.fresh_selection((1000, "也还没推送"), SCREEN, 990), "")   # from the future: clock moved

    def test_text_not_on_this_screen_is_not_taken(self):
        self.assertEqual(s.fresh_selection((1000, "copied in another pane"), SCREEN, 1001), "")
        self.assertEqual(s.fresh_selection((1000, "也还没推送"), "", 1001), "")

    def test_nothing_blank_or_too_long(self):
        self.assertEqual(s.fresh_selection(None, SCREEN, 1000), "")
        self.assertEqual(s.fresh_selection((1000, "  \n"), SCREEN, 1000), "")
        self.assertEqual(s.fresh_selection((1000, "x" * (s.SEL_MAX + 1)), "x" * (s.SEL_MAX + 1), 1000), "")

if __name__ == "__main__": unittest.main()

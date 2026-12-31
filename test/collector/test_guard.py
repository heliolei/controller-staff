"""#216: a round must never make a live line vanish from board.json: a round on another tmux socket does not overwrite
the main loop's board.json, and a line not listed for a round while its process runs is carried over (at most 3 rounds).
Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
C = importlib.import_module("csb.collector")

def line(role, pid, **o): return {"role": role, "pid": pid, "name": role, "target": f"{role}:1.%{pid}", "status": "busy", **o}
def board(*lines, key="W"): return {"workspaces": {key: {"root": "/w", "shell": "w", "lines": list(lines), "pending": [], "waiting": [], "handoff": None}}}

class Socket(unittest.TestCase):
    def setUp(self): self.env = os.environ.pop("CSB_SOCKET_SWITCH", None)
    def tearDown(self):
        if self.env is not None: os.environ["CSB_SOCKET_SWITCH"] = self.env
    def test_round_on_another_socket_does_not_overwrite_a_fresh_board(self):
        cur = {"tmux_socket": "/tmp/tmux-1000/default"}
        self.assertTrue(C.foreign_round(cur, 1000, now=1030, sock="/tmp/tmux-1000/tb264a"))
    def test_same_socket_old_board_or_no_stamp_is_written(self):
        self.assertFalse(C.foreign_round({"tmux_socket": "/s/default"}, 1000, now=1030, sock="/s/default"))
        self.assertFalse(C.foreign_round({"tmux_socket": "/s/default"}, 1000, now=1000 + C.SOCKET_HOLD + 1, sock="/s/other"))
        self.assertFalse(C.foreign_round({}, 1000, now=1030, sock="/s/other"))     # board.json from before #216
        self.assertFalse(C.foreign_round(None, None, sock="/s/other"))
    def test_switch_override(self):
        os.environ["CSB_SOCKET_SWITCH"] = "1"
        self.assertFalse(C.foreign_round({"tmux_socket": "/s/default"}, 1000, now=1030, sock="/s/other"))

class Carry(unittest.TestCase):
    def test_a_line_missing_for_one_round_with_its_process_running_stays(self):
        ws = board(line("controller", 10))["workspaces"]
        got = C.carry_lines(ws, board(line("controller", 10), line("fix2", 20)), alive=lambda p: True)
        self.assertEqual(got, [("W", "fix2", 20)])
        l = [x for x in ws["W"]["lines"] if x["role"] == "fix2"][0]
        self.assertEqual((l["target"], l["status"], l["carried"]), ("fix2:1.%20", "busy", 1))
    def test_a_line_whose_process_ended_is_not_carried(self):
        ws = board()["workspaces"]
        self.assertEqual(C.carry_lines(ws, board(line("fix2", 20)), alive=lambda p: False), [])
        self.assertEqual(ws["W"]["lines"], [])
    def test_carried_at_most_three_rounds(self):
        ws = board()["workspaces"]
        self.assertEqual(C.carry_lines(ws, board(line("fix2", 20, carried=3)), alive=lambda p: True), [])
    def test_a_whole_workspace_missing_comes_back_without_its_asleep_or_closed(self):
        prev = board(line("fix2", 20)); prev["workspaces"]["W"]["closed"] = [{"role": "x"}]
        ws = {}
        C.carry_lines(ws, prev, alive=lambda p: True)
        self.assertEqual([l["role"] for l in ws["W"]["lines"]], ["fix2"]); self.assertNotIn("closed", ws["W"])
    def test_carried_role_is_live_so_it_is_not_closed(self):
        ws = board()["workspaces"]
        C.carry_lines(ws, board(line("fix2", 20)), alive=lambda p: True)
        self.assertIn("fix2", {l["role"] for l in ws["W"]["lines"]})   # add_asleep takes live roles from lines
    def test_pid_listed_elsewhere_is_not_doubled(self):
        ws = board(line("fix2", 20), key="V")["workspaces"]
        self.assertEqual(C.carry_lines(ws, board(line("fix2", 20)), alive=lambda p: True), [])

if __name__ == "__main__": unittest.main()

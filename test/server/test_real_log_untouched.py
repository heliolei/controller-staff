"""#169 guard: the whole server suite, run in a child process, leaves the real audit log unchanged (size and mtime;
a missing log must stay missing). The child gets no CSB_LOG_DIR, so the isolation has to come from the tests
themselves (test/server/isolate.py). A click on the live board during the ~5 s run would also change the log.
Run: python3 -m unittest discover -s test/server -v
"""
import os, subprocess, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REAL = os.path.expanduser("~/.cache/controller-staff-board/actions.log")
INNER = "CSB_REAL_LOG_GUARD_INNER"

def stamp(p):
    try:
        st = os.stat(p); return (st.st_size, st.st_mtime_ns)
    except FileNotFoundError:
        return None

@unittest.skipIf(os.environ.get(INNER), "inside the guard's own child run")
class RealLogUntouched(unittest.TestCase):
    def test_server_suite_leaves_the_real_actions_log_alone(self):
        env = {k: v for k, v in os.environ.items() if k != "CSB_LOG_DIR"}; env[INNER] = "1"
        before = stamp(REAL)
        r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", HERE], env=env,
                           capture_output=True, text=True, timeout=300)
        after = stamp(REAL)
        self.assertEqual(r.returncode, 0, r.stderr[-2000:])
        self.assertEqual(before, after, f"{REAL} changed during the server suite: {before} -> {after}")

if __name__ == "__main__":
    unittest.main()

"""#169: import this before csb.server. server.py opens its logs (actions.log, server-errors.log) in CSB_LOG_DIR at
import time, falling back to the real ~/.cache/controller-staff-board; tests must never write there. Always overrides
CSB_LOG_DIR (an inherited value could be the real folder) with a fresh temp folder, removed when the run exits.
"""
import atexit, os, shutil, tempfile

LOG_DIR = tempfile.mkdtemp(prefix="csb-test-log-")
os.environ["CSB_LOG_DIR"] = LOG_DIR
os.environ["CSB_STARS"] = os.path.join(LOG_DIR, "stars.json")   # #190: the outline's stars, never the real state folder
atexit.register(shutil.rmtree, LOG_DIR, True)

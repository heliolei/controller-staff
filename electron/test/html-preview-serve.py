"""The server side of html-preview.sh: csb/server.py's own handler over a made-up board, every request written down."""
import json, os, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
repo, out, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
sys.path[:0] = [repo, os.path.join(repo, "csb")]
import csb.server as s
line = {"role": "controller", "name": "controller", "pid": 101, "target": "demo:1.%901", "cwd": ".", "sid": "", "waiting": [], "branches": [], "state": "idle"}
b = {"ts": 0, "workspaces": {"demo-ws": {"root": os.path.join(out, "ws"), "tmux": "demo-ws", "shell": "demo-ws", "project": None, "lines": [line], "pending": [],
     "waiting": [], "branches": [], "handoff": {}, "background": None, "asleep": [], "closed": []}}}
s.board = lambda: b; s.PORT = port
HEALTH = {"up": True, "sessions": 1, "outage": None, "recent_errors": 0, "last_error": None, "ever_seen": True, "live": None}
OPEN = os.environ.get("NOGUARD") == "1"   # the control: no CSP and allow-same-origin, so the traps must spring
if OPEN: s.preview_csp = lambda base: "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:"
lock = threading.Lock()
def note(srv, h):
    with lock, open(os.path.join(out, "requests.jsonl"), "a") as f:
        f.write(json.dumps({"srv": srv, "m": h.command, "path": h.path, "origin": h.headers.get("Origin"), "site": h.headers.get("Sec-Fetch-Site"), "dest": h.headers.get("Sec-Fetch-Dest"), "up": h.headers.get("Upgrade")}) + "\n")
class H(s.H):
    def do_GET(self):
        note("board", self)
        if self.path.split("?")[0] == "/board.json": return self.reply(200, b)
        if self.path.split("?")[0] == "/api/health": return self.reply(200, HEALTH)
        if OPEN and self.path.startswith("/web/dist/static/index-") and self.path.endswith(".js"):
            with open(os.path.join(repo, self.path[1:]), "rb") as f: d = f.read()
            d = d.replace(b"allow-scripts", b"allow-scripts allow-same-origin")
            self.send_response(200); self.send_header("Content-Type", "text/javascript"); self.send_header("Content-Length", str(len(d))); self.end_headers(); return self.wfile.write(d)
        super().do_GET()
    def do_POST(self): note("board", self); super().do_POST()
class T(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        note("ttyd", self); self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Length", "4"); self.end_headers(); self.wfile.write(b"term")
    do_POST = do_GET
threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", port + 1), T).serve_forever, daemon=True).start()
srv = ThreadingHTTPServer(("127.0.0.1", port), H)
s.ACT_TOKEN = s.actions.new_token(s.VIEW_DIR, port); s.HOST_TOKEN = s.actions.new_token(s.VIEW_DIR, port, "host-token")
srv.serve_forever()

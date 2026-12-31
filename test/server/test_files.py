"""The Files panel (#204): GET /api/ls lists one level of a session's directory or the workspace root, read only, and
POST /api/opendir with a path shows one of its folders in the file manager. Nothing outside the base is ever reached.
Run: python3 -m unittest discover -s test/server -v
"""
import http.client, importlib, json, os, sys, tempfile, threading, unittest
from urllib.parse import urlencode

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169: logs go to a temp folder
s = importlib.import_module("csb.server")

def touch(p, data=b"x"):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as f: f.write(data)

class Files(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        top = os.path.realpath(self.dir.name)
        self.root = os.path.join(top, "ws"); self.out = os.path.join(top, "outside")
        touch(os.path.join(self.root, "README.md"), b"hello")
        touch(os.path.join(self.root, "notes", "a.md")); touch(os.path.join(self.root, ".git", "HEAD"))
        touch(os.path.join(self.root, "_lines", "fix1", "report.md"), b"12345")
        os.makedirs(os.path.join(self.root, "_lines", "empty"))
        touch(os.path.join(self.out, "secret.txt"))
        os.symlink(self.out, os.path.join(self.root, "_lines", "fix1", "escape"))          # a folder link out of the base
        os.symlink(os.path.join(self.out, "secret.txt"), os.path.join(self.root, "notes", "leak.txt"))
        os.symlink(os.path.join(self.root, "notes"), os.path.join(self.root, "_lines", "fix1", "notes-link"))   # out of the line's cwd, into the root
        self.srv = s.ThreadingHTTPServer(("127.0.0.1", 0), s.H); self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close); self.addCleanup(self.srv.shutdown)
        b = {"workspaces": {"w": {"root": self.root, "lines": [{"pid": 42, "cwd": "_lines/fix1", "target": "w:1.%1"}, {"pid": 43, "cwd": ".", "target": "w:1.%2"}]},
                            "other": {"root": "", "other": True, "lines": [{"pid": 50, "cwd": os.path.join(self.root, "notes"), "target": "o:1.%3"}]}}}
        opened = self.opened = []
        for name, value in (("PORT", self.port), ("board", lambda: b), ("open_path", lambda p: opened.append(p) or p)):
            had = hasattr(s, name); old = getattr(s, name, None)
            self.addCleanup((lambda n, h, o: setattr(s, n, o) if h else delattr(s, n)), name, had, old); setattr(s, name, value)
        self.origin = f"http://127.0.0.1:{self.port}"
    def ls(self, headers=None, **q):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10); self.addCleanup(c.close)
        c.request("GET", "/api/ls?" + urlencode(q), headers={"Sec-Fetch-Site": "same-origin"} if headers is None else headers)
        r = c.getresponse(); return r.status, json.loads(r.read() or b"{}")
    def names(self, **q):
        st, r = self.ls(**q); self.assertEqual(st, 200, r); return {e["n"]: e for e in r["entries"]}
    def post(self, body, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10); self.addCleanup(c.close)
        c.request("POST", "/api/opendir", json.dumps(body), {"Content-Type": "application/json", "Origin": self.origin, **headers})
        r = c.getresponse(); return r.status, json.loads(r.read() or b"{}")

    def test_a_session_lists_its_own_directory_one_level(self):
        st, r = self.ls(ws="w", pid="42")
        self.assertEqual((st, r["dir"], r["truncated"]), (200, os.path.join(self.root, "_lines", "fix1"), False))
        e = {x["n"]: x for x in r["entries"]}
        self.assertEqual(set(e), {"report.md", "escape", "notes-link"})
        self.assertEqual((e["report.md"]["d"], e["report.md"]["s"], e["report.md"]["l"]), (False, 5, False))
        self.assertIsInstance(e["report.md"]["m"], int)
        self.assertNotIn("content", json.dumps(r))
    def test_the_root_and_a_subfolder_of_it(self):
        e = self.names(ws="w", root="1")
        self.assertEqual(set(e), {"README.md", "notes", "_lines"}); self.assertTrue(e["notes"]["d"]); self.assertEqual(e["notes"]["s"], 0)
        self.assertEqual(set(self.names(ws="w", root="1", path="_lines")), {"fix1", "empty"})   # one level: fix1's files are not here
        self.assertEqual(self.names(ws="w", root="1", path="_lines/empty"), {})
        self.assertEqual(set(self.names(ws="w", pid="43", path="notes")), {"a.md", "leak.txt"})   # the controller: cwd "." = the root
    def test_an_outside_session_has_its_absolute_cwd_and_no_root(self):
        self.assertEqual(set(self.names(ws="other", pid="50")), {"a.md", "leak.txt"})
        self.assertEqual(self.ls(ws="other", root="1"), (404, {"error": "this workspace has no root directory"}))
    def test_hidden_entries_are_never_listed_or_entered(self):
        self.assertNotIn(".git", self.names(ws="w", root="1"))
        for p in (".git", ".git/", "notes/../.git", "./notes"):
            self.assertEqual(self.ls(ws="w", root="1", path=p), (403, {"error": "outside this directory"}), p)
    def test_a_path_out_of_the_base_is_refused(self):
        for p in ("..", "../..", "notes/../..", "/etc", "/", "_lines/../../outside", "a\0b"):
            self.assertEqual(self.ls(ws="w", root="1", path=p)[0], 403, repr(p))
        for p in ("..", "../notes", "../../outside"):   # a session never climbs to the root either
            self.assertEqual(self.ls(ws="w", pid="42", path=p)[0], 403, p)
        self.assertEqual(self.ls(ws="w", root="1", path="x" * 1100)[0], 403)
    def test_a_symlink_escape_is_refused(self):
        e = self.names(ws="w", pid="42")
        self.assertEqual((e["escape"]["d"], e["escape"]["l"]), (True, True))   # listed as what it is ...
        self.assertEqual(self.ls(ws="w", pid="42", path="escape"), (403, {"error": "outside this directory"}))   # ... but not entered
        self.assertEqual(self.ls(ws="w", pid="42", path="notes-link")[0], 403)   # inside the workspace, outside the session's base
        self.assertEqual(self.ls(ws="w", root="1", path="notes/leak.txt")[0], 403)
        self.assertEqual(set(self.names(ws="w", root="1", path="_lines/fix1/notes-link")), {"a.md", "leak.txt"})   # inside the base: fine
    def test_a_base_that_is_itself_a_link_is_resolved_first(self):
        link = os.path.join(os.path.dirname(self.root), "wslink"); os.symlink(self.root, link)
        s.board()["workspaces"]["l"] = {"root": link, "lines": []}
        self.assertEqual(set(self.names(ws="l", root="1", path="notes")), {"a.md", "leak.txt"})
    def test_unknown_workspace_or_session(self):
        self.assertEqual(self.ls(ws="nope", root="1"), (404, {"error": "unknown workspace"}))
        self.assertEqual(self.ls(ws="w", pid="99"), (404, {"error": "unknown session"}))
        self.assertEqual(self.ls(ws="w"), (404, {"error": "unknown session"}))   # neither a pid nor root
        self.assertEqual(self.ls(ws="w", pid="42 "), (404, {"error": "unknown session"}))
    def test_a_file_or_a_missing_folder_is_not_listed(self):
        self.assertEqual(self.ls(ws="w", root="1", path="README.md")[0], 404)
        self.assertEqual(self.ls(ws="w", root="1", path="gone")[1]["error"], "gone")
    def test_a_large_directory_is_cut_and_says_so(self):
        big = os.path.join(self.root, "big"); os.makedirs(big)
        for i in range(30): touch(os.path.join(big, f"f{i:02}"))
        touch(os.path.join(big, ".hidden"))
        self.addCleanup(setattr, s, "LS_MAX", s.LS_MAX); s.LS_MAX = 10
        st, r = self.ls(ws="w", root="1", path="big")
        self.assertEqual((st, len(r["entries"]), r["truncated"], r["max"]), (200, 10, True, 10))
        s.LS_MAX = 30
        st, r = self.ls(ws="w", root="1", path="big")
        self.assertEqual((len(r["entries"]), r["truncated"]), (30, False))   # exactly at the cap, the hidden file not counted
    def test_only_the_boards_own_page_may_ask(self):
        self.assertEqual(self.ls(headers={}, ws="w", root="1"), (403, {"error": "bad origin"}))   # a plain curl
        self.assertEqual(self.ls(headers={"Sec-Fetch-Site": "cross-site"}, ws="w", root="1")[0], 403)
        self.assertEqual(self.ls(headers={"Origin": "http://evil.example"}, ws="w", root="1")[0], 403)
        self.assertEqual(self.ls(headers={"Origin": self.origin}, ws="w", root="1")[0], 200)
        self.assertEqual(self.ls(headers={"Sec-Fetch-Site": "same-origin", "Host": f"evil.example:{self.port}"}, ws="w", root="1")[0], 403)   # DNS rebinding
        self.assertEqual(self.ls(headers={"Sec-Fetch-Site": "same-origin", "Host": "localhost:5173"}, ws="w", root="1")[0], 200)   # the dev proxy keeps its Host
    def test_show_in_file_manager_opens_the_folder_inside_the_base(self):
        self.assertEqual(self.post({"ws": "w", "root": True, "path": "notes"}), (200, {"opened": os.path.join(self.root, "notes")}))
        self.assertEqual(self.post({"ws": "w", "root": True, "path": "notes/a.md"})[1]["opened"], os.path.join(self.root, "notes"))   # a file: its folder
        self.assertEqual(self.post({"ws": "w", "pid": 42, "path": ""})[1]["opened"], os.path.join(self.root, "_lines", "fix1"))
        for body in ({"ws": "w", "root": True, "path": ".."}, {"ws": "w", "pid": 42, "path": "escape"}, {"ws": "w", "root": True, "path": ".git"},
                     {"ws": "w", "root": True, "path": "/etc"}):
            self.assertEqual(self.post(body)[0], 403, body)
        self.assertEqual(self.post({"ws": "w", "pid": 99, "path": ""})[0], 404)
        self.assertEqual(self.post({"ws": "w", "root": True, "path": "gone"})[1]["error"], "gone")
        self.assertEqual(len(self.opened), 3)
    def test_open_directory_without_a_path_is_unchanged(self):   # #194's menu item; an unknown session is 404 as with a path (B304)
        self.assertEqual(self.post({"ws": "w", "pid": 42}), (200, {"opened": os.path.join(self.root, "_lines", "fix1")}))
        self.assertEqual(self.post({"ws": "w", "pid": 99}), (404, {"error": "unknown session"}))
        self.assertEqual(self.post({"ws": "w", "pid": 42}, Origin="http://evil.example")[0], 403)


PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 40
SVG = b'<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'

class FileView(unittest.TestCase):
    """#206: GET /api/file reads one file for a file tab, under the same rules as /api/ls, and never writes"""
    def setUp(self):
        Files.setUp(self)   # the same workspace, without running the /api/ls tests again
        n = os.path.join(self.root, "notes")
        touch(os.path.join(n, "log.md"), "# Log\n\nné $x$\n".encode())
        touch(os.path.join(n, "pic.png"), PNG); touch(os.path.join(n, "fake.png"), b"just text, not a picture\n")
        touch(os.path.join(n, "draw.svg"), SVG); touch(os.path.join(n, "page.html"), b"<html><script>alert(1)</script></html>")
        touch(os.path.join(n, "blob.bin"), b"ab\0cd"); touch(os.path.join(n, "latin.txt"), "caf\xe9".encode("latin-1"))
        touch(os.path.join(n, "pic.svg"), b"not an svg at all")
        touch(os.path.join(self.root, ".env"), b"SECRET=1")
    def get(self, headers=None, **q):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10); self.addCleanup(c.close)
        c.request("GET", "/api/file?" + urlencode(q), headers={"Sec-Fetch-Site": "same-origin"} if headers is None else headers)
        r = c.getresponse(); return r.status, {k.lower(): v for k, v in r.getheaders()}, r.read()
    def jget(self, **q):
        st, h, b = self.get(**q); self.assertEqual(h.get("x-content-type-options"), "nosniff", q); return st, json.loads(b or b"{}")

    def test_a_text_file_comes_back_with_its_facts(self):
        st, r = self.jget(ws="w", root="1", path="notes/log.md")
        self.assertEqual((st, r["kind"], r["text"], r["name"], r["s"], r["path"]), (200, "text", "# Log\n\nné $x$\n", "log.md", 15, os.path.join(self.root, "notes", "log.md")))
        self.assertIsInstance(r["m"], float)
        self.assertEqual(self.jget(ws="w", pid="42", path="report.md")[1]["text"], "12345")   # a session's own directory
        self.assertEqual(self.jget(ws="w", pid="42", path="notes-link/log.md")[0], 403)    # out of the session's base, as /api/ls
    def test_meta_is_only_the_facts(self):
        st, r = self.jget(ws="w", root="1", path="notes/log.md", meta="1")
        self.assertEqual((st, set(r)), (200, {"name", "s", "m", "path"}))
    def test_a_path_out_of_the_base_or_hidden_is_refused(self):
        for p in ("../outside/secret.txt", "/etc/passwd", ".env", ".git/HEAD", "notes/../.env", "notes/leak.txt", "_lines/fix1/escape/secret.txt", "a\0b", "x" * 1100):
            self.assertEqual(self.jget(ws="w", root="1", path=p)[0], 403, repr(p))
        self.assertEqual(self.jget(ws="w", pid="42", path="../../outside/secret.txt")[0], 403)
        self.assertEqual(self.jget(ws="nope", root="1", path="README.md")[0], 404)
        self.assertEqual(self.jget(ws="w", pid="99", path="README.md")[0], 404)
    def test_a_symlink_inside_the_base_is_followed(self):
        self.assertEqual(self.jget(ws="w", root="1", path="_lines/fix1/notes-link/log.md")[1]["kind"], "text")
    def test_missing_or_a_folder(self):
        self.assertEqual(self.jget(ws="w", root="1", path="notes/gone.md"), (404, {"error": "gone", "path": os.path.join(self.root, "notes", "gone.md")}))
        self.assertEqual(self.jget(ws="w", root="1", path="notes")[1]["error"], "not a file")
        self.assertEqual(self.jget(ws="w", root="1", path="")[1]["error"], "not a file")
    def test_kind_comes_from_the_bytes_not_the_name(self):
        k = lambda p: self.jget(ws="w", root="1", path="notes/" + p)[1]
        self.assertEqual((k("pic.png")["kind"], k("pic.png")["mime"]), ("image", "image/png"))
        self.assertNotIn("text", k("pic.png"))
        self.assertEqual(k("fake.png")["kind"], "text")          # named .png, holds text
        self.assertEqual(k("blob.bin")["kind"], "binary"); self.assertNotIn("text", k("blob.bin"))
        self.assertEqual(k("latin.txt")["kind"], "binary")        # not UTF-8
        self.assertEqual((k("draw.svg")["kind"], k("draw.svg")["mime"]), ("image", "image/svg+xml"))
        self.assertEqual(k("pic.svg")["kind"], "text")           # named .svg, not an SVG document
    def test_html_is_a_string_in_json_never_a_page(self):
        st, h, b = self.get(ws="w", root="1", path="notes/page.html")
        self.assertEqual((st, h["content-type"]), (200, "application/json; charset=utf-8"))
        self.assertEqual(json.loads(b)["kind"], "text")
        st, h, b = self.get(ws="w", root="1", path="notes/page.html", raw="1")
        self.assertEqual((st, h["content-type"]), (415, "application/json; charset=utf-8"))
        self.assertNotIn(b"<script", b)
    def test_raw_image_bytes_with_nosniff_and_svg_sandboxed(self):
        st, h, b = self.get(ws="w", root="1", path="notes/pic.png", raw="1")
        self.assertEqual((st, h["content-type"], h["x-content-type-options"], b), (200, "image/png", "nosniff", PNG))
        st, h, b = self.get(ws="w", root="1", path="notes/draw.svg", raw="1")
        self.assertEqual((st, h["content-type"], h["x-content-type-options"]), (200, "image/svg+xml", "nosniff"))
        self.assertIn("sandbox", h["content-security-policy"]); self.assertIn("default-src 'none'", h["content-security-policy"])
        self.assertEqual(self.get(ws="w", root="1", path="notes/blob.bin", raw="1")[0], 415)
        self.assertEqual(self.get(ws="w", root="1", path="notes/fake.png", raw="1")[0], 415)
    def preview(self, url, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10); self.addCleanup(c.close)
        c.request("GET", url, headers={"Sec-Fetch-Site": "cross-site", **headers}); r = c.getresponse()   # a sandboxed frame's requests are cross-site
        return r.status, {k.lower(): v for k, v in r.getheaders()}, r.read()
    def test_html_as_a_page_only_from_its_signed_address(self):
        n = os.path.join(self.root, "notes")
        touch(os.path.join(n, "doc type.htm"), b"\xef\xbb\xbf<!-- made by x -->\n<!DOCTYPE html>\n<p>hi</p>"); touch(os.path.join(n, "s.css"), b"p{}"); touch(os.path.join(n, "f.woff2"), b"wOF2")
        self.assertNotIn("preview", self.jget(ws="w", root="1", path="notes/log.md")[1]); self.assertNotIn("preview", self.jget(ws="w", root="1", path="notes/draw.svg")[1])
        url = self.jget(ws="w", root="1", path="notes/page.html")[1]["preview"]; base = url[:-len("notes/page.html")]
        st, h, b = self.preview(url + "?v=1")
        self.assertEqual((st, h["content-type"], h["x-content-type-options"]), (200, "text/html; charset=utf-8", "nosniff")); self.assertTrue(b.endswith(b"<html><script>alert(1)</script></html>"))
        csp = {d.split()[0]: d.split()[1:] for d in h["content-security-policy"].split("; ")}
        self.assertEqual(csp["sandbox"], ["allow-scripts"]); self.assertEqual(csp["default-src"], ["'none'"]); self.assertEqual(csp["connect-src"], ["https:", "data:", "blob:"])
        for d in ("frame-src", "object-src", "base-uri", "form-action"): self.assertEqual(csp[d], ["'none'"], d)
        own = f"http://127.0.0.1:{self.port}{base}"
        for d, v in csp.items(): self.assertEqual([x for x in v if x.startswith("http:")], [own] if d in ("script-src", "style-src", "img-src", "font-src") else [], d)
        b = self.preview(base + "notes/doc%20type.htm")[2]
        self.assertTrue(b.startswith(b"\xef\xbb\xbf<!-- made by x -->\n<!DOCTYPE html><script>"))      # still standards mode
        for p, ct in (("s.css", "text/css; charset=utf-8"), ("pic.png", "image/png"), ("draw.svg", "image/svg+xml"), ("f.woff2", "font/woff2")):
            st, h, _ = self.preview(base + "notes/" + p); self.assertEqual((st, h["content-type"]), (200, ct)); self.assertIn("sandbox", h["content-security-policy"])
            self.assertEqual(h.get("access-control-allow-origin"), "*" if p == "f.woff2" else None)
        for p, code in (("notes/log.md", 415), ("notes/blob.bin", 415), ("notes/gone.html", 404), ("notes", 404), (".env", 403), (".git/HEAD", 403), ("%2e%2e/outside/secret.txt", 403), ("notes/leak.txt", 403)):
            self.assertEqual(self.preview(base + p)[0], code, p)
        self.assertEqual(self.preview(url, Host=f"evil.example:{self.port}")[0], 403)
    def test_a_preview_address_is_not_forged_or_moved(self):
        url = self.jget(ws="w", pid="43", path="notes/page.html")[1]["preview"]; self.assertEqual(self.preview(url)[0], 200)
        tick = url.split("/")[3]; other = s.preview_url("w", "42", False, "report.md").split("/")[3]
        for bad in ("x", "", ".", tick[:-1], tick + "0", other.split(".")[0] + "." + tick.split(".")[1]): self.assertEqual(self.preview(f"/api/preview/{bad}/notes/page.html")[0], 403, bad)
        self.addCleanup(setattr, s, "PREVIEW_KEY", s.PREVIEW_KEY); s.PREVIEW_KEY = b"another server run"
        self.assertEqual(self.preview(url)[0], 403)
    def test_a_big_html_file_still_has_its_page(self):
        self.addCleanup(setattr, s, "FILE_TEXT_MAX", s.FILE_TEXT_MAX); s.FILE_TEXT_MAX = 10
        r = self.jget(ws="w", root="1", path="notes/page.html")[1]
        self.assertEqual(r["kind"], "large"); self.assertNotIn("text", r); self.assertEqual(self.preview(r["preview"])[0], 200)
        self.addCleanup(setattr, s, "FILE_HTML_MAX", s.FILE_HTML_MAX); s.FILE_HTML_MAX = 20
        self.assertNotIn("preview", self.jget(ws="w", root="1", path="notes/page.html")[1]); self.assertEqual(self.preview(r["preview"])[0], 413)
    def test_over_the_limit_only_the_facts(self):
        self.addCleanup(setattr, s, "FILE_TEXT_MAX", s.FILE_TEXT_MAX); s.FILE_TEXT_MAX = 10
        self.addCleanup(setattr, s, "FILE_IMG_MAX", s.FILE_IMG_MAX); s.FILE_IMG_MAX = 20
        st, r = self.jget(ws="w", root="1", path="notes/log.md")
        self.assertEqual((st, r["kind"], r["max"], r["s"]), (200, "large", 10, 15)); self.assertNotIn("text", r)
        self.assertEqual(self.jget(ws="w", root="1", path="README.md")[1]["kind"], "text")   # 5 bytes, under it
        r = self.jget(ws="w", root="1", path="notes/pic.png")[1]
        self.assertEqual((r["kind"], r["mime"]), ("large", "image/png"))
        self.assertEqual(self.get(ws="w", root="1", path="notes/pic.png", raw="1")[0], 415)
    def test_only_the_boards_own_page_may_read(self):
        for h in ({}, {"Sec-Fetch-Site": "cross-site"}, {"Origin": "http://evil.example"}, {"Sec-Fetch-Site": "same-origin", "Host": f"evil.example:{self.port}"}):
            st, hd, b = self.get(headers=h, ws="w", root="1", path="notes/log.md")
            self.assertEqual((st, json.loads(b)), (403, {"error": "bad origin"}), h); self.assertNotIn(b"Log", b)
    def test_nothing_writes(self):
        for m in ("POST", "PUT", "DELETE"):
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10); self.addCleanup(c.close)
            c.request(m, "/api/file?ws=w&root=1&path=notes/log.md", "x", {"Origin": self.origin}); r = c.getresponse(); r.read()
            self.assertNotEqual(r.status, 200, m)
        with open(os.path.join(self.root, "notes", "log.md"), "rb") as f: self.assertEqual(f.read(), "# Log\n\nné $x$\n".encode())

if __name__ == "__main__": unittest.main()

"""#189: the Chat outline. Which user rows are typed by the user (one rule, own_kind), the whole-transcript index
(outline_index) agreeing with the rows chat() marks "own", and chat(since=...) for the outline's jumps and Load earlier.
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169
s = importlib.import_module("csb.server")

def u(ts, text, **kw): return {"type": "user", "timestamp": ts, "message": {"role": "user", "content": text}, **kw}
def a(ts, text): return {"type": "assistant", "timestamp": ts, "message": {"role": "assistant", "content": [{"type": "text", "text": text}]}}
def tr(ts, out): return {"type": "user", "timestamp": ts, "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1", "content": out}]}}

RECS = [
    u("2026-11-20T08:00:00.000Z", "第一句,三天前问的"), a("2026-11-20T08:00:05.000Z", "ok"),
    u("2026-11-20T08:01:00.000Z", "Another Claude session sent a message:\n<cross-session-message from=\"x\">hi</cross-session-message>"),
    u("2026-11-20T08:02:00.000Z", "[Cross-session idle notice] \"x\", which you asked to watch, is idle"),
    u("2026-11-20T08:03:00.000Z", "Stop hook feedback:\npending-remind: …"),
    u("2026-11-20T08:04:00.000Z", "[Request interrupted by user]"),
    u("2026-11-20T08:05:00.000Z", "<command-name>/clear</command-name>"),
    u("2026-11-20T08:06:00.000Z", "<system-reminder>x</system-reminder>"),
    u("2026-11-20T08:07:00.000Z", "Base directory for this skill: /x", isMeta=True, turnCompanion=True),
    tr("2026-11-20T08:08:00.000Z", "file contents"),
    u("2026-11-23T09:00:00.000Z", "<pasted_content id=\"p\">pasted block</pasted_content>"),
    u("2026-11-23T09:01:00.000Z", "[Image #1] 这一块去掉"), a("2026-11-23T09:01:30.000Z", "done"),
]

class OwnKind(unittest.TestCase):
    def test_typed_and_not(self):
        cases = {"可以": "own", "  [Image #8] 时间": "own", "/Users/x/y 看看": "own", "": "empty", " \n": "empty",
                 "Another Claude session sent a message:\n…": "session", "[Cross-session delivery notice] x": "notice",
                 "[Cross-session idle notice] x": "notice", "Stop hook feedback:\nx": "hook", "PreToolUse:Bash hook blocking error from command": "hook",
                 "[Request interrupted by user for tool use]": "interrupt", "我说 Stop hook feedback: 这个前缀很烦": "own"}
        for text, kind in cases.items(): self.assertEqual(s.own_kind(text), kind, text)

class Transcript(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix=".jsonl"); self.addCleanup(os.remove, self.path)
        with os.fdopen(fd, "w") as fh: fh.write("\n".join(json.dumps(r, ensure_ascii=False) for r in RECS) + "\n")

    def test_index_lists_the_typed_prompts_only(self):
        self.assertEqual([x["text"] for x in s.outline_index(self.path)], ["第一句,三天前问的", "pasted block", "[Image #1] 这一块去掉"])

    def test_index_agrees_with_chat_own_marks(self):
        own = [(r["ts"], r["text"]) for r in s.chat(self.path, since="0") if r.get("own")]
        self.assertEqual(own, [(x["ts"], x["text"]) for x in s.outline_index(self.path)])
        self.assertTrue(all(r.get("own") is None for r in s.chat(self.path) if r["role"] == "user" and "session" in r["text"]))

    def test_index_cached_until_the_file_changes(self):
        first = s.outline_index(self.path); self.assertIs(s.outline_index(self.path), first)
        with open(self.path, "a") as fh: fh.write(json.dumps(u("2026-11-23T10:00:00.000Z", "新的一句")) + "\n")
        self.assertEqual(s.outline_index(self.path)[-1]["text"], "新的一句")

    def test_since_starts_at_that_row_and_back_reaches_before_it(self):
        inf = {}; rows = s.chat(self.path, since="2026-11-23T09:01:00.000Z", info=inf)
        self.assertEqual([r["text"] for r in rows], ["[Image #1] 这一块去掉", "done"])
        self.assertEqual((inf["since"], inf["more"]), ("2026-11-23T09:01:00.000Z", True))
        inf = {}; rows = s.chat(self.path, since="2026-11-23T09:01:00.000Z", back=1, info=inf)
        self.assertEqual(rows[0]["text"], "pasted block")
        inf = {}; s.chat(self.path, since="0", info=inf); self.assertFalse(inf["more"])

    def test_default_window_says_when_older_rows_exist(self):
        inf = {}; s.chat(self.path, limit=2, info=inf); self.assertTrue(inf["more"])
        inf = {}; s.chat(self.path, info=inf); self.assertFalse(inf["more"])

def blob(ts, text): return {"type": "api-request-blob", "timestamp": ts, "message": {"role": "user", "content": [{"type": "text", "text": "x"}]},
                            "messages": [{"role": "assistant", "content": [{"type": "text", "text": text}]}]}
def aerr(ts, text): return {**a(ts, text), "isApiErrorMessage": True}

# #190: each typed prompt's answer = the last assistant text before the next prompt / session message / notice
PAIRS = [
    u("2026-11-24T08:00:00.000Z", "第一问"), a("2026-11-24T08:00:05.000Z", "过程话"), tr("2026-11-24T08:00:06.000Z", "out"),
    a("2026-11-24T08:00:09.000Z", "## 完成:**第一问**已答\n\n细节……"),
    u("2026-11-24T08:01:00.000Z", "Stop hook feedback:\nx"), a("2026-11-24T08:01:05.000Z", "钩子之后的补充"),   # a hook does not end the turn
    u("2026-11-24T08:02:00.000Z", "第二问"), a("2026-11-24T08:02:05.000Z", "第二问的回答"), aerr("2026-11-24T08:02:06.000Z", "You've reached your limit"),
    u("2026-11-24T08:03:00.000Z", "Another Claude session sent a message:\nhi"), a("2026-11-24T08:03:05.000Z", "回的是别的会话"),
    u("2026-11-24T08:04:00.000Z", "第三问"), blob("2026-11-24T08:04:01.000Z", "旧回答,在请求备份里"), a("2026-11-24T08:04:05.000Z", "```\ncode\n```\n- 第三问的结论"),
    u("2026-11-24T08:05:00.000Z", "第四问,还没回"),
]

class Pairs(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix=".jsonl"); self.addCleanup(os.remove, self.path)
        with os.fdopen(fd, "w") as fh: fh.write("\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in PAIRS) + "\n")

    def test_reply_line_is_the_first_line_as_plain_text(self):
        self.assertEqual(s.reply_line("## 完成:**A** 已改 `x`\n\n细节"), "完成:A 已改 x")
        self.assertEqual(s.reply_line("```\nls\n```\n\n- 1. 结论"), "结论")
        self.assertEqual(s.reply_line("---\n| a |\n真正的第一句"), "| a |")
        self.assertEqual(s.reply_line(""), ""); self.assertEqual(len(s.reply_line("字" * 500)), 300)

    def test_each_prompt_gets_its_turns_last_answer(self):
        want = [("第一问", "钩子之后的补充"), ("第二问", "第二问的回答"), ("第三问", "第三问的结论"), ("第四问,还没回", None)]
        self.assertEqual([(x["text"], x.get("reply")) for x in s.outline_index(self.path)], want)

    def test_a_text_block_written_text_first_still_counts(self):   # Claude Code writes some blocks {"text":…,"type":"text"}
        rec = {"type": "assistant", "timestamp": "2026-11-24T08:06:05.000Z", "message": {"role": "assistant", "content": [{"text": "**结论**:顺序反了也认", "type": "text"}]}}
        with open(self.path, "a") as fh:
            fh.write(json.dumps(u("2026-11-24T08:06:00.000Z", "第五问"), ensure_ascii=False, separators=(",", ":")) + "\n" + json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
        self.assertEqual(s.outline_index(self.path)[-1].get("reply"), "结论:顺序反了也认")
        self.assertEqual(s.outline_index(self.path)[-2].get("reply"), None)   # 第四问 is still unanswered
        self.assertEqual([(r["ts"], r.get("reply")) for r in s.chat(self.path, since="0") if r.get("own")],
                         [(x["ts"], x.get("reply")) for x in s.outline_index(self.path)])

    def test_index_replies_agree_with_chat(self):
        self.assertEqual([(r["ts"], r.get("reply")) for r in s.chat(self.path, since="0") if r.get("own")],
                         [(x["ts"], x.get("reply")) for x in s.outline_index(self.path)])

class Stars(unittest.TestCase):
    KEY = "33f77b9f-9e6f-407e-ad67-40490208e492"
    def setUp(self):
        self.assertIn("csb-test-log-", s.stars_path())   # isolate.py: never the real state folder
        if os.path.exists(s.stars_path()): os.remove(s.stars_path())
    def test_star_and_unstar_one_prompt(self):
        self.assertEqual(s.stars_for(self.KEY), [])
        self.assertEqual(s.set_star(self.KEY, "2026-11-24T08:02:00.000Z", True), ["2026-11-24T08:02:00.000Z"])
        s.set_star(self.KEY, "2026-11-24T08:00:00.000Z", True); s.set_star(self.KEY, "2026-11-24T08:00:00.000Z", True)
        self.assertEqual(s.stars_for(self.KEY), ["2026-11-24T08:00:00.000Z", "2026-11-24T08:02:00.000Z"])
        s.set_star(self.KEY, "2026-11-24T08:00:00.000Z", False); s.set_star(self.KEY, "2026-11-24T08:02:00.000Z", False)
        self.assertEqual(s.stars_for(self.KEY), [])
        with open(s.stars_path()) as f: self.assertEqual(json.load(f), {})   # an empty transcript entry is dropped
    def test_a_broken_file_reads_as_no_stars(self):
        with open(s.stars_path(), "w") as f: f.write("{not json")
        self.assertEqual(s.stars_for(self.KEY), [])

class StarHttp(unittest.TestCase):
    def setUp(self):
        import http.client, threading
        self.http = http.client
        self.srv = s.ThreadingHTTPServer(("127.0.0.1", 0), s.H); self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close); self.addCleanup(self.srv.shutdown)
        for name, value in (("PORT", self.port), ("transcript_by_id", lambda sid: "/x/" + sid + ".jsonl" if sid == Stars.KEY else None)):
            old = getattr(s, name, None); self.addCleanup(setattr, s, name, old); setattr(s, name, value)
        if os.path.exists(s.stars_path()): os.remove(s.stars_path())
    def post(self, body):
        c = self.http.HTTPConnection("127.0.0.1", self.port, timeout=10); self.addCleanup(c.close)
        c.request("POST", "/api/star", json.dumps(body), {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{self.port}"})
        r = c.getresponse(); return r.status, json.loads(r.read() or b"{}")
    def test_star_endpoint(self):
        ts = "2026-11-24T08:02:00.000Z"
        self.assertEqual(self.post({"key": Stars.KEY, "ts": ts, "on": True}), (200, {"stars": [ts]}))
        self.assertEqual(self.post({"key": Stars.KEY, "ts": ts, "on": False}), (200, {"stars": []}))
        for bad in ({"key": "../../etc", "ts": ts}, {"key": Stars.KEY, "ts": "x" * 30}, {"key": "00000000-0000-0000-0000-000000000000", "ts": ts}):
            self.assertEqual(self.post({**bad, "on": True}), (400, {"error": "unknown prompt"}), bad)

if __name__ == "__main__": unittest.main()

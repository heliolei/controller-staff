"""#122: chat() splits a transcript into records on "\\n" only. U+2028 / U+2029 / U+0085 inside a JSON string value
(written raw by json.dumps(ensure_ascii=False), as Claude Code does) are not line ends: the record parses whole and
counts once toward the last-1500 window.
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169
s = importlib.import_module("csb.server")

def a(ts, text): return {"type": "assistant", "timestamp": ts, "message": {"role": "assistant", "content": [{"type": "text", "text": text}]}}
def write(recs):
    fd, p = tempfile.mkstemp(suffix=".jsonl")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        for r in recs: f.write(json.dumps(r, ensure_ascii=False) + "\n")
    return p

class ChatLineEnds(unittest.TestCase):
    def test_separators_inside_a_string_keep_the_record_whole(self):
        texts = ["before after", "para graph", "next\u0085line", "vt\x0bff\x0cfs\x1c"]
        p = write([a(f"2026-12-12T10:00:0{i}.000Z", t) for i, t in enumerate(texts)]); self.addCleanup(os.remove, p)
        self.assertEqual([r["text"] for r in s.chat(p) if r["role"] == "assistant"], texts)

    def test_the_1500_window_counts_records_not_fragments(self):
        recs = [a(f"2026-12-12T10:00:00.{i:04d}Z", f"row {i} second half") for i in range(1500)]
        p = write(recs); self.addCleanup(os.remove, p)
        inf = {}; rows = s.chat(p, limit=10**6, cap=10**6, info=inf)
        self.assertEqual(len(rows), 1500)
        self.assertFalse(inf["more"], "1500 records fit the window: nothing older to load")

class OtherReaders(unittest.TestCase):
    """B304: the prompt history and the token count read JSONL too"""
    SEP = "one\u2028two\u2029three\u0085four"
    def swap(self, name, v):
        old = getattr(s, name); setattr(s, name, v); self.addCleanup(setattr, s, name, old)
    def test_history_keeps_a_prompt_with_a_separator(self):
        p = write([]); self.addCleanup(os.remove, p)
        with open(p, "w") as f: f.write('{"cwd":"/w/x"}\n')   # compact, as Claude Code writes it
        h = write([{"display": self.SEP, "project": "/w/x"}, {"display": "next", "project": "/w/x"}])
        self.addCleanup(os.remove, h); self.swap("HISTORY", h)
        self.assertEqual(s.prompt_history(p), [self.SEP, "next"])
    def test_token_count_from_a_reply_with_a_separator(self):
        r = a("2026-12-12T10:00:00.000Z", self.SEP); r["message"]["usage"] = {"input_tokens": 5, "cache_read_input_tokens": 7}
        p = write([r]); self.addCleanup(os.remove, p)
        with tempfile.TemporaryDirectory() as d:
            self.swap("CACHE", d); self.assertEqual(s.usage("no-such-sid", p).get("ctx_tok"), 12)

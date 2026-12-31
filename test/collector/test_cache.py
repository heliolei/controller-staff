"""The collector's between-rounds cache of transcript-derived fields (#149).

A transcript that has not changed is not opened again; one that grew is read again; a cache file that is missing,
broken or written by another version of the collector gives a full round and no error.
Run: python3 -m unittest discover -s test/collector -v
"""
import importlib, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
c = importlib.import_module("csb.collector")

def rec(type_, text, ts, **kw):
    msg = {"content": text if type_ == "user" else [{"type": "text", "text": text}]}
    return dump({"type": type_, "timestamp": ts, "message": msg, **kw})
def dump(d):
    """one transcript line, compact like Claude Code writes it (the collector pre-filters on '"type":"user"')"""
    return json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n"
TURN_END = lambda ts: dump({"type": "system", "subtype": "turn_duration", "timestamp": ts})

class Cache(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.t = os.path.join(self.dir.name, "s.jsonl")
        with open(self.t, "w", encoding="utf-8") as f:
            f.write(rec("user", "please look at the collector cost", "2026-11-11T10:00:00Z", origin={"kind": "human"}))
            f.write(rec("assistant", "Done: the first report.", "2026-11-11T10:00:05Z"))
            f.write(TURN_END("2026-11-11T10:00:06Z"))
        self.cache = c.CACHE_FILE = os.path.join(self.dir.name, "cache.json")
        self.calls = []
        for name in ("fresh_of", "wait_of", "recent_of"):
            real = getattr(c, name)
            def spy(*a, _real=real, _name=name, **kw): self.calls.append(_name); return _real(*a, **kw)
            setattr(c, name, spy); self.addCleanup(setattr, c, name, real)

    def round(self, path=None):
        """one collector round over one transcript: load, look up, save"""
        old = c.cache_load(); new = {}
        out = c.transcript_fields(path or self.t, False, True, old, new)
        c._TAILS.clear(); c._LINES.clear(); c.cache_save(new)
        return out, new

    def test_unchanged_transcript_is_not_read_again(self):
        first, _ = self.round(); self.assertEqual(len(self.calls), 3)
        self.assertEqual(first[1]["text"], "Done: the first report.")
        self.calls.clear(); os.chmod(self.t, 0)              # a second read would now fail (unless root)
        try: second, _ = self.round()
        finally: os.chmod(self.t, 0o644)
        self.assertEqual(self.calls, [])
        self.assertEqual(json.loads(json.dumps(first)), json.loads(json.dumps(second)))

    def test_grown_transcript_is_read_again(self):
        self.round(); self.calls.clear()
        with open(self.t, "a", encoding="utf-8") as f:
            f.write(rec("user", "now the second question please", "2026-11-11T10:01:00Z", origin={"kind": "human"}))
            f.write(rec("assistant", "Done: the second report.", "2026-11-11T10:01:05Z"))
            f.write(TURN_END("2026-11-11T10:01:06Z"))
        (fresh, wait, recent, ok), _ = self.round()
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(wait["text"], "Done: the second report.")
        self.assertEqual(recent["rep"][-1]["text"], "Done: the second report.")
        self.assertEqual(recent["asked"]["text"], "now the second question please")

    def test_a_separator_inside_a_reply_does_not_split_its_record(self):
        # B304: U+2028 / U+2029 / U+0085 are written raw inside a JSON string; only "\n" ends a record (#122)
        text = "one\u2028two\u2029three\u0085four"
        with open(self.t, "a", encoding="utf-8") as f:
            f.write(rec("user", "a third question for the test", "2026-11-11T10:02:00Z", origin={"kind": "human"}) + rec("assistant", text, "2026-11-11T10:02:05Z") + TURN_END("2026-11-11T10:02:06Z"))
        size, lines = c.tail_lines(self.t, 1 << 20)
        self.assertEqual([json.loads(l) for l in lines][-2]["message"]["content"][0]["text"], text)
        cut = c.tail_lines(self.t, size - 5)[1]                      # a tail that starts inside the first record drops it only
        self.assertEqual(cut, lines[1:])

    def test_missing_broken_or_foreign_cache_gives_a_full_round(self):
        good, _ = self.round()
        for damage in (lambda: os.remove(self.cache),
                       lambda: open(self.cache, "w").write('{"version": "x", "entr'),
                       lambda: open(self.cache, "w").write("[]"),
                       lambda: (lambda e: open(self.cache, "w").write(json.dumps({"version": "another build", "entries": e})))(json.load(open(self.cache))["entries"])):
            self.round(); damage(); self.calls.clear()
            out, _ = self.round()
            self.assertEqual(len(self.calls), 3)
            self.assertEqual(json.loads(json.dumps(out)), json.loads(json.dumps(good)))
        self.assertEqual(c.errs["swallowed"], {})

    def test_gone_sessions_leave_the_cache(self):
        self.round()
        other = os.path.join(self.dir.name, "other.jsonl"); open(other, "w").write(rec("assistant", "x", "2026-11-11T10:00:00Z"))
        _, new = self.round(other)
        self.assertEqual(list(new), [other + "|0"])
        self.assertEqual(list(json.load(open(self.cache))["entries"]), [other + "|0"])

    def test_skips_counted_on_a_hit_as_on_a_miss(self):
        with open(self.t, "a", encoding="utf-8") as f: f.write('{"type":"user" broken\n')
        c.errs["skipped"].clear(); self.round(); miss = dict(c.errs["skipped"])
        c.errs["skipped"].clear(); self.round(); hit = dict(c.errs["skipped"])
        self.assertTrue(miss); self.assertEqual(miss, hit)

if __name__ == "__main__":
    unittest.main()

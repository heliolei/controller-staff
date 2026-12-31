"""#200: the usage strip's numbers (csb/limits.py): parsing the two providers' answers, the status-line overlay, and the
network rules (one fetch per FRESH_S however many windows ask, 429 cool-down, the refresh button's floor, no row and
no request for a provider that is not signed in, last good numbers kept on error, no token in the saved state).
Run: python3 -m unittest discover -s test/server -v
"""
import json, os, sys, tempfile, time, types, unittest, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169
import limits as L

# the 2026-12-07 answers, cut to the fields read (ids and e-mail dropped)
CLAUDE = {"five_hour": None,
          "seven_day": {"utilization": 63.0, "utilization_precise": 62.4, "resets_at": "2026-12-07T12:59:59.829940+00:00"},
          "limits": [{"kind": "weekly_all", "group": "weekly", "percent": 63, "percent_precise": 62.4, "severity": "normal",
                      "resets_at": "2026-12-07T12:59:59.829940+00:00", "scope": None},
                     {"kind": "weekly_scoped", "group": "weekly", "percent": 100, "percent_precise": 99.9, "severity": "critical",
                      "resets_at": "2026-12-07T12:59:59.830103+00:00", "scope": {"model": {"id": None, "display_name": "Fable"}, "surface": None}}]}
CODEX = {"plan_type": "free", "rate_limit": {"primary_window": {"used_percent": 0, "limit_window_seconds": 2592000,
         "reset_after_seconds": 2592000, "reset_at": 1799191406}, "secondary_window": None}}
RESET = 1796648399   # 2026-12-07T12:59:59Z


class Parse(unittest.TestCase):
    def test_claude_weekly_total_and_fable(self):
        ws = L.claude_windows(CLAUDE)
        self.assertEqual([(w["key"], w["label"], w["pct"], w["severity"]) for w in ws],
                         [("wk", "wk", 62.4, "ok"), ("wk:fable", "Fable", 99.9, "over")])
        self.assertEqual(ws[0]["resets_at"], RESET)

    def test_claude_five_hour_first_when_present(self):
        d = {**CLAUDE, "five_hour": {"utilization": 12, "resets_at": "2026-12-07T03:00:00+00:00"}}
        self.assertEqual([w["key"] for w in L.claude_windows(d)], ["5h", "wk", "wk:fable"])

    def test_claude_old_shape_without_limits(self):
        d = {"seven_day": {"utilization": 40, "resets_at": RESET}, "seven_day_opus": {"utilization": 85, "resets_at": RESET}}
        self.assertEqual([(w["key"], w["label"], w["severity"]) for w in L.claude_windows(d)], [("wk", "wk", "ok"), ("wk:opus", "Opus", "warn")])

    def test_codex_thirty_day_window(self):
        self.assertEqual([(w["label"], w["pct"], w["resets_at"]) for w in L.codex_windows(CODEX)], [("30d", 0.0, 1799191406)])
        self.assertEqual(L.span_label(18000), "5h"); self.assertEqual(L.span_label(604800), "wk")

    def test_plan_names(self):
        self.assertEqual(L.claude_plan({"subscriptionType": "max", "rateLimitTier": "default_claude_max_20x"}), "Max 20x")
        self.assertEqual(L.claude_plan({"subscriptionType": "pro"}), "Pro")

    def test_epoch_forms(self):
        self.assertEqual(L._epoch("2026-12-07T12:59:59Z"), RESET)
        self.assertEqual(L._epoch(RESET * 1000), RESET); self.assertEqual(L._epoch(str(RESET)), RESET); self.assertIsNone(L._epoch(None))


class Overlay(unittest.TestCase):
    base = {"id": "claude", "windows": L.claude_windows(CLAUDE), "updated": 1000, "source": "api"}

    def test_newer_snapshot_replaces_the_weekly_number_and_keeps_fable(self):
        p = L.overlay_statusline(self.base, 1000, (2000, {"wk": (64, RESET)}))
        self.assertEqual([(w["key"], w["pct"]) for w in p["windows"]], [("wk", 64.0), ("wk:fable", 99.9)])
        self.assertEqual(p["updated"], 1000)   # the Fable number is still the API's: its age is not the snapshot's

    def test_lower_snapshot_in_the_same_window_is_ignored(self):   # #239: an idle session's old 52 % under a fresh 62.4
        self.assertIs(L.overlay_statusline(self.base, 1000, (2000, {"wk": (52, RESET)})), self.base)
        self.assertIs(L.overlay_statusline(self.base, 1000, (900, {"wk": (10, RESET)})), self.base)

    def test_higher_snapshot_wins_whatever_its_age(self):            # use only grows inside a window
        p = L.overlay_statusline(self.base, 2000, (1500, {"wk": (63, RESET + 1)}))
        self.assertEqual([(w["key"], w["pct"]) for w in p["windows"]], [("wk", 63.0), ("wk:fable", 99.9)])

    def test_a_later_window_replaces_and_an_earlier_one_does_not(self):
        p = L.overlay_statusline(self.base, 1000, (2000, {"wk": (3, RESET + 604800)}))
        self.assertEqual((p["windows"][0]["pct"], p["windows"][0]["resets_at"]), (3.0, RESET + 604800))
        self.assertIs(L.overlay_statusline(self.base, 1000, (2000, {"wk": (99, RESET - 604800)})), self.base)

    def test_without_a_fetch_the_snapshot_is_all(self):
        p = L.overlay_statusline({"id": "claude", "windows": [], "updated": None}, None, (2000, {"wk": (62, RESET)}))
        self.assertEqual([(w["key"], w["pct"]) for w in p["windows"]], [("wk", 62.0)]); self.assertEqual(p["source"], "statusline")

    def _cache(self, d, rows):
        for name, rl, age in rows:
            f = os.path.join(d, name)
            with open(f, "w") as fh: json.dump({"rate_limits": rl}, fh)
            os.utime(f, (time.time() - age,) * 2)

    def test_reads_the_highest_number_of_the_open_window_not_the_newest_file(self):
        """#239, the 2026-12-12 readings: the newest files by mtime said 63 63 62 52 52 52 61 … 44 (idle sessions keep
        redrawing with their own old numbers); the newest-file rule showed 52 or 63 by luck"""
        wk = lambda p, r=RESET: {"seven_day": {"used_percentage": p, "resets_at": r}}
        with tempfile.TemporaryDirectory() as d:
            self._cache(d, [("idle-a.json", wk(52), 0), ("busy.json", wk(63), 30), ("idle-b.json", wk(44), 5),
                            ("last-week.json", wk(97, RESET - 604800), 1), ("broken.json", {}, 2)])
            open(os.path.join(d, "x.uc"), "w").write("1")   # other files in that folder are not snapshots
            mt, rl = L.statusline_limits(d, now=RESET - 3600)
            self.assertEqual(rl, {"wk": (63, RESET)})
            self.assertGreater(mt, time.time() - 10)

    def test_a_closed_window_is_not_a_reading(self):
        with tempfile.TemporaryDirectory() as d:
            self._cache(d, [("a.json", {"five_hour": {"used_percentage": 80, "resets_at": RESET - 100},
                                        "seven_day": {"used_percentage": 40, "resets_at": RESET}}, 0)])
            self.assertEqual(L.statusline_limits(d, now=RESET - 50)[1], {"wk": (40, RESET)})


class SyncThread:
    def __init__(self, target, args=(), **kw): self.t, self.a = target, args
    def start(self): self.t(*self.a)


class Collect(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.mark = os.path.join(self.dir.name, "cred"); open(self.mark, "w").write("{}")
        self.calls = 0; self.answer = lambda: ({"plan": "Max 20x", "windows": L.claude_windows(CLAUDE)}, None)
        def fetch():
            self.calls += 1; return self.answer()
        self.P = (("claude", "Claude", fetch, self.mark),)
        for name, value in (("_state", {}), ("_inflight", set()), ("_loaded", False), ("_path", os.path.join(self.dir.name, "limits.json")),
                            ("threading", types.SimpleNamespace(Thread=SyncThread, Lock=L.threading.Lock, get_ident=L.threading.get_ident))):
            self.addCleanup(setattr, L, name, getattr(L, name)); setattr(L, name, value)
        self.now = 1_000_000.0; real = L.time.time
        L.time.time = lambda: self.now; self.addCleanup(setattr, L.time, "time", real)

    def get(self, force=False): return L.collect(force=force, providers=self.P, snap=(0, {}))

    def test_one_fetch_per_fresh_period_however_many_windows_ask(self):
        self.get()
        for _ in range(5): r = self.get()
        self.assertEqual(self.calls, 1)
        self.assertEqual([w["pct"] for w in r["providers"][0]["windows"]], [62.4, 99.9])
        self.now += L.FRESH_S + 1; self.get(); self.assertEqual(self.calls, 2)

    def test_refresh_button_has_a_floor(self):
        self.get(); self.get(force=True); self.assertEqual(self.calls, 1)
        self.now += L.FORCE_MIN_S + 1; self.get(force=True); self.assertEqual(self.calls, 2)

    def test_429_cools_down_keeps_numbers_and_refuses_the_button(self):
        self.get()
        def limited(): raise urllib.error.HTTPError(L.CLAUDE_URL, 429, "Too Many", {"Retry-After": "60"}, None)
        self.answer = limited; self.now += L.FRESH_S + 1
        r = self.get()   # the fetch runs (synchronously here); this answer was built before it
        r = self.get(); p = r["providers"][0]
        self.assertEqual(p["error"], "rate limited, waiting"); self.assertTrue(p["stale"]); self.assertEqual(p["windows"][1]["pct"], 99.9)
        n = self.calls
        self.now += L.FORCE_MIN_S + 1; self.get(force=True); self.assertEqual(self.calls, n)       # button refused in cool-down
        self.now += L.COOLDOWN_S; self.get(); self.assertEqual(self.calls, n + 1)                   # Retry-After 60 s < 30 min floor

    def test_other_errors_retry_sooner(self):
        self.get()
        def down(): raise urllib.error.URLError("no route")
        self.answer = down; self.now += L.FRESH_S + 1; self.get(); n = self.calls
        self.now += L.RETRY_S - 5; self.get(); self.assertEqual(self.calls, n)
        self.now += 10; self.get(); self.assertEqual(self.calls, n + 1)
        self.assertEqual(self.get()["providers"][0]["error"], "offline")

    def test_a_failure_that_reached_the_provider_waits_like_a_success(self):
        self.get()
        def boom(): raise urllib.error.HTTPError(L.CLAUDE_URL, 500, "err", {}, None)
        self.answer = boom; self.now += L.FRESH_S + 1; self.get(); n = self.calls
        self.now += L.RETRY_S + 1; self.get(); self.assertEqual(self.calls, n)
        self.now += L.FRESH_S; self.get(); self.assertEqual(self.calls, n + 1)
        def garbled(): raise ValueError("bad body")    # a 200 the parser rejects
        self.answer = garbled; self.now += L.FRESH_S + 1; self.get(); n = self.calls
        self.now += L.RETRY_S + 1; self.get(); self.assertEqual(self.calls, n)

    def test_rejected_sign_in_waits_for_a_new_one(self):
        def rejected(): raise urllib.error.HTTPError(L.CLAUDE_URL, 401, "no", {}, None)
        self.answer = rejected; self.get(); self.assertEqual(self.calls, 1)
        self.now += L.FRESH_S + 1; self.get(); self.assertEqual(self.calls, 1)              # an hour, not 15 min
        self.now += L.FORCE_MIN_S; self.get(force=True); self.assertEqual(self.calls, 1)    # button refused too
        os.utime(self.mark, (time.time() + 5,) * 2); self.get(); self.assertEqual(self.calls, 2)   # signed in again

    def test_expired_sign_in_keeps_the_last_numbers(self):
        self.get(); self.answer = lambda: ({"plan": "Max 20x"}, "sign-in expired: open Claude Code once")
        self.now += L.FRESH_S + 1; self.get(); p = self.get()["providers"][0]
        self.assertTrue(p["stale"]); self.assertEqual(len(p["windows"]), 2)

    def test_no_sign_in_file_no_row_no_request(self):
        os.remove(self.mark)
        self.assertEqual(self.get()["providers"], []); self.assertEqual(self.calls, 0)

    def test_saved_state_survives_a_restart_and_holds_no_token(self):
        self.get()
        L._state.clear(); L._loaded = False
        self.get(); self.assertEqual(self.calls, 1)   # read back from limits.json: still fresh, no new fetch
        self.assertNotIn("Bearer", open(L._path).read())


if __name__ == "__main__":
    unittest.main()

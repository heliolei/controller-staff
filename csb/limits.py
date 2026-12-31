"""Plan usage per AI provider for the status-bar strip (#200): Claude (account usage, plus the status-line cache) and
Codex (ChatGPT plan usage). Shape handed to the page:

    {"providers": [{"id", "name", "plan", "windows": [{"key", "label", "pct", "resets_at", "severity"}],
                    "updated", "stale", "error", "source"}], "refreshing": bool}

Network rules, the reason this file exists apart from server.py. The Claude endpoint is the one Claude Code's own
/usage reads, with one rate limit for both: hitting it about 15 times in a row locked both out for 35+ min
(measured on 2026-11, kept in the maintainer's usage notes). So:
- nothing here runs on a timer: a fetch starts only when a page asks (/api/limits) and the last answer is older than
  FRESH_S; the page asks only while it is visible, so a board nobody looks at sends nothing;
- one fetch per provider at a time, in one background thread, shared by every window and kept across server restarts
  in LOG_DIR/limits.json (no tokens in it);
- the refresh button (?force=1) may fetch sooner, but never within FORCE_MIN_S of the last fetch, never in a
  cool-down, and only for the board's own page (server.py checks Sec-Fetch-Site);
- a failure that reached the provider waits FRESH_S like a success; a 429 waits for Retry-After (at least COOLDOWN_S);
  a rejected sign-in (401/403) waits AUTH_WAIT_S or until the sign-in file changes; only a request that never left
  the machine (offline, timeout) is retried after RETRY_S; the last good numbers stay, marked stale;
- tokens are read, never refreshed: refreshing would rotate Claude Code's own login. An expired token is reported,
  and the status-line cache still gives the weekly total.
Between fetches the Claude weekly / 5 h numbers follow the status-line cache (~/.claude/statusline-cache, written by
every Claude Code status-line render), which costs no request. Each session's file holds that session's last request's
numbers, idle ones included, so the cache is read by window and size, never by which file was written last (#239)."""
import json, os, threading, time, urllib.request, urllib.error

FRESH_S = 15 * 60      # an answer younger than this is served as is (Orca polls every 15 min too)
FORCE_MIN_S = 5 * 60   # the refresh button: no closer than this to the last fetch (#200 review: 60 s let a click a
                       # minute reach the shared Claude limit 15 times in 15 min)
RETRY_S = 5 * 60       # after a request that never reached the provider (offline, timeout)
AUTH_WAIT_S = 60 * 60  # after 401/403, unless the sign-in file changes first
COOLDOWN_S = 30 * 60   # after a 429 without a longer Retry-After
TIMEOUT_S = 10

HOME = os.path.expanduser("~")
CLAUDE_CRED = os.path.join(HOME, ".claude", ".credentials.json")
CLAUDE_CACHE = os.path.join(HOME, ".claude", "statusline-cache")
CODEX_AUTH = os.path.join(os.environ.get("CODEX_HOME") or os.path.join(HOME, ".codex"), "auth.json")
CLAUDE_URL = "https://api.anthropic.com/api/oauth/usage"
CODEX_URL = "https://chatgpt.com/backend-api/wham/usage"

_lock = threading.Lock()
_state = {}            # provider id -> {"data": provider dict or None, "fetched": ts, "next": ts, "error": str|None}
_inflight = set()
_loaded = False
_swallowed = lambda site, e, quiet=False: None   # server.py hands its own in (#100)
_path = None


def setup(log_dir, swallowed):
    global _path, _swallowed
    _path = os.path.join(log_dir, "limits.json"); _swallowed = swallowed


def _load():
    global _loaded
    if _loaded: return
    _loaded = True
    try:
        with open(_path, encoding="utf-8") as f: d = json.load(f)
        if isinstance(d, dict): _state.update({k: v for k, v in d.items() if isinstance(v, dict)})
    except Exception as e: _swallowed("limits.load", e, quiet=True)


def _save():
    """CLAUDE.md rule 2: tmp in the same directory, fsync, rename"""
    if not _path: return
    tmp = f"{_path}.{os.getpid()}.{threading.get_ident()}"
    try:
        with open(tmp, "w", encoding="utf-8") as f: json.dump(_state, f); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, _path)
    except Exception as e: _swallowed("limits.save", e)


def _get(url, headers):
    req = urllib.request.Request(url, headers={"Accept": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as f: return json.load(f)


def _epoch(v):
    """resets_at as epoch seconds: ISO text, epoch seconds or epoch ms"""
    if v is None or v == "": return None
    if isinstance(v, (int, float)): return int(v / 1000 if v > 1e10 else v)
    try: n = float(v); return int(n / 1000 if n > 1e10 else n)
    except ValueError: pass
    try:
        import datetime
        return int(datetime.datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp())
    except ValueError: return None


def _sev(p):
    return "over" if p >= 90 else "warn" if p >= 80 else "ok"


def _win(key, label, pct, resets):
    if not isinstance(pct, (int, float)): return None
    p = max(0.0, min(100.0, float(pct)))
    return {"key": key, "label": label, "pct": round(p, 1), "resets_at": _epoch(resets), "severity": _sev(p)}


def span_label(secs):
    """a window's length as the strip names it: 5h, wk, 30d"""
    if not secs: return "?"
    if abs(secs - 604800) < 120: return "wk"
    if secs % 86400 == 0: return f"{secs // 86400}d"
    if secs % 3600 == 0: return f"{secs // 3600}h"
    return f"{round(secs / 60)}m"


# ---- Claude ----------------------------------------------------------------------------------------------------------

def claude_plan(oauth):
    tier = str(oauth.get("rateLimitTier") or ""); sub = str(oauth.get("subscriptionType") or "")
    for k, name in (("max_20x", "Max 20x"), ("max_5x", "Max 5x")):
        if k in tier: return name
    return sub.capitalize() or None


def claude_windows(d):
    """account usage response -> windows: 5 h, then every entry of limits[] (weekly total, per-model weekly…);
    the older per-field shape when limits[] is missing"""
    out = []
    fh = d.get("five_hour") or {}
    w = _win("5h", "5h", fh.get("utilization_precise", fh.get("utilization")), fh.get("resets_at")) if fh else None
    if w: out.append(w)
    lim = d.get("limits")
    if isinstance(lim, list) and lim:
        for x in lim:
            if not isinstance(x, dict): continue
            kind = x.get("kind") or ""; pct = x.get("percent_precise", x.get("percent"))
            scope = x.get("scope") or {}; model = ((scope.get("model") or {}).get("display_name") or "").strip()
            surface = scope.get("surface") if isinstance(scope.get("surface"), str) else ""
            if kind == "weekly_all": key, label = "wk", "wk"
            elif model: key, label = "wk:" + model.lower(), model
            elif surface: key, label = "wk:" + surface.lower(), surface
            else: key, label = kind or "limit", kind.replace("_", " ") or "limit"
            w = _win(key, label, pct, x.get("resets_at"))
            if w and not any(o["key"] == key for o in out): out.append(w)
    else:
        sd = d.get("seven_day") or {}
        w = _win("wk", "wk", sd.get("utilization_precise", sd.get("utilization")), sd.get("resets_at")) if sd else None
        if w: out.append(w)
        for f in ("seven_day_opus", "seven_day_sonnet"):
            x = d.get(f) or {}
            w = _win("wk:" + f[10:], f[10:].capitalize(), x.get("utilization"), x.get("resets_at")) if x else None
            if w: out.append(w)
    return out


def _claude_fetch():
    try:
        with open(CLAUDE_CRED, encoding="utf-8") as f: oauth = json.load(f).get("claudeAiOauth") or {}
    except FileNotFoundError: return None, "not signed in"
    tok = oauth.get("accessToken"); plan = claude_plan(oauth)
    if not tok: return {"plan": plan}, "not signed in"
    exp = oauth.get("expiresAt")
    if isinstance(exp, (int, float)) and exp / 1000 < time.time():
        return {"plan": plan}, "sign-in expired: open Claude Code once"
    d = _get(CLAUDE_URL, {"Authorization": "Bearer " + tok, "anthropic-beta": "oauth-2025-04-20", "User-Agent": "claude-code/2.1.0"})
    return {"plan": plan, "windows": claude_windows(d)}, None


SNAP_MAX = 60          # status-line snapshots read per call: the newest by mtime (the folder keeps one per session ever)
SAME_WINDOW_S = 120    # two resets_at this close are the same window (the endpoint says :59, the status line :00)


def _window_reading(cands, now):
    """(pct, reset) readings of one window from several sessions -> the true one (#239). Each session's snapshot holds
    the rate limits of that session's own last request, and an idle session keeps redrawing its status line (fresh
    mtime) with hours-old numbers, so the newest file is not the newest reading. Use is never taken back inside a
    window: the latest window still open wins, and in it the highest number."""
    live = [(p, r) for p, r in cands if not isinstance(r, (int, float)) or r > now]
    if not live: return None
    top = max((r for _, r in live if isinstance(r, (int, float))), default=None)
    same = [(p, r) for p, r in live if top is None or not isinstance(r, (int, float)) or r >= top - SAME_WINDOW_S]
    return max(same, key=lambda x: x[0])


def statusline_limits(cache_dir=CLAUDE_CACHE, now=None):
    """the account's rate limits from the status-line snapshots (they are per account, written per session):
    (newest mtime, {"5h": (pct, reset), "wk": …}), each window read across sessions by _window_reading"""
    now = time.time() if now is None else now
    try:
        files = sorted((os.path.join(cache_dir, x) for x in os.listdir(cache_dir) if x.endswith(".json")),
                       key=os.path.getmtime, reverse=True)[:SNAP_MAX]
        if not files: return 0, {}
        cands = {"5h": [], "wk": []}; mt = 0
        for f in files:
            try:
                m = os.path.getmtime(f)
                with open(f, encoding="utf-8") as fh: rl = json.load(fh).get("rate_limits") or {}
            except (OSError, ValueError): continue          # a session's file being rewritten right now
            for src, key in (("five_hour", "5h"), ("seven_day", "wk")):
                x = rl.get(src) or {}
                if isinstance(x.get("used_percentage"), (int, float)):
                    cands[key].append((x["used_percentage"], x.get("resets_at"))); mt = max(mt, m)
        out = {k: r for k, r in ((k, _window_reading(c, now)) for k, c in cands.items()) if r}
        return (mt if out else 0), out
    except Exception as e: _swallowed("limits.statusline", e, quiet=True); return 0, {}


def overlay_statusline(p, fetched, snap):
    """merge the status-line 5 h / weekly numbers into the fetched ones (#239: by window and size, not by file age):
    same window -> the higher number (use only grows inside a window); a later window -> the snapshot's; an earlier
    one -> the fetched number stays. With no fetch at all the snapshot numbers are the only ones."""
    mt, rl = snap
    if not rl: return p
    ws = [dict(w) for w in p.get("windows") or []]; changed = False
    for key in ("5h", "wk"):
        if key not in rl: continue
        pct, reset = rl[key]; nw = _win(key, key, pct, reset)
        if not nw: continue
        i = next((i for i, w in enumerate(ws) if w["key"] == key), None)
        if i is None:
            ws.insert(0 if key == "5h" else (1 if ws and ws[0]["key"] == "5h" else 0), nw); changed = True; continue
        old = ws[i]; ra, rs = old.get("resets_at"), nw["resets_at"]
        if ra and rs and rs > ra + SAME_WINDOW_S: ws[i] = nw; changed = True          # the window rolled over since the fetch
        elif ra and rs and rs < ra - SAME_WINDOW_S: continue                           # snapshot from a closed window
        elif nw["pct"] > old["pct"]: ws[i] = {**nw, "resets_at": ra or rs}; changed = True
    if not changed: return p
    # "updated" stays the time of the provider's own answer (the per-model numbers are that old); only with no answer
    # at all is the snapshot's time the age of everything shown
    return {**p, "windows": ws, "updated": p.get("updated") if fetched else int(mt), "source": "statusline" if not fetched else p.get("source")}


# ---- Codex -----------------------------------------------------------------------------------------------------------

def codex_windows(d):
    rl = d.get("rate_limit") or {}; out = []
    for k in ("primary_window", "secondary_window"):
        x = rl.get(k) or {}
        if not x: continue
        lab = span_label(x.get("limit_window_seconds"))
        w = _win(lab, lab, x.get("used_percent"), x.get("reset_at"))
        if w and not any(o["key"] == w["key"] for o in out): out.append(w)
    return out


def _codex_fetch():
    try:
        with open(CODEX_AUTH, encoding="utf-8") as f: tk = json.load(f).get("tokens") or {}
    except FileNotFoundError: return None, None          # no Codex here: no row
    if not tk.get("access_token"): return None, None     # API-key login: no plan usage to show
    h = {"Authorization": "Bearer " + tk["access_token"], "User-Agent": "codex_cli_rs/1.0"}
    if tk.get("account_id"): h["ChatGPT-Account-Id"] = tk["account_id"]
    d = _get(CODEX_URL, h)
    plan = str(d.get("plan_type") or "").capitalize() or None
    return {"plan": plan, "windows": codex_windows(d)}, None


# (id, name, fetch, file whose absence means "not used here": no row, no request)
PROVIDERS = (("claude", "Claude", _claude_fetch, CLAUDE_CRED), ("codex", "Codex", _codex_fetch, CODEX_AUTH))


def _err_text(e):
    if isinstance(e, urllib.error.HTTPError):
        return {401: "sign-in rejected", 403: "not allowed", 429: "rate limited, waiting"}.get(e.code, f"HTTP {e.code}")
    if isinstance(e, (urllib.error.URLError, TimeoutError, OSError)): return "offline"
    return type(e).__name__


def _mtime(path):
    try: return os.path.getmtime(path)
    except OSError: return None


def _run(pid, fn, now, mark=None):
    data, err, wait, auth = None, None, FRESH_S, False
    try: data, err = fn()
    except urllib.error.HTTPError as e:          # reached the provider: never sooner than a success would
        err = _err_text(e)
        if e.code == 429:
            try: ra = int(e.headers.get("Retry-After") or 0)
            except ValueError: ra = 0
            wait = max(COOLDOWN_S, min(ra, 6 * 3600))
        elif e.code in (401, 403): wait = AUTH_WAIT_S; auth = True
        _swallowed("limits." + pid, e, quiet=True)
    except (urllib.error.URLError, TimeoutError, ConnectionError) as e:   # never left the machine
        err = _err_text(e); wait = RETRY_S; _swallowed("limits." + pid, e, quiet=True)
    except Exception as e:                       # e.g. a 200 whose body did not parse: it did reach the provider
        err = _err_text(e); _swallowed("limits." + pid, e, quiet=True)
    with _lock:
        old = _state.get(pid) or {}
        st = {"fetched": now, "next": now + wait, "error": err, "cooldown": wait > FRESH_S}
        if auth: st["mark_mtime"] = _mtime(mark)
        if data is None and err is None: st["data"] = None                                    # provider absent
        elif data and data.get("windows") is not None: st["data"] = data; st["ok"] = now    # a real reading
        else: st["data"] = {**(old.get("data") or {}), **(data or {})}; st["ok"] = old.get("ok")   # keep the last good numbers
        _state[pid] = st
        _inflight.discard(pid)
        _save()


def _refresh(due):
    for pid, fn, mark in due:
        try: _run(pid, fn, time.time(), mark)
        finally:
            with _lock: _inflight.discard(pid)


def collect(force=False, providers=PROVIDERS, snap=None):
    """the page's answer: current numbers now, and a background fetch for each provider that is due"""
    now = time.time(); due = []
    with _lock:
        _load()
        used = [(pid, name, fn, mark) for pid, name, fn, mark in providers if os.path.exists(mark)]
        for pid, _, fn, mark in used:
            st = _state.get(pid) or {}
            nxt = st.get("next") or 0; last = st.get("fetched") or 0
            signed_in_again = "mark_mtime" in st and _mtime(mark) != st["mark_mtime"]
            want = now >= nxt or signed_in_again or (force and now - last >= FORCE_MIN_S and not st.get("cooldown"))
            if want and pid not in _inflight: _inflight.add(pid); due.append((pid, fn, mark))
        out = []
        for pid, name, _, _ in used:
            st = _state.get(pid) or {}; d = st.get("data")
            if d is None and st.get("fetched") and not st.get("error"): continue   # e.g. Codex with an API-key login
            ok = st.get("ok")
            p = {"id": pid, "name": name, "plan": (d or {}).get("plan"), "windows": (d or {}).get("windows") or [],
                 "updated": int(ok) if ok else None, "error": st.get("error"), "source": "api" if ok else None,
                 "stale": bool(st.get("error")) and bool(ok)}
            if pid == "claude": p = overlay_statusline(p, ok, snap if snap is not None else statusline_limits())
            if p["windows"] or p["error"] or pid in _inflight: out.append(p)
        refreshing = bool(_inflight)
    if due: threading.Thread(target=_refresh, args=(due,), daemon=True, name="limits").start()
    return {"providers": out, "refreshing": refreshing}

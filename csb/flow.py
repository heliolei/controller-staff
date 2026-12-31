"""Message flow between sessions for GET /api/flow (#33): read-only, from transcripts and _beacons logs.
Ported from the session-flow spike (controller-staff/tools/session-flow/serve.py), extended to all board workspaces.
Node = one line (sessions sharing name + cwd merged across /clear). Edge = one message:
  ok        SendMessage paired with the receiver's <cross-session-message> (same text, within 120 s)
  noreply   delivered, nothing came back within 15 min
  lost      sent, never seen by a receiver      error   the SendMessage tool call itself failed
  nosend    received, no matching send found    dispatch  a "派工 · A → B" line in a workspace's _beacons/log-<day>.md"""
import glob, json, os, re, threading, datetime as dt
PROJ = os.path.expanduser('~/.claude/projects')
TAG = re.compile(r'<cross-session-message from="([^"]*)"[^>]*?from-name="([^"]*)"[^>]*>\s*(.*?)(?:</cross-session-message>|$)', re.S)
DISPATCH = re.compile(r'^- (\d\d:\d\d) · 派工 · (\S+) → (\S+)(?: · (.*))?')
CACHE = {}               # transcript path -> {'off', 'name', 'cwd', 'sends', 'recvs', 'errs'}; read incrementally
LOCK = threading.Lock()  # ThreadingHTTPServer: two polls must not advance one file's offset at once

def local(ts):
    return dt.datetime.fromisoformat(ts.replace('Z', '+00:00')).astimezone()

def scan(path):
    c = CACHE.setdefault(path, {'off': 0, 'name': None, 'cwd': None, 'sends': [], 'recvs': [], 'errs': set()})
    with open(path, 'rb') as fh:
        fh.seek(c['off'])
        for raw in fh:
            if not raw.endswith(b'\n'): break                       # partial last line: retry next poll
            c['off'] += len(raw)
            if b'SendMessage' not in raw and b'cross-session' not in raw and b'agent-name' not in raw \
               and b'is_error' not in raw and c['cwd']: continue
            try: d = json.loads(raw)
            except ValueError: continue
            t = d.get('type'); c['cwd'] = c['cwd'] or d.get('cwd')
            if t == 'agent-name': c['name'] = d.get('agentName')
            elif t == 'assistant' and not d.get('isSidechain'):
                for b in (d.get('message') or {}).get('content') or []:
                    if isinstance(b, dict) and b.get('type') == 'tool_use' and b.get('name') == 'SendMessage':
                        i = b.get('input') or {}; m = i.get('message')
                        c['sends'].append({'t': d['timestamp'], 'to': i.get('to'), 'id': b.get('id'),
                                           'text': (m if isinstance(m, str) else json.dumps(m, ensure_ascii=False))[:40]})
            elif t == 'user':
                for b in (d.get('message') or {}).get('content') or []:
                    if isinstance(b, dict) and b.get('type') == 'tool_result' and b.get('is_error'):
                        c['errs'].add(b.get('tool_use_id'))
            mc = (d.get('message') or {}).get('content') if t == 'user' else None
            body = d.get('content') if t == 'queue-operation' and d.get('operation') == 'enqueue' else \
                   (d.get('attachment') or {}).get('prompt') if t == 'attachment' else \
                   mc if isinstance(mc, str) else next((b.get('text') for b in mc or [] if isinstance(b, dict)
                                                        and b.get('type') == 'text'), None)
            m = TAG.search(body) if isinstance(body, str) else None
            if m and m.group(1).startswith('uds:') and d.get('timestamp'):   # logged as enqueue + queued_command: keep first
                e = {'t': d['timestamp'], 'from': m.group(2), 'sock': m.group(1), 'text': m.group(3).strip()[:40]}
                if not any(r['from'] == e['from'] and r['text'] == e['text'] and
                           abs((local(r['t']) - local(e['t'])).total_seconds()) < 120 for r in c['recvs'][-5:]):
                    c['recvs'].append(e)
    return c

def ws_of(cwd, roots):
    """workspace whose root is the longest prefix of cwd, else None"""
    best = None
    for k, r in roots.items():
        if cwd and (cwd == r or cwd.startswith(r.rstrip('/') + '/')) and (best is None or len(r) > len(roots[best])): best = k
    return best

def collect(day, board, ws=None):
    with LOCK: return _collect(day, board, ws)

def _collect(day, board, wsf):
    d0 = dt.datetime.combine(day, dt.time()).astimezone(); d1 = d0 + dt.timedelta(days=1)
    W = board.get('workspaces') or {}; roots = {k: w['root'] for k, w in W.items() if w.get('root')}
    # live sessions = the sidebar's lines (board.json), not `claude agents` (#45): a pane process parked by a
    # continue-in-background hand-over drops out of the registry, and its successor may have no transcript yet
    lines = [dict(l, cwd=os.path.normpath(os.path.join(w['root'], l.get('cwd') or '.'))) for w in W.values()
             if w.get('root') for l in w.get('lines') or []]
    live = {l['sid']: l for l in lines if l.get('sid')}
    sends, recvs, nodes = [], [], {}       # keyed by sessionId first, merged into lines below
    for p in glob.glob(PROJ + '/*/*.jsonl'):
        try:
            if dt.datetime.fromtimestamp(os.path.getmtime(p)).astimezone() < d0: continue
            c = scan(p)
        except OSError: continue
        sid = os.path.basename(p)[:-6]; a = live.get(sid)
        inday = lambda e: d0 <= local(e['t']) < d1
        s = [dict(e, frm=sid, err=e['id'] in c['errs']) for e in c['sends'] if inday(e)]
        r = [dict(e, to=sid) for e in c['recvs'] if inday(e)]
        cwd = (a or {}).get('cwd') or c['cwd']
        if s or r or (a and ws_of(cwd, roots)):
            nodes[sid] = {'id': sid, 'name': (a or {}).get('name') or c['name'] or sid[:8],
                          'cwd': cwd, 'live': bool(a), 'status': (a or {}).get('status', 'gone')}
        sends += s; recvs += r
    if d0 <= dt.datetime.now().astimezone() < d1:   # today: every sidebar line is a node, transcript or not (#45)
        for l in lines:
            k = l.get('sid') or 'pid:%s' % l.get('pid')
            nodes.setdefault(k, {'id': k, 'name': l.get('name') or os.path.basename(l['cwd']), 'cwd': l['cwd'],
                                 'live': True, 'status': l.get('status', 'idle')})
    edges, used, sock = [], set(), {}
    for s in sends:                        # pair each send with the recv carrying the same text (busy receivers log late)
        k = next((i for i, r in enumerate(recvs) if i not in used and r['text'][:20] == s['text'][:20]
                  and 0 <= (local(r['t']) - local(s['t'])).total_seconds() <= 120), None)
        if k is not None: used.add(k); sock[recvs[k]['sock']] = s['frm']
        s['k'] = k
    byname = {}
    for n in sorted(nodes.values(), key=lambda n: not n['live']): byname.setdefault(n['name'], n['id'])
    who = lambda addr: sock.get(addr) or byname.get(addr) or addr
    for s in sends:
        k = s['k']
        edges.append({'t': s['t'], 'from': s['frm'], 'to': recvs[k]['to'] if k is not None else who(s['to']), 'text': s['text'],
                      'lag': round((local(recvs[k]['t']) - local(s['t'])).total_seconds(), 1) if k is not None else None,
                      'state': 'ok' if k is not None else ('error' if s['err'] else 'lost')})
    edges += [{'t': r['t'], 'from': sock.get(r['sock']) or who(r['from']), 'to': r['to'], 'text': r['text'], 'state': 'nosend'}
              for i, r in enumerate(recvs) if i not in used]
    for s in sends:                        # unnamed session (no agent-name, not live): use the from-name receivers saw
        if s['k'] is not None and nodes[s['frm']]['name'] == s['frm'][:8]: nodes[s['frm']]['name'] = recvs[s['k']]['from']
    line, merged = {}, {}                  # one node per line: sessions sharing name + cwd (each /clear = new session) merge
    for n in nodes.values(): line.setdefault((n['name'], n['cwd']), []).append(n)
    for (name, cwd), ns in line.items():
        lv = [n for n in ns if n['live']]; key = name + ' @ ' + (cwd or '?')
        m = merged[key] = {'id': key, 'name': name, 'cwd': cwd, 'live': bool(lv), 'clash': False, 'sessions': len(ns),
                           'status': 'busy' if any(n['status'] == 'busy' for n in lv) else 'idle' if lv else 'gone',
                           'sids': [n['id'] for n in lv[:1]] + [n['id'] for n in ns if not n['live']]}   # the page opens a node by sid (#34)
        for n in ns: n['to'] = key
        for n in lv[1:]:                   # two live sessions answering to one name at once: keep apart, flag it
            merged[n['id']] = dict(n, clash=True, sessions=1, sids=[n['id']]); n['to'] = n['id']; m['clash'] = True
    for e in edges:
        for k in ('from', 'to'):
            if e[k] in nodes: e[k] = nodes[e[k]]['to']
    nodes = merged
    for n in nodes.values(): n['ws'] = ws_of(n['cwd'], roots)
    edges += dispatches(day, W, nodes)
    edges.sort(key=lambda e: e['t']); win = dt.timedelta(minutes=15); now = dt.datetime.now().astimezone()
    for e in edges:                        # delivered, not itself a reply, and nothing came back within 15 min
        if e['state'] != 'ok': continue
        T = local(e['t']); back = [local(f['t']) for f in edges if f['from'] == e['to'] and f['to'] == e['from'] and f['state'] != 'dispatch']
        if now - T > win and not any(T - win <= b <= T + win for b in back): e['state'] = 'noreply'
    for e in edges:                        # an address no session answered to: a ghost node outside every workspace
        for k in ('from', 'to'): nodes.setdefault(e[k], {'id': e[k], 'name': e[k], 'cwd': None, 'ws': None, 'live': False,
                                                         'clash': False, 'sessions': 0, 'status': 'gone', 'sids': []})
    if wsf:                                # one workspace: its nodes, the edges touching them, and their far ends
        edges = [e for e in edges if wsf in (nodes[e['from']]['ws'], nodes[e['to']]['ws'])]
        keep = {n['id'] for n in nodes.values() if n['ws'] == wsf} | {e[k] for e in edges for k in ('from', 'to')}
        nodes = {k: n for k, n in nodes.items() if k in keep}
    return {'day': str(day), 'ws': wsf, 'nodes': list(nodes.values()), 'edges': edges}

def dispatches(day, W, nodes):
    """'- HH:MM · 派工 · A → B · …' lines of each workspace's _beacons/log-<day>.md, A and B being roles of that workspace"""
    out = []
    for k, w in W.items():
        p = os.path.join(w.get('root') or '', '_beacons', f'log-{day}.md')
        if not os.path.exists(p): continue
        cwd_of = {l.get('role'): os.path.normpath(os.path.join(w['root'], l.get('cwd') or '.')) for l in w.get('lines') or []}
        cwd_of.setdefault('controller', os.path.normpath(w['root']))
        def node(role):
            cwd = cwd_of.get(role) or os.path.normpath(os.path.join(w['root'], role))
            hit = sorted((n for n in nodes.values() if n['cwd'] and os.path.normpath(n['cwd']) == cwd), key=lambda n: not n['live'])
            if hit: return hit[0]['id']
            key = role + ' @ ' + cwd           # the line is gone (or never ran today): keep the dispatch visible
            nodes.setdefault(key, {'id': key, 'name': role, 'cwd': cwd, 'ws': k, 'live': False, 'clash': False, 'sessions': 0, 'status': 'gone', 'sids': []})
            return key
        try: rows = open(p, encoding='utf-8', errors='replace').read().splitlines()
        except OSError: continue
        for l in rows:
            m = DISPATCH.match(l)
            if not m: continue
            t = dt.datetime.combine(day, dt.time.fromisoformat(m.group(1))).astimezone()
            out.append({'t': t.astimezone(dt.timezone.utc).isoformat().replace('+00:00', 'Z'), 'from': node(m.group(2)), 'to': node(m.group(3)),
                        'text': (m.group(4) or '')[:40], 'state': 'dispatch'})
    return out

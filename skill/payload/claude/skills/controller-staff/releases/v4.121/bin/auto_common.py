"""auto_common —— auto-pick / auto-verify 共用(B143 F-a 自动挡首版,2026-11-07)

自改闭环形态(head plans/self-iteration-design_2026-11-07.md §7-8):自派单只改开发头 reference/bin/,
跑 release-smoke head + metrics --against,不发版;退回 = 改前 tar 还原范围内文件。
"""
import datetime, fnmatch, hashlib, io, os, re, subprocess, tarfile

ME = os.path.realpath(__file__)
SKILL = os.path.dirname(ME)
for cut in ('/releases/', '/reference/bin'):
    if cut in SKILL: SKILL = SKILL.split(cut)[0]; break
SKILL = os.environ.get('CS_SKILL_ROOT', SKILL)
BIN = os.path.join(SKILL, 'reference', 'bin')
FROZEN = os.path.join(SKILL, 'reference', 'frozen.txt')
TEMPLATE = os.path.join(SKILL, 'reference', 'templates', 'auto-order.md')
METRICS_OK = ('M1', 'M4', 'M6')          # 首版只认这三个(§7-8;M2 要人审,M3/M5 不收)
LEDGER_HDR = '# date\tB\torder\ttar\tresult\tmetrics\tnote\n'
DECISIVE = ('ok', 'rollback')            # 算「连续 rollback」时只看这两种;none = 单没动过,不算


def today(arg=None):
    return arg or os.environ.get('AUTO_TODAY') or datetime.date.today().isoformat()


def find_root(start=None):
    """往上找含 _beacons/controller.md 的目录 = 工作区根(总控目录)。"""
    d = os.path.realpath(start or os.getcwd())
    while d != '/':
        if os.path.isfile(os.path.join(d, '_beacons', 'controller.md')): return d
        d = os.path.dirname(d)
    return None


def auto_dir(root): return os.path.join(root, 'plans', 'auto')
def ledger_path(root): return os.path.join(auto_dir(root), 'ledger.tsv')


def ledger_rows(root):
    p = ledger_path(root)
    if not os.path.isfile(p): return []
    rows = []
    for l in open(p, encoding='utf-8'):
        if l.startswith('#') or not l.strip(): continue
        c = l.rstrip('\n').split('\t') + [''] * 7
        rows.append(dict(zip(('date', 'B', 'order', 'tar', 'result', 'metrics', 'note'), c[:7])))
    return rows


def ledger_add(root, **kw):
    p = ledger_path(root); os.makedirs(os.path.dirname(p), exist_ok=True)
    new = not os.path.isfile(p)
    with open(p, 'a', encoding='utf-8') as f:
        if new: f.write(LEDGER_HDR)
        f.write('\t'.join(str(kw.get(k, '')).replace('\t', ' ').replace('\n', ' ')
                          for k in ('date', 'B', 'order', 'tar', 'result', 'metrics', 'note')) + '\n')


def halt_state(rows):
    """→ (halted 行或 None, 上次 resume 之后的决定性结果列表)"""
    after = []
    halted = None
    for r in rows:
        if r['result'] == 'resume': halted, after = None, []
        elif r['result'] == 'halt': halted = r
        elif r['result'] in DECISIVE: after.append(r['result'])
    return halted, after


def frozen_files():
    """frozen.txt 的条目 → 规范化的路径(去 @段;~ 展开;相对 skill 根)。目录条目以 / 结尾。"""
    out = []
    for l in open(FROZEN, encoding='utf-8'):
        l = re.sub(r'\s+#.*$', '', l).strip()
        if not l or l.startswith('#'): continue
        e = l.split('@', 1)[0]
        p = os.path.expanduser(e) if e.startswith('~') else os.path.join(SKILL, e)
        out.append(p.rstrip('/') + ('/' if os.path.isdir(p) else ''))
    return out


def is_frozen(rel):
    """rel = 相对 skill 根的路径(如 reference/bin/x)。整文件或整目录命中 ⇒ True(带 @段 的文件也整个算冻结,宁严)。"""
    p = os.path.join(SKILL, rel)
    for f in frozen_files():
        if p == f.rstrip('/') or (f.endswith('/') and p.startswith(f)): return True
    return False


def bin_files(bindir=BIN):
    """开发头 bin 下的文件(相对 bin;跳过 __pycache__ 与 *.pyc)→ {name: sha256}"""
    out = {}
    for dp, dn, fn in os.walk(bindir):
        dn[:] = [d for d in dn if d != '__pycache__']
        for n in fn:
            if n.endswith('.pyc'): continue
            full = os.path.join(dp, n)
            rel = os.path.relpath(full, bindir)
            if os.path.islink(full): out[rel] = 'link:' + os.readlink(full); continue
            out[rel] = hashlib.sha256(open(full, 'rb').read()).hexdigest()
    return out


def tar_bin(tar_path, bindir=BIN):
    """开发头 bin → tar.gz(成员名 bin/<rel>;不收 __pycache__)"""
    os.makedirs(os.path.dirname(tar_path), exist_ok=True)
    def filt(ti):
        if '__pycache__' in ti.name.split('/') or ti.name.endswith('.pyc'): return None
        return ti
    with tarfile.open(tar_path, 'w:gz') as t:
        t.add(bindir, arcname='bin', filter=filt)


def tar_members(tar_path):
    """→ {rel: (sha256 或 link:目标, TarInfo, bytes|None)}"""
    out = {}
    with tarfile.open(tar_path, 'r:gz') as t:
        for ti in t.getmembers():
            if not ti.name.startswith('bin/') or ti.isdir(): continue
            rel = ti.name[4:]
            if ti.issym(): out[rel] = ('link:' + ti.linkname, ti, None); continue
            data = t.extractfile(ti).read()
            out[rel] = (hashlib.sha256(data).hexdigest(), ti, data)
    return out


def sh(cmd, cwd, env=None, timeout=600):
    e = dict(os.environ, **(env or {}))
    try:
        r = subprocess.run(cmd, cwd=cwd, env=e, capture_output=True, text=True, timeout=timeout)
        return r.returncode, r.stdout + r.stderr
    except subprocess.TimeoutExpired:
        return 124, f'超时 {timeout}s'


def metric_summary(out, ids):
    """metrics 输出 → 「M6 0→1 · G 1」式短串"""
    parts = []
    for i in ids:
        m = re.search(rf'^{i}\s+.*?=\s*(\S+)(.*)$', out, re.M)
        if not m: continue
        arrow = re.search(r'改善\S*\s+([^\s=]+?→[^\s(（]+)', m[2])   # 只取指标自己的前→后;守恒破时 metrics 不打这段
        parts.append(f'{i} {arrow[1] if arrow else m[1]}' + (' ✗守恒破' if '守恒破' in m[2] else ''))
    return ' · '.join(parts)

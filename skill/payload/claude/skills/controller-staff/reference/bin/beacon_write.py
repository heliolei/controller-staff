"""beacon_write.py — JSON 信标的保形写回(自 ~/workspace/wt/bin 收入 skill,2026-09-09;md 信标不用它,按 PROTOCOL §3.4 三步)。
保形 = 序列化参数与尾换行逐字节复现原文;复现不了就 ABORT,目标文件一个字节不动。
入口(v4.35 B99 起,推荐只用前两个):
  set_key(fn, key, value)   改一个键(顶层;key 含 '.' 且顶层无此字面键 ⇒ 按 a.b.c 点路径,缺的中间层建空 dict)
  update(fn, mutate)        mutate(d) 原地改或返回新 dict;读 str → detect → mutate → 写 fn.tmp → os.replace(原子)
  write(fn, order, archive_key)  把 current_assignment 整块归档到 archive_key 再换成 order(经 update 实现)
  detect(raw, d)            raw 必须是 str(open(fn, encoding='utf-8').read()),不是 bytes
命令行:python3 -I beacon_write.py set-key <fn> <key> <json值>
⛔ 手写时别把 open(fn,'w'/'wb').write(...) 写成一个表达式:open 在参数求值前已截断文件(B99:controller.json 被截成 0 字节)。"""
import json, datetime, os, sys

_COMBOS = [(ea, ind, sk, nl) for ea in (False, True) for ind in (2, 4, 1, "\t")
           for sk in (False, True) for nl in ("", "\n")]

def detect(raw, d):
    if not isinstance(raw, str):
        raise TypeError(f"raw must be str, got {type(raw).__name__}: open the beacon with "
                        f"encoding='utf-8', not 'rb'")
    for ea, ind, sk, nl in _COMBOS:
        if json.dumps(d, ensure_ascii=ea, indent=ind, sort_keys=sk) + nl == raw:
            return dict(ensure_ascii=ea, indent=ind, sort_keys=sk), nl
    tried = "ensure_ascii∈{False,True} × indent∈{2,4,1,'\\t'} × sort_keys∈{False,True} × 尾换行∈{'','\\n'}"
    raise SystemExit(f"ABORT: no serializer reproduces the beacon byte-for-byte; target untouched.\n"
                     f"  len(raw)={len(raw)} head={raw[:40]!r} trailing_newline={raw.endswith(chr(10))}\n"
                     f"  tried {len(_COMBOS)} combos: {tried}\n"
                     f"  ⇒ 文件被手改过格式(缩进 / 键序 / 转义);先人工核对,别强写")

def update(fn, mutate):
    with open(fn, encoding='utf-8') as f:
        raw = f.read()
    d = json.loads(raw)
    kw, nl = detect(raw, d)                      # 失败即抛,目标文件尚未打开写
    r = mutate(d)
    if r is not None:
        d = r
    out = json.dumps(d, **kw) + nl
    tmp = fn + '.tmp'
    try:
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(out)
            f.flush(); os.fsync(f.fileno())
        try:
            os.chmod(tmp, os.stat(fn).st_mode & 0o7777)
        except OSError:
            pass
        os.replace(tmp, fn)
    except BaseException:
        try: os.unlink(tmp)
        except FileNotFoundError: pass
        raise
    return kw, nl

def set_key(fn, key, value):
    def m(d):
        if key in d or '.' not in key:
            d[key] = value; return
        *path, last = key.split('.')
        cur = d
        for p in path:
            nxt = cur.setdefault(p, {})
            if not isinstance(nxt, dict):
                raise TypeError(f"{key}: '{p}' is {type(nxt).__name__}, not an object")
            cur = nxt
        cur[last] = value
    return update(fn, m)

def write(fn, order, key):
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    def m(d):
        assert key not in d, f"{key} already in {fn}"
        d[key] = {"_note": f"{now} 控制器派新单前整块归档的上一份 current_assignment（未删任何键）", **d['current_assignment']}
        d['current_assignment'] = order
        d['updated_at'] = f"{now} controller: dispatched {order['issue'][:14]}; previous archived under {key}"
    kw, nl = update(fn, m)
    print(fn, "written with", kw, repr(nl), "; archived ->", key)

if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) == 4 and a[0] == 'set-key':
        try:
            v = json.loads(a[3])
        except json.JSONDecodeError as e:
            sys.exit(f"ABORT: <json值> is not JSON ({e}); a string needs quotes: '\"text\"'")
        kw, nl = set_key(a[1], a[2], v)
        print(a[1], "set", a[2], "with", kw, repr(nl))
    else:
        sys.exit("usage: python3 -I beacon_write.py set-key <fn> <key> <json值>")

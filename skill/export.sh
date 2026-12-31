#!/usr/bin/env bash
# export.sh — run on the source machine (Linux). Copies the controller-staff suite out of the canonical
# ~/.claude into ./payload/ (read-only on the source), writes payload/MANIFEST (type, mode, sha256, path),
# payload/VERSION and payload/settings-hooks.json (only the cs-guard hook entries of settings.json).
# The payload is an EXPORT: never edit it by hand, re-run this script instead.
# The export is scrubbed on the way out (the source is never changed):
#   - after export, before publishing: run ./dirname-sweep (real directory names of this machine still in the payload)
#   - left out: the controller-staff CHANGELOG (replaced by a version list), two machine-bound test scripts
#     (LOCAL_ONLY_BIN), earlier pinned releases, the instance registry releases/instances.tsv, releases/history.log, and three
#     internal notes (see the rsync below); the release `current` points at is kept (scrubbed like everything else);
#   - every UTF-8 text file goes through the rules of $CS_EXPORT_SCRUB (default ~/.config/controller-staff/export-scrub.tsv,
#     kept outside this repo because it names what it removes). Rules match literal text unless marked `re`; a rule that
#     should have replaced something and did not, or a `deny` pattern still found afterwards, refuses the export.
#     CS_EXPORT_RULE_REPORT=<file> writes the per-rule hit table there;
#   - a refused or failed export keeps the previous payload: the new one is built in a temp dir and swapped in at the end;
#   - the payload's reference/frozen.sha256 is recomputed for the scrubbed files, with the algorithm of release-smoke.
#   - those sums (and the cs-guard baseline) are only recomputed when the source matches its own: a guard or frozen file
#     changed since the last accept refuses the export (exit 4), so a payload never vouches for an unaccepted change.
#     The sums of the pinned release (its MANIFEST) likewise: a file changed, removed or added there refuses it (exit 4).
#   - what is copied live (all but the pinned release) must still be the release it is labelled with: see "The label on the
#     export" below (exit 4).
#   CS_EXPORT_SCRUB=none exports without rules (only for a machine that has nothing private in ~/.claude).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=${CLAUDE_HOME:-$HOME/.claude}
OUT=$HERE/payload
SKILLS="controller-staff boot save story"
SCRUB=${CS_EXPORT_SCRUB:-$HOME/.config/controller-staff/export-scrub.tsv}
[[ $SCRUB == none || -f $SCRUB ]] || { echo "export: scrub table $SCRUB not found (set CS_EXPORT_SCRUB, or =none on a clean machine)" >&2; exit 1; }

for s in $SKILLS; do [[ -d $SRC/skills/$s ]] || { echo "export: missing $SRC/skills/$s" >&2; exit 1; }; done
[[ -d $SRC/tools/cs-guard ]] || { echo "export: missing $SRC/tools/cs-guard" >&2; exit 1; }

# The guard baselines shipped with the payload are recomputed below for the scrubbed files. That must never launder a
# change nobody accepted on this machine: compare the source with its own baselines first, and refuse on any difference.
python3 - "$SRC/tools/cs-guard" <<'PY' || exit 4
import hashlib, json, os, sys
d = sys.argv[1]; f = os.path.join(d, "integrity-baseline.json")
if not os.path.isfile(f): sys.exit("export: %s is missing: run `integrity --accept` yourself first" % f)
bad = []
for n, e in json.load(open(f, encoding="utf-8")).get("scripts", {}).items():
    p = os.path.join(d, n)
    if not os.path.isfile(p) or hashlib.sha256(open(p, "rb").read()).hexdigest() != e.get("sha256"): bad.append(n)
if bad: sys.exit("export: cs-guard changed since the last `integrity --accept`, export refused: " + ", ".join(bad))
PY
# The same for the frozen files, whose sums are recomputed below too. The checker is itself a frozen file: its own sum is
# compared first, and a missing checker refuses the export instead of skipping the check.
CSK=$SRC/skills/controller-staff
if [[ -f $CSK/reference/frozen.txt ]]; then
  smk=$CSK/reference/bin/release-smoke
  want=$(awk '$2 == "reference/bin/release-smoke" {print $1; exit}' "$CSK/reference/frozen.sha256" 2>/dev/null || true)
  got=$(python3 -c 'import hashlib, sys; print(hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest())' "$smk" 2>/dev/null || true)
  [[ -n $got && $got == "$want" ]] || { echo "export: reference/bin/release-smoke is missing or differs from reference/frozen.sha256, export refused" >&2; exit 4; }
  fz=$(CS_SKILL_ROOT=$CSK bash "$smk" --frozen-only 2>&1) || { echo "export: frozen files differ from reference/frozen.sha256, export refused:" >&2; echo "$fz" >&2; exit 4; }
fi

# The same for the pinned release that goes along: its MANIFEST is recomputed below too. bin/ must hold exactly the files
# MANIFEST lists, with those sums (links between them are not listed: `release` writes regular files only). A MANIFEST
# rewritten to match a changed file is caught by the frozen baseline, which keeps the sum of every release's MANIFEST
# since it was first seen; it has no entry yet for a release made a moment ago, nor on a machine without that baseline.
CUR=$(readlink "$SRC/skills/controller-staff/releases/current" 2>/dev/null || true); CUR=${CUR%/}; CUR=${CUR##*/}
[[ -n $CUR && -d $SRC/skills/controller-staff/releases/$CUR/bin ]] || { echo "export: no current release under $SRC/skills/controller-staff/releases" >&2; exit 1; }
python3 - "$CSK/releases" "$CUR" <<'PY' || exit 4
import hashlib, json, os, re, sys
rel, cur = sys.argv[1], sys.argv[2]
d = os.path.join(rel, cur); b = os.path.join(d, "bin"); mf = os.path.join(d, "MANIFEST"); basef = os.path.join(rel, ".frozen-baseline.json")
def sha(p): return hashlib.sha256(open(p, "rb").read()).hexdigest()
def refuse(what):
    sys.exit("export: pinned release %s, export refused: %s\n  A release is never edited in place: restore %s from a backup, or make a new release "
             "(`release`) and export that. Do not rewrite MANIFEST to fit." % (cur, what, d))
if os.path.islink(mf) or not os.path.isfile(mf): refuse("MANIFEST is missing")
want, bad = {}, []
for i, l in enumerate(open(mf, encoding="utf-8", errors="replace").read().splitlines(), 1):
    m = re.fullmatch(r"([0-9a-f]{64})  ([^/]+)", l)
    if not m or m.group(2) in want: bad.append("MANIFEST line %d is not readable" % i)
    else: want[m.group(2)] = m.group(1)
for n, h in want.items():
    p = os.path.join(b, n)
    if os.path.islink(p) or not os.path.isfile(p): bad.append("bin/%s is missing" % n)
    elif sha(p) != h: bad.append("bin/%s differs from MANIFEST" % n)
for n in sorted(os.listdir(b)):
    p = os.path.join(b, n)
    if n in want or n == "__pycache__" or n.endswith(".pyc") or n == ".DS_Store": continue      # the last three are not exported
    if not (os.path.islink(p) and os.readlink(p) in want): bad.append("bin/%s is not in MANIFEST" % n)
bad += ["%s does not belong in a release" % n for n in sorted(os.listdir(d)) if n not in ("bin", "MANIFEST", "RELEASED", ".DS_Store")]
if bad: refuse("; ".join(bad))
if os.path.isfile(basef):
    try: h = json.load(open(basef, encoding="utf-8")).get("manifests", {}).get(cur)
    except (ValueError, AttributeError) as e: sys.exit("export: %s is not readable (%s), export refused" % (basef, e))
    if h and h != sha(mf): refuse("MANIFEST itself was changed after the release (differs from %s)" % basef)
PY

# build next to the old payload and swap it in only at the very end: a refused or failed export leaves the previous
# payload (and the git checkout) exactly as it was, so sync.sh never meets a half-deleted skill/payload
FINAL=$OUT
OUT=$(mktemp -d "$HERE/.payload-new.XXXXXX")
trap 'rm -rf "$OUT"' EXIT
mkdir -p "$OUT/claude/skills" "$OUT/claude/tools"
# bin/ files that only make sense on the development machine: their test data are lifted from its real sessions and
# directories. Left out of reference/bin/ and of the pinned release's bin/ (and of that release's MANIFEST).
LOCAL_ONLY_BIN=(pending-remind-smoke reorg-test)
EXC=(--exclude '__pycache__/' --exclude '*.pyc' --exclude '.DS_Store' --exclude '*.jsonl' --exclude '*.bak*' --exclude '*.tar*' --exclude '*.tgz')
# controller-staff: releases/ (pinned history, instances.tsv, history.log) stays on the source machine, except the release
# `current` points at: promote (and the board's start page) work from a pinned release only, and an update must not
# remove `current` from a machine that has it, so the payload always carries it.
# Internal notes that are not part of the published workflow stay too.
rsync -a "${EXC[@]}" --exclude '/releases/' --exclude '/reference/postmortems.md' --exclude '/reference/appendix-hpc.md' \
  --exclude '/reference/mao-method-checklist.md' "${LOCAL_ONLY_BIN[@]/#/--exclude=/reference/bin/}" \
  "$SRC/skills/controller-staff/" "$OUT/claude/skills/controller-staff/"
mkdir -p "$OUT/claude/skills/controller-staff/releases"
rsync -a "${EXC[@]}" "$SRC/skills/controller-staff/releases/$CUR" "$OUT/claude/skills/controller-staff/releases/"
for f in "${LOCAL_ONLY_BIN[@]}"; do rm -f "$OUT/claude/skills/controller-staff/releases/$CUR/bin/$f"; done
ln -s "$CUR" "$OUT/claude/skills/controller-staff/releases/current"
for s in boot save story; do rsync -a "${EXC[@]}" "$SRC/skills/$s/" "$OUT/claude/skills/$s/"; done
# controller-staff/CHANGELOG.md is the maintainers' working log (incidents, rulings, day-to-day context): it is not
# published. The payload gets a stand-in with "## <version> · <date>" lines only, plus, for the newest 6 versions (all the
# board's update dialog shows), the heading's own sentence when nothing private is found in it: no scrub or deny pattern
# of the table, no path, backlog or issue number, address, or name dirname-sweep knows. Otherwise it is left out. stdout says
# which went in; those checks are all there is before sync.sh pushes. The tools that read the CHANGELOG
# (release / upgrade / rollback / release-status: `head_ver`) only need the first `## vX.Y` heading.
# The same holds for every other skill's CHANGELOG (story: rollback paths into the maintainers' workspace).
for cl in "$OUT"/claude/skills/*/CHANGELOG.md; do
python3 - "$SRC/skills/$(basename "$(dirname "$cl")")/CHANGELOG.md" "$cl" "$(basename "$(dirname "$cl")")" "$SCRUB" "$HERE/dirname-sweep" <<'PY' || exit 1
import os, re, subprocess, sys, tempfile
src, dst, name, table, sweep = sys.argv[1:6]
rows, said = [], {}      # said: row number -> the sentence of that heading
for l in open(src, encoding="utf-8"):
    m = re.match(r"^## (v[0-9]+(?:\.[0-9]+)*)\b", l)
    if m:
        d = re.search(r"\b(20[0-9]{2}-[0-9]{2}-[0-9]{2})\b", l)
        rows.append("## %s%s" % (m.group(1), " · " + d.group(1) if d else ""))
        t = re.search(r"\s(?:——|--)\s*(.+)$", l.rstrip("\n")) if d and name == "controller-staff" and len(rows) <= 6 else None
        if t: said[len(rows) - 1] = re.sub(r"\s*[（(]B[0-9]+[^（()）]*[）)]\s*$", "", t.group(1)).strip()
if not rows: sys.exit("export: no '## vX.Y' heading in %s" % src)
if said:
    private = [re.compile(r"[~\\@]|/(?=\S)|(?<=\S)/|\bB[0-9]|#[0-9]")]
    for l in open(table, encoding="utf-8") if table != "none" else ():
        c = l.rstrip("\n").split("\t")
        if len(c) < 2 or c[0] not in ("lit", "ci", "re", "deny"): continue      # the scrub below checks the table itself
        try: private.append(re.compile(c[1] if c[0] in ("re", "deny") else re.escape(c[1]), re.I if c[0] == "ci" else 0))
        except re.error: pass
    # each sentence twice, as it is and with only its ASCII: a name written against Chinese characters has no \b beside it
    both = {i: t + "\n" + re.sub(r"[^\x00-\x7f]", " ", t) for i, t in said.items()}
    out = {i: "text" for i, t in said.items() if not t or any(r.search(both[i]) for r in private)}
    # the names of this machine: one file per sentence. No sweep, or one that did not finish, leaves every sentence out
    with tempfile.TemporaryDirectory() as td:
        for i, t in both.items():
            with open(os.path.join(td, "row%d" % i), "w", encoding="utf-8") as f: f.write(t)
        r = subprocess.run([sys.executable, sweep, td], capture_output=True, text=True)
    if not re.search(r"^dirname-sweep: \d+ name\(s\)", r.stdout, re.M): out = dict.fromkeys(said, "no dirname-sweep")
    else: out.update((int(i), "name") for i in re.findall(r"^    row(\d+) ×", r.stdout, re.M) if int(i) not in out)
    for i, t in sorted(said.items()):
        if i not in out: rows[i] += " —— " + t
        print("--- CHANGELOG %s: %s" % (rows[i][3:].split(" ")[0], "left without its sentence (%s)" % out[i] if i in out else t))
with open(dst, "w", encoding="utf-8") as f:
    f.write("# " + name + " — versions\n\nThe detailed change history is the maintainers' internal working log and is not "
            "published with this export.\nOnly version numbers and release dates are listed here%s.\n\n"
            % (", with one line on what changed for some of the newest" if name == "controller-staff" else "")
            + "\n".join(rows) + "\n")
PY
done
rsync -a "${EXC[@]}" "$SRC/tools/cs-guard/" "$OUT/claude/tools/cs-guard/"

# The label on the export is the current release, but only that release's bin/ is a snapshot; the rest is copied live. So
# refuse what is provably not that version: a CHANGELOG head that names another one, a reference/bin that differs from the
# pinned bin/, a file written after the release was made. This looks at the copy just taken (rsync kept the times), so an
# edit during the export counts too. CHANGELOGs are replaced by a version list, and the two baselines are rewritten by an
# accept, which may come after the release: their time says nothing. Not caught: an edit begun before the release and
# still unfinished, or a file removed since; sync.sh names every such file that changed.
python3 - "$OUT/claude" "$CUR" "$CSK" <<'PY' || exit 4
import os, re, sys
root, cur, src = sys.argv[1], sys.argv[2], sys.argv[3]
skill = os.path.join(root, "skills", "controller-staff"); head = os.path.join(skill, "reference", "bin"); pin = os.path.join(skill, "releases", cur, "bin")
def refuse(what):
    sys.exit("export: not release %s, export refused: %s\n  Finish the change, give it a version in the CHANGELOG and `release` that; "
             "or put the file back as it was released." % (cur, what))
m = re.search(r"^## (v[0-9]+(?:\.[0-9]+)+)", open(os.path.join(src, "CHANGELOG.md"), encoding="utf-8").read(), re.M)
if not m or m.group(1) != cur: refuse("the CHANGELOG head is %s" % (m.group(1) if m else "missing"))
def body(p):
    if os.path.islink(p): return "link " + os.readlink(p)
    return open(p, "rb").read() if os.path.isfile(p) else None
bad = ["reference/bin/%s differs from the release" % n for n in sorted(set(os.listdir(head)) | set(os.listdir(pin)))
       if body(os.path.join(head, n)) != body(os.path.join(pin, n))]
if bad: refuse("; ".join(bad))
stamp = os.path.join(skill, "releases", cur, "RELEASED")
if not os.path.isfile(stamp): refuse("releases/%s/RELEASED is missing" % cur)
t = os.stat(stamp).st_mtime_ns; late = []
for d, dirs, files in os.walk(root):
    if d == skill: dirs.remove("releases")
    for n in files:
        p = os.path.join(d, n)
        if n not in ("CHANGELOG.md", "frozen.sha256", "integrity-baseline.json") and os.lstat(p).st_mtime_ns > t:
            late.append(os.path.relpath(p, root))
if late: refuse("written after the release was made: " + ", ".join(sorted(late)))
PY

# scrub, then recompute the payload's frozen sums; any failure leaves the previous payload in place (see the EXIT trap)
python3 - "$SCRUB" "$OUT/claude" "${CS_EXPORT_RULE_REPORT:-}" <<'PY' || exit 3
import fnmatch, hashlib, os, re, sys
table, root, report = sys.argv[1], sys.argv[2], sys.argv[3]
skill = os.path.join(root, "skills", "controller-staff")

# 1. the table, one rule per line, TAB-separated:  <kind> <pattern> [<replacement> [<scope>]]
#    kind  lit  pattern is literal text (the default way: brackets, dots, parentheses mean themselves)
#          ci   literal text, case ignored
#          re   python regex; the replacement is a regex template (\1 …); a regex rule that replaces nothing fails
#          deny python regex that must not match anywhere after the rules ran
#    replacement "@<file>" = the content of that file (relative to the table's folder); scope = a glob on the payload
#    path (default: every file). A lit / ci rule whose text is in the source but that replaced nothing fails too
#    (an earlier rule ate it, or it is broken): every rule must do work, so a dead rule cannot hide a leak.
rules, deny = [], []
if table != "none":
    tdir = os.path.dirname(os.path.realpath(table))
    for n, line in enumerate(open(table, encoding="utf-8"), 1):
        line = line.rstrip("\n")
        if not line.strip() or line.lstrip().startswith("#"): continue
        col = line.split("\t")
        kind = col[0]
        if kind not in ("lit", "ci", "re", "deny") or len(col) < 2 or (kind != "deny" and len(col) < 3) or len(col) > 4:
            sys.exit("export: %s:%d is not <lit|ci|re|deny><TAB><pattern>[<TAB><replacement>[<TAB><scope>]]" % (table, n))
        pat = col[1]; rep = col[2] if len(col) > 2 else ""; scope = col[3] if len(col) > 3 else "*"
        if rep.startswith("@"):
            fn = os.path.join(tdir, rep[1:])
            if not os.path.isfile(fn): sys.exit("export: %s:%d replacement file %s not found" % (table, n, fn))
            rep = open(fn, encoding="utf-8").read()
        try:
            if kind in ("re", "deny"): rx = re.compile(pat)
            elif kind == "ci": rx = re.compile(re.escape(pat), re.I)
            else: rx = re.compile(re.escape(pat))
        except re.error as e: sys.exit("export: %s:%d bad regex (%s)" % (table, n, e))
        if kind == "deny": deny.append(rx)
        else: rules.append({"line": n, "kind": kind, "rx": rx, "rep": rep, "scope": scope, "hits": 0, "src": 0, "files": 0})
    if not rules or not deny:      # an empty or truncated table must not pass for a scrub: rather no export than a leak
        sys.exit("export: %s has %d rule(s) and %d deny pattern(s); both must be at least 1" % (table, len(rules), len(deny)))

def texts():
    """(path, text) of every regular UTF-8 file without NUL bytes; symlinks and binary files are skipped"""
    for d, dirs, files in os.walk(root):
        dirs.sort()
        for f in sorted(files):
            p = os.path.join(d, f)
            if os.path.islink(p): continue
            raw = open(p, "rb").read()
            if b"\0" in raw: continue
            try: yield p, raw.decode("utf-8")
            except UnicodeDecodeError: pass

def in_scope(r, rel): return r["scope"] == "*" or fnmatch.fnmatch(rel, r["scope"])

hits = changed = 0
for p, txt in list(texts()):
    rel = os.path.relpath(p, root); new = txt
    for r in rules:
        if not in_scope(r, rel): continue
        if r["kind"] != "re": r["src"] += len(r["rx"].findall(txt))      # how often its text is in the untouched source
        if r["kind"] == "re": new, k = r["rx"].subn(r["rep"], new)
        else: new, k = r["rx"].subn(lambda m, x=r["rep"]: x, new)
        r["hits"] += k; r["files"] += 1 if k else 0; hits += k
    if new != txt:
        mode = os.stat(p).st_mode
        os.chmod(p, mode | 0o200)
        with open(p, "w", encoding="utf-8", newline="") as fh: fh.write(new)
        os.chmod(p, mode); changed += 1

# per-rule report: line of the table, kind, replacements, files, occurrences in the source (lit / ci); no pattern text
dead = [r for r in rules if r["hits"] == 0 and (r["kind"] == "re" or r["src"] > 0)]
# a scoped lit / ci rule names private text; the same text left in files outside its scope is a leak, not a choice
outside = ["table line %d: %s" % (r["line"], os.path.relpath(p, root)) for r in rules if r["kind"] in ("lit", "ci") and r["scope"] != "*"
           for p, txt in texts() if not in_scope(r, os.path.relpath(p, root)) and r["rx"].search(txt)]
if outside:
    sys.exit("export: scoped rule text still present outside its scope, export refused:\n  " + "\n  ".join(outside[:40]))
rows = ["%4d  %-3s  %6d  %5d  %6s  %s" % (r["line"], r["kind"], r["hits"], r["files"], "-" if r["kind"] == "re" else r["src"],
        "DEAD" if r in dead else ("not in source" if r["hits"] == 0 else "ok")) for r in rules]
head = "line kind  hits  files  source  state"
if report:
    with open(report, "w", encoding="utf-8") as fh: fh.write(head + "\n" + "\n".join(rows) + "\n")
left = ["%s:%d" % (os.path.relpath(p, root), i) for p, txt in texts() for i, l in enumerate(txt.splitlines(), 1)
        if any(rx.search(l) for rx in deny)]
print("--- scrub: %d replacement(s) in %d file(s) · %d rule(s), %d dead, %d not in source%s" % (
    hits, changed, len(rules), len(dead), sum(1 for r in rules if r["hits"] == 0 and r not in dead),
    "" if table != "none" else " (CS_EXPORT_SCRUB=none)"))
if dead:
    sys.exit("export: %d rule(s) of %s replaced nothing although they must (regex rule, or text present in the source):"
             " table line(s) %s; export refused\n%s" % (len(dead), table, ", ".join(str(r["line"]) for r in dead), head + "\n" + "\n".join(rows)))
if left:
    sys.exit("export: %d line(s) still match a deny pattern of %s, export refused:\n  %s" % (len(left), table, "\n  ".join(left[:40])))

# 2. frozen sums of the scrubbed files: same algorithm as the skill's release-smoke (entry_path / entry_sum), so the
#    frozen check on a target machine compares like with like. `~/.claude/…` = this payload; any other `~/…` or
#    absolute entry is outside the export and reads MISSING, as it will on a machine that does not have it.
frozen, fsum = os.path.join(skill, "reference", "frozen.txt"), os.path.join(skill, "reference", "frozen.sha256")
if os.path.isfile(frozen):
    def path_of(e):
        e = e.rsplit("@", 1)[0] if "@" in e else e
        if e.startswith("~/.claude/"): return os.path.join(root, e[len("~/.claude/"):])
        if e.startswith("~/") or e.startswith("/"): return None
        return os.path.join(skill, e)
    def lines_upto(p, rx_end, rx_start=None):
        out, on = [], rx_start is None
        for l in open(p, "rb").read().splitlines(keepends=True):
            s = l.decode("utf-8", "replace")
            if not on and rx_start.search(s): on = True
            if on: out.append(l)
            if on and rx_end.search(s): return b"".join(out)
        return None
    def entry_sum(p, seg):
        if p is None: return "MISSING"
        if seg.startswith("^"):
            b = lines_upto(p, re.compile(r"^# <<< frozen:%s\b" % re.escape(seg[1:]))) if os.path.isfile(p) else None
            return hashlib.sha256(b).hexdigest() if b is not None else "MISSING"
        if seg:
            b = lines_upto(p, re.compile(r"^# <<< frozen:%s\b" % re.escape(seg)), re.compile(r"^# >>> frozen:%s\b" % re.escape(seg))) if os.path.isfile(p) else None
            return hashlib.sha256(b).hexdigest() if b is not None else "MISSING"
        if os.path.isdir(p):
            fs = sorted(("./" + os.path.relpath(os.path.join(d, f), p)).encode() for d, ds, f_ in os.walk(p) for f in f_
                        if "/__pycache__/" not in "/" + os.path.relpath(os.path.join(d, f), p)
                        and os.path.isfile(os.path.join(d, f)) and not os.path.islink(os.path.join(d, f)))
            txt = b"".join(b"%s  %s\n" % (hashlib.sha256(open(os.path.join(p, f.decode()), "rb").read()).hexdigest().encode(), f) for f in fs)
            return hashlib.sha256(txt).hexdigest()
        if os.path.isfile(p): return hashlib.sha256(open(p, "rb").read()).hexdigest()
        return "MISSING"
    ents = [re.sub(r"\s+#.*$", "", l).rstrip() for l in open(frozen, encoding="utf-8") if not re.match(r"^\s*(#|$)", l)]
    old = open(fsum, encoding="utf-8").read() if os.path.isfile(fsum) else ""
    new = "".join("%s  %s\n" % (entry_sum(path_of(e), e.rsplit("@", 1)[1] if "@" in e else ""), e) for e in ents)
    if new != old:
        os.chmod(fsum, 0o644) if os.path.exists(fsum) else None
        open(fsum, "w", encoding="utf-8").write(new); os.chmod(fsum, 0o644)
    diff = len(set(new.splitlines()) - set(old.splitlines()))
    print("--- frozen.sha256: %d entr%s, %d recomputed for the scrubbed export" % (len(ents), "y" if len(ents) == 1 else "ies", diff))

# 3. a pinned release's MANIFEST (sha256 of its bin/ files, written by `release`): same lines in the same order, sums of
#    the scrubbed files
for m in sorted(x for x in __import__("glob").glob(os.path.join(skill, "releases", "*", "MANIFEST")) if not os.path.islink(os.path.dirname(x))):
    b = os.path.join(os.path.dirname(m), "bin"); out = []
    for l in open(m, encoding="utf-8").read().splitlines():
        h, sep, name = l.partition("  ")
        f = os.path.join(b, name)
        if sep and not os.path.lexists(f):
            continue                      # left out of the export (LOCAL_ONLY_BIN)
        out.append("%s  %s" % (hashlib.sha256(open(f, "rb").read()).hexdigest(), name) if sep and os.path.isfile(f) else l)
    new = "".join(x + "\n" for x in out)
    if new != open(m, encoding="utf-8").read():
        mode = os.stat(m).st_mode; os.chmod(m, mode | 0o200)
        open(m, "w", encoding="utf-8").write(new); os.chmod(m, mode)
        print("--- %s: sums refreshed for the scrubbed bin/" % os.path.relpath(m, root))
PY

python3 - "$SRC" "$OUT" <<'PY'
import hashlib, json, os, re, sys, time
src, out = sys.argv[1], sys.argv[2]
root = os.path.join(out, "claude")

# 0. cs-guard integrity baseline: a guard script whose comments the scrub changed gets its new sum, so `integrity` on the
#    installed copy does not report a tampered guard (only the sums of scripts that differ are touched; format kept)
bl = os.path.join(root, "tools", "cs-guard", "integrity-baseline.json")
if os.path.isfile(bl):
    raw = open(bl, encoding="utf-8").read(); j = json.loads(raw); ch = []
    for n, e in j.get("scripts", {}).items():
        f = os.path.join(root, "tools", "cs-guard", n)
        if os.path.isfile(f):
            h = hashlib.sha256(open(f, "rb").read()).hexdigest()
            if e.get("sha256") != h:
                e["sha256"] = h; ch.append(n)
    if ch:
        open(bl, "w", encoding="utf-8").write(json.dumps(j, indent=1, ensure_ascii=False) + ("\n" if raw.endswith("\n") else ""))
        print("--- cs-guard integrity-baseline.json: sum refreshed for the scrubbed " + ", ".join(ch))

# 1. hook fragment: only entries whose command lives in tools/cs-guard/ — no other setting leaves the machine
frag = {}
try:
    hooks = json.load(open(os.path.join(src, "settings.json"))).get("hooks", {})
except FileNotFoundError:
    hooks = {}
for ev, groups in hooks.items():
    for g in groups:
        keep = [h for h in g.get("hooks", []) if "/tools/cs-guard/" in h.get("command", "")]
        if keep:
            ng = {"hooks": keep}
            if g.get("matcher") is not None:
                ng = {"matcher": g["matcher"], "hooks": keep}
            frag.setdefault(ev, []).append(ng)
with open(os.path.join(out, "settings-hooks.json"), "w") as f:
    json.dump({"hooks": frag}, f, indent=2, ensure_ascii=False); f.write("\n")

# 2. manifest
rows = []
for d, dirs, files in os.walk(root):
    dirs.sort()
    for n in sorted(files + [x for x in dirs if os.path.islink(os.path.join(d, x))]):
        p = os.path.join(d, n); rel = os.path.relpath(p, root)
        if os.path.islink(p):
            rows.append(("l", "-", os.readlink(p), rel))
        else:
            mode = "755" if os.access(p, os.X_OK) else "644"
            if not os.stat(p).st_mode & 0o200: mode = "555" if mode == "755" else "444"     # a pinned release's files stay read-only
            rows.append(("f", mode, hashlib.sha256(open(p, "rb").read()).hexdigest(), rel))
rows.sort(key=lambda r: r[3])
with open(os.path.join(out, "MANIFEST"), "w") as f:
    for r in rows: f.write("\t".join(r) + "\n")

# 3. version stamp
ch = open(os.path.join(src, "skills/controller-staff/CHANGELOG.md"), encoding="utf-8").read()   # the source, not the stand-in
m = re.search(r"^## (v[0-9][0-9.]*)", ch, re.M)
unrel = 0
u = re.search(r"^## 未发版.*?\n(.*?)(?=^## )", ch, re.M | re.S)
if u: unrel = len(re.findall(r"^- ", u.group(1), re.M))
tree = hashlib.sha256(open(os.path.join(out, "MANIFEST"), "rb").read()).hexdigest()
with open(os.path.join(out, "VERSION"), "w") as f:
    f.write("base=%s\nunreleased_entries=%d\nexported=%s\nfiles=%d\nmanifest_sha256=%s\n" % (
        m.group(1) if m else "unknown", unrel, time.strftime("%Y-%m-%dT%H:%M:%S%z"), len(rows), tree))
print(open(os.path.join(out, "VERSION")).read().strip())
PY

# 4. safety scan — refuse to leave a dirty payload behind
bad=$(grep -rIlE 'glpat-[A-Za-z0-9_-]{20}|ghp_[A-Za-z0-9]{36}|sk-ant-[A-Za-z0-9_-]{20}|refresh_token|oauth' "$OUT" || true)
if [[ -n $bad ]]; then echo "export: credential-like strings found, export refused:" >&2; echo "${bad//$OUT\//}" >&2; exit 2; fi
echo "--- lines with /home/ left (informational; generic patterns such as /home/[a-z]+ are expected):"
(cd "$OUT/claude" && grep -rIc "/home/" . | grep -v ':0$') || echo "(none)"
echo "--- payload size: $(du -sh "$OUT" | cut -f1)"
chmod 755 "$OUT"                         # mktemp made it 700
rm -rf "$FINAL"; mv "$OUT" "$FINAL"; trap - EXIT

"""#210: Wake — start or resume the session of a line with none running. Runs against a tmux server of its own (-S in a
temp folder), stand-in `claude`, `dispatch`, `sessions-here`, `line-hold` and a fake HOME for transcripts; the real
claude is walked in the sandbox smoke (the maintainers' smoke plan, outside this repository).
Run: python3 -m unittest discover -s test/server -v
"""
import importlib, os, shutil, subprocess, sys, tempfile, threading, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "..", "..")
sys.path[:0] = [REPO, os.path.join(REPO, "csb")]
import isolate  # noqa: F401  #169
s = importlib.import_module("csb.server")
a = s.actions
C = importlib.import_module("collector")

RULE = "─" * 40
# a stand-in Claude Code: records its arguments, draws an empty input box (or the trust question), puts the cursor on
# the ❯ row, and records the first line typed there
CLAUDE = f"""#!/bin/bash
echo "$*" >> "$FAKE_ARGS"
[ -n "$FAKE_DELAY" ] && sleep "$FAKE_DELAY"
if [ -n "$FAKE_TRUST" ]; then printf ' Accessing workspace:\\n ❯ No, exit\\n   Yes, I trust this folder\\n'; exec sleep 300; fi
printf '{RULE}\\n❯ \\n{RULE}\\n\\033[2A\\033[3G'
read -r line; echo "$line" >> "$FAKE_TYPED"; exec sleep 300
"""
DISPATCH = """#!/bin/bash
# a stand-in dispatch: the two lines the board reads from the real one, then a tmux session like class T opens
LAUNCH=(--permission-mode bypassPermissions --name x)
STAFF_MODEL=${DISPATCH_MODEL:-claude-test-9}
echo "$*" >> "$FAKE_DISPATCH"
[ -n "$FAKE_DISPATCH_FAIL" ] && { echo "refused: $FAKE_DISPATCH_FAIL" >&2; exit 4; }
[ -n "$FAKE_DISPATCH_OUT" ] && { cat "$FAKE_DISPATCH_OUT" >&2; exit "$FAKE_DISPATCH_RC"; }   # wake-refused: a real run's words and code
[ -n "$FAKE_DISPATCH_STDOUT" ] && { [ "$3" = --check ] && exit 124; cat "$FAKE_DISPATCH_STDOUT"; exit "$FAKE_DISPATCH_RC"; }   # its stdout only
[ "$3" = --check ] && exit 0
tmux -S "$CS_TMUX_SOCKET" new-session -d -s "$FAKE_NAME" -c "$PWD" claude --dispatched
"""
ROSTER = '#!/bin/bash\n[ -f "$FAKE_LIVE" ] && { cat "$FAKE_LIVE"; exit 0; }; exit 2\n'
HOLD = '#!/bin/bash\nexec "$@"\n'
START = '#!/bin/bash\necho "$*" >> "$FAKE_START"\necho \'{"ok":true,"stage":"started","tmux":"ws-reg","name":"ws","sent":true,"lines":[]}\'\n'
GATE = '#!/bin/bash\nprintf "gate=ok\\nrole=controller\\ntmux=ws-reg\\nname=ws\\n"\n'

@unittest.skipUnless(shutil.which("tmux"), "tmux not installed")
class Wake(unittest.TestCase):
    def setUp(self):
        au = dict(a._auth); a._auth.update(ts=time.time(), v=None); self.addCleanup(lambda: a._auth.update(au))   # gate-new-session: sign-in not read (the stand-in claude has no `auth status`)
        self.tmp = tempfile.TemporaryDirectory(dir=os.path.expanduser("~/.cache")); self.addCleanup(self.tmp.cleanup); t = self.tmp.name
        self.sock = os.path.join(t, "s"); self.bin = os.path.join(t, "bin"); os.makedirs(self.bin)
        self.root = os.path.join(t, "ws"); self.folder = os.path.join(self.root, "_lines", "line1")
        os.makedirs(self.folder); os.makedirs(os.path.join(self.root, "_beacons", "bin")); os.makedirs(os.path.join(self.root, "_beacons", "line1"))
        for p, body in ((os.path.join(self.bin, "claude"), CLAUDE), (os.path.join(self.root, "_beacons", "bin", "dispatch"), DISPATCH),
                        (os.path.join(self.root, "_beacons", "bin", "sessions-here"), ROSTER), (os.path.join(self.root, "_beacons", "bin", "line-hold"), HOLD),
                        (os.path.join(self.root, "_beacons", "bin", "start-controller"), START), (os.path.join(self.root, "_beacons", "bin", "boot-report"), GATE)):
            with open(p, "w") as f: f.write(body)
            os.chmod(p, 0o755)
        f = lambda n: os.path.join(t, n)
        self.env = {**a.child_env(self.sock), "PATH": self.bin + os.pathsep + os.environ["PATH"], "FAKE_ARGS": f("args"), "FAKE_TYPED": f("typed"),
                    "FAKE_DISPATCH": f("dispatch"), "FAKE_LIVE": f("live"), "FAKE_NAME": "harmean", "HOME": f("home"), "FAKE_START": f("start")}
        self.home0 = os.environ.get("HOME"); os.environ["HOME"] = f("home")
        self.addCleanup(lambda: os.environ.__setitem__("HOME", self.home0))
        real = a.refresh_soon; a.refresh_soon = lambda *x, **k: None; self.addCleanup(lambda: setattr(a, "refresh_soon", real))
        self.addCleanup(self.end)          # never kill-server (guard-blast): end each session, the server goes with the last
    def end(self):
        for n in self.tm("ls", "-F", "#{session_name}").stdout.split(): self.tm("kill-session", "-t", "=" + n)
    def tm(self, *x): return subprocess.run(["tmux", "-S", self.sock, *x], capture_output=True, text=True)
    def read(self, k, wait=3):
        t0 = time.time()
        while time.time() - t0 < wait:
            try:
                with open(self.env[k]) as f: x = f.read()
                if x: return x
            except FileNotFoundError: pass
            time.sleep(0.1)
        return ""
    def order(self, state, title="Add harmonic_mean", name="harmean"):
        with open(os.path.join(self.root, "_beacons", "line1", "assignment.md"), "w") as f:
            f.write(f"- **state**: {state}\n- **title**: {title}\n- **name**: {name}\n")
    def transcript(self, sid):
        d = C.project_dir(self.folder); os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, sid + ".jsonl"), "w") as f: f.write("{}\n")
    def controller_talk(self, prompt_age, handoff_age, tail=()):
        """a controller transcript whose last prompt is prompt_age s old (then `tail`: assistant / command lines), and a handoff handoff_age s old"""
        import datetime, json
        iso = lambda age: datetime.datetime.fromtimestamp(time.time() - age, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        rows = [{"type": "user", "timestamp": iso(prompt_age + 60), "message": {"role": "user", "content": "earlier"}},
                {"type": "user", "timestamp": iso(prompt_age), "message": {"role": "user", "content": [{"type": "text", "text": "the last thing I asked"}]}}]
        rows += [{"type": "assistant", "timestamp": iso(a), "message": {"role": "assistant", "content": [{"type": "text", "text": "ok"}]}} if k == "a" else
                 {"type": "user", "timestamp": iso(a), "message": {"role": "user", "content": [{"type": "tool_result", "content": "x"}]}} if k == "t" else
                 {"type": "user", "timestamp": iso(a), "message": {"role": "user", "content": "<command-name>/clear</command-name>"}} for k, a in tail]
        d = C.project_dir(self.root); os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "c0ffee00-ctl.jsonl"), "w") as f: f.write("".join(json.dumps(r) + "\n" for r in rows))
        if handoff_age is not None:
            h = os.path.join(self.root, "_beacons", "handoff-2026-12-09.md")
            with open(h, "w") as f: f.write("# handoff\n")
            os.utime(h, (time.time() - handoff_age, time.time() - handoff_age))
    def go(self, role="line1", folder=None, wait=10): return a.wake("ws", self.root, role, folder or self.folder, self.env, wait=wait)

    def test_half_done_line_is_resumed_with_dispatch_launch_arguments(self):
        self.order("assigned 2026-12-09"); self.transcript("11111111-old"); time.sleep(0.05); self.transcript("22222222-new")
        r = self.go()
        self.assertEqual((r["ran"], r["mode"], r["how"], r["stage"], r["tmux"], r["sid"]), (True, "resume", "launch", "started", "harmean", "22222222-new"), r)
        args = self.read("FAKE_ARGS").split()
        self.assertIn("--resume", args); self.assertEqual(args[args.index("--resume") + 1], "22222222-new")
        self.assertEqual(args[args.index("--model") + 1], "claude-test-9")              # dispatch's own default model
        self.assertEqual(args[args.index("--permission-mode") + 1], "bypassPermissions")
        self.assertEqual(args[args.index("--name") + 1], "harmean")
        self.assertNotIn("--effort", args)
        time.sleep(0.5); self.assertEqual(self.read("FAKE_TYPED", 0.5), "")              # nothing typed into a resumed session
        self.assertEqual(self.tm("display-message", "-p", "-t", "=harmean:", "#{pane_current_path}").stdout.strip(), os.path.realpath(self.folder))

    def test_a_machine_with_no_session_registry_gets_one_before_dispatch(self):
        # B286: the real roster exits 5 without the folder, and dispatch with it; the stand-in dispatch says whether it was there
        reg = os.path.join(os.environ["HOME"], ".claude", "sessions"); self.assertFalse(os.path.exists(reg))
        p = os.path.join(self.root, "_beacons", "bin", "dispatch"); body = open(p).read()
        with open(p, "w") as f: f.write(body.replace("[ \"$3\" = --check ] && exit 0", f"[ -d {reg} ] || exit 5\n[ \"$3\" = --check ] && exit 0", 1))
        self.order("assigned 2026-12-27"); r = self.go()
        self.assertEqual((r["ran"], r["how"]), (True, "dispatch"), r)
        self.assertEqual(os.stat(reg).st_mode & 0o777, 0o700); self.assertEqual(os.listdir(reg), [])

    def test_delivered_line_gets_a_clean_launch_without_dispatch_then_boot(self):
        # wake-refused: a done order is not handed over again, and its 智力档位 does not pick the model
        self.order("delivered 12-08"); self.transcript("33333333-x")
        r = self.go()
        self.assertEqual((r["mode"], r["how"], r["stage"], r["tmux"], r.get("sent")), ("fresh", "launch", "started", "harmean", True), r)
        self.assertEqual(self.read("FAKE_DISPATCH", 0.3), "")                              # dispatch never ran
        self.assertEqual(self.read("FAKE_TYPED").strip(), "/boot")
        args = self.read("FAKE_ARGS").split()
        self.assertNotIn("--resume", args); self.assertEqual(args[args.index("--model") + 1], "claude-test-9")

    def test_done_or_standby_orders_with_another_model_still_wake(self):
        for st in ("delivered 2026-12-11 old job", "done", "✅ 已完成", "standby"):
            with self.subTest(st=st):
                with open(os.path.join(self.root, "_beacons", "line1", "assignment.md"), "w") as f:
                    f.write(f"state: {st}\ntitle: old job\nname: harmean\n\n## 智力档位\nsonnet\n")
                self.env["FAKE_DISPATCH_OUT"] = os.path.join(HERE, "dispatch-exit7.txt"); self.env["FAKE_DISPATCH_RC"] = "7"
                r = self.go()
                self.assertEqual((r["ran"], r["how"], r["stage"]), (True, "launch", "started"), r)
                self.assertNotIn("sonnet", self.read("FAKE_ARGS")); self.end()
                for k in ("FAKE_ARGS", "FAKE_TYPED"): open(self.env[k], "w").close()

    def test_order_in_hand_asking_another_model_says_why_and_gives_the_command(self):
        self.order("assigned 2026-12-13"); self.env["FAKE_DISPATCH_OUT"] = os.path.join(HERE, "dispatch-exit7.txt"); self.env["FAKE_DISPATCH_RC"] = "7"
        r = self.go()
        self.assertFalse(r["ran"]); self.assertEqual((r["how"], r["code"]), ("dispatch", 7), r)
        self.assertIn("asks for sonnet", r["reason"]); self.assertIn("run the command below", r["reason"]); self.assertIn("dispatch line1", r["reason"])
        self.assertTrue(r["cmd"].startswith("cd /Users/u/ws/_lines/monitor && claude "), r["cmd"]); self.assertIn("--model sonnet", r["cmd"])
        self.assertTrue(any("tmux new-session" in l for l in r["lines"]), r["lines"])
        self.assertEqual(self.tm("ls").stdout, "")                                         # nothing was opened

    def test_exit_7_reads_the_command_from_the_run_itself(self):
        # the sandbox smoke: dispatch's --check rerun timed out, the run's own stdout had the command all along
        self.order("assigned 2026-12-13"); self.env["FAKE_DISPATCH_STDOUT"] = os.path.join(HERE, "dispatch-exit7-run.txt"); self.env["FAKE_DISPATCH_RC"] = "7"
        r = self.go()
        self.assertEqual((r["ran"], r["code"]), (False, 7), r); self.assertIn("asks for sonnet", r["reason"])
        self.assertTrue(r["cmd"].startswith("cd /Users/u/ws/_lines/monitor && claude "), r)
        self.assertEqual(self.read("FAKE_DISPATCH").split().count("--check"), 0)          # no second run needed

    def test_each_dispatch_exit_code_has_a_sentence(self):
        for rc in (2, 3, 4, 5, 6, 9, 10, 13):
            why, cmd, _ = a.dispatch_refusal(rc, "dispatch: 某个原因", "line1")
            self.assertIn(f"exit {rc}", why); self.assertNotIn("dispatch refused (exit", why); self.assertIsNone(cmd)
        why, cmd, lines = a.dispatch_refusal(42, "dispatch: 谁知道", "line1")
        self.assertEqual(why, "dispatch refused (exit 42); its reasons are on hover"); self.assertEqual(lines, ["dispatch: 谁知道"])
        why, cmd, _ = a.dispatch_refusal(7, "check: 模型 sonnet/medium(非默认)", "line1")   # no command printed: says so
        self.assertIsNone(cmd); self.assertIn("on hover", why); self.assertNotIn("below", why)

    def test_line_without_an_order_gets_a_clean_launch_named_after_its_role(self):
        r = self.go()
        self.assertEqual((r["mode"], r["how"], r["stage"], r["tmux"], r.get("sent")), ("fresh", "launch", "started", "line1", True), r)
        self.assertNotIn("--resume", self.read("FAKE_ARGS")); self.assertEqual(self.read("FAKE_TYPED").strip(), "/boot")

    def test_no_conversation_on_disk_falls_back_to_a_clean_session_and_says_so(self):
        self.order("assigned")
        r = self.go()
        self.assertEqual((r["mode"], r["how"], r["stage"]), ("fresh", "dispatch", "started"), r)
        self.assertIn("no conversation record", r["note"])

    def test_a_live_line_is_refused_and_nothing_starts(self):
        with open(self.env["FAKE_LIVE"], "w") as f: f.write("4242\n")
        with self.assertRaises(a.Refused) as e: self.go()
        self.assertEqual(e.exception.code, 409); self.assertIn("4242", str(e.exception))
        self.assertEqual(self.tm("ls").returncode != 0 or self.tm("ls").stdout == "", True)

    def test_two_wakes_of_one_line_start_one_session(self):
        self.order("assigned"); self.transcript("44444444-x"); self.env["FAKE_DELAY"] = "1.5"
        out = []
        def w():
            try: out.append(self.go())
            except a.Refused as e: out.append(e)
        ts = [threading.Thread(target=w) for _ in range(2)]
        for t in ts: t.start(); time.sleep(0.2)
        for t in ts: t.join()
        self.assertEqual(sorted(type(x).__name__ for x in out), ["Refused", "dict"])
        self.assertEqual(self.tm("ls", "-F", "#{session_name}").stdout.split(), ["harmean"])
        self.assertEqual(self.read("FAKE_ARGS").count("--resume"), 1)

    def test_trust_question_is_reported_and_never_answered(self):
        self.order("assigned"); self.transcript("55555555-x"); self.env["FAKE_TRUST"] = "1"
        r = self.go()
        self.assertEqual((r["stage"], r["tmux"]), ("trust", "harmean"), r)
        self.assertIn("attach -t harmean", r["attach"])
        self.assertIn("Yes, I trust this folder", self.tm("capture-pane", "-p", "-t", "=harmean:").stdout)   # still asking

    def test_tmux_name_taken_refuses_without_typing(self):
        self.order("assigned"); self.transcript("66666666-x")
        self.tm("new-session", "-d", "-s", "harmean", "sleep 300")
        r = self.go()
        self.assertFalse(r["ran"]); self.assertIn("exists already", r["reason"]); self.assertEqual(self.read("FAKE_ARGS", 0.5), "")

    def test_dispatch_refusal_is_shown(self):
        self.order("assigned"); self.env["FAKE_DISPATCH_FAIL"] = "order lacks 档位"
        r = self.go()
        self.assertFalse(r["ran"]); self.assertIn("exit 4", r["reason"]); self.assertIn("work order field", r["reason"]); self.assertTrue(any("档位" in l for l in r["lines"]), r)

    def test_a_draft_in_the_box_is_not_overwritten(self):
        self.tm("new-session", "-d", "-s", "d1", "-x", "80", "-y", "10", f"printf '{RULE}\\n❯ half typed\\n{RULE}\\n'; sleep 300"); time.sleep(0.5)
        self.assertEqual(a._box(self.env, "d1")[0], "typed")
        self.tm("new-session", "-d", "-s", "d2", "-x", "80", "-y", "10", f"printf '{RULE}\\n❯ \\033[2mTry \"fix lint\"\\033[0m\\n{RULE}\\n'; sleep 300"); time.sleep(0.5)
        self.assertEqual(a._box(self.env, "d2")[0], "ready")                            # the faint placeholder is no draft

    def test_controller_that_wrapped_up_gets_a_clean_start_controller(self):
        # /save wrote the handoff after the last prompt, then its own report, a tool result and a /clear: still wrapped up
        self.controller_talk(600, 300, tail=(("a", 290), ("t", 280), ("a", 270), ("c", 200)))
        r = self.go("controller", self.root)
        self.assertEqual((r["mode"], r["how"], r["stage"]), ("fresh", "start-controller", "started"), r)
        self.assertIn(self.root, self.read("FAKE_START")); self.assertEqual(self.read("FAKE_ARGS", 0.5), "")

    def test_controller_that_slept_mid_talk_is_resumed(self):
        self.controller_talk(100, 3600)                 # the user asked something after the latest handoff
        r = self.go("controller", self.root)
        self.assertEqual((r["mode"], r["how"], r["stage"], r["tmux"], r["sid"]), ("resume", "launch", "started", "ws-reg", "c0ffee00-ctl"), r)
        self.assertIn("older than the last prompt", r["note"])
        args = self.read("FAKE_ARGS").split()
        self.assertEqual(args[args.index("--resume") + 1], "c0ffee00-ctl"); self.assertEqual(args[args.index("--name") + 1], "ws")
        self.assertNotIn("--model", args); self.assertNotIn("--effort", args)        # as start-controller opens a controller
        self.assertEqual(self.read("FAKE_START", 0.3), "")
        self.assertNotIn("CPUWeight", self.tm("display-message", "-p", "-t", "=ws-reg:", "#{pane_start_command}").stdout)
        time.sleep(0.5); self.assertEqual(self.read("FAKE_TYPED", 0.3), "")           # nothing typed into it

    def test_controller_with_no_handoff_is_resumed_and_with_no_talk_starts_clean(self):
        self.controller_talk(100, None)
        r = self.go("controller", self.root); self.assertEqual(r["mode"], "resume", r); self.assertIn("no handoff", r["note"])
        self.end(); os.remove(os.path.join(C.project_dir(self.root), "c0ffee00-ctl.jsonl"))
        r = self.go("controller", self.root); self.assertEqual((r["mode"], r["how"]), ("fresh", "start-controller"), r)

    def test_a_line_started_here_gets_dispatchs_lower_priority(self):
        self.order("assigned"); self.transcript("77777777-x")
        r = self.go(); self.assertEqual(r["stage"], "started", r)
        cmd = self.tm("display-message", "-p", "-t", "=harmean:", "#{pane_start_command}").stdout
        self.assertTrue("CPUWeight=20" in cmd or "nice -n 10" in cmd, cmd)
        self.assertIn("nice -n 10", cmd)

if __name__ == "__main__": unittest.main()

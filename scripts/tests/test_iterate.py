"""Exercise loop controls without consuming Codex sessions."""
import importlib.util
import json
import os
import signal
import time
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "iterate.py"
ROADMAP = "# Roadmap\n- [ ] SM-001 | one\n- [ ] SM-002 | two\n"
PROGRESS = "# Progress\n"
FAKE_CODEX = '''#!/usr/bin/env python3
import json, os, re, sys, time
from pathlib import Path
assert sys.argv[1] == 'exec'
assert '--ephemeral' in sys.argv and '--json' in sys.argv
assert 'resume' not in sys.argv[1:-1] and 'fork' not in sys.argv[1:-1]
assert sys.argv[sys.argv.index('--sandbox') + 1] == 'workspace-write'
task = re.search(r'exactly task (SM-\\d{3})', sys.argv[-1]).group(1)
road = Path('roadmap.md')
progress = Path('progress.md')
before = road.read_text()
previous = progress.read_text()
mode = os.environ.get('MOCK_MODE', 'pass')
if mode == 'exit':
    sys.exit(7)
if mode != 'nochange':
    Path(task + '.txt').write_text(task)
if mode in ('premature', 'double', 'crash'):
    marked = before.replace('- [ ] ' + task, '- [x] ' + task, 1)
    if mode == 'double':
        marked = marked.replace('- [ ]', '- [x]')
    road.write_text(marked)
if mode != 'noevidence':
    state = 'PASS' if mode in ('premature', 'crash') else 'CANDIDATE'
    progress.write_text(previous + f'\\n## {task} — {state}\\n- 变更: change\\n- 测试: test build\\n- 验收: evidence\\n- 未验证: none\\n')
if mode == 'crash':
    Path('child.pid').write_text(str(os.getpid()))
    time.sleep(120)
print(json.dumps({'type':'thread.started','thread_id':'same' if mode == 'repeat' else task}))
'''
FAKE_NPM = '''#!/usr/bin/env python3
import os, sys, time
from pathlib import Path
# During both real controller gates, the active selected task must remain
# unchecked and have candidate evidence only. Earlier completed tasks may PASS.
progress = Path('progress.md').read_text()
candidate = progress.rsplit('— CANDIDATE', 1)
assert len(candidate) == 2
task = candidate[0].rsplit('## ', 1)[1].strip()
assert ('- [ ] ' + task) in Path('roadmap.md').read_text()
with Path('checks.log').open('a') as f:
    f.write(' '.join(sys.argv[1:])+'\\n')
if os.environ.get('MOCK_MODE') == 'hold-npm':
    Path('child.pid').write_text(str(os.getpid()))
    time.sleep(120)
if os.environ.get('MOCK_MODE') == 'failtest':
    sys.exit(3)
'''


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        for name, content in (("roadmap.md", ROADMAP), ("progress.md", PROGRESS),
                              (".gitignore", "checks.log\nchild.pid\n"), ("package.json", "{}\n")):
            (self.root / name).write_text(content)
        for name, script in (("fake-codex", FAKE_CODEX), ("fake-npm", FAKE_NPM)):
            path = self.root / name
            path.write_text(script)
            path.chmod(0o755)
        self.git("init", "-q")
        self.git("add", ".")
        self.git("-c", "user.email=local@example.invalid", "-c", "user.name=Test",
                 "commit", "-qm", "fixture")

    def tearDown(self):
        self.temp.cleanup()

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, check=True,
                       capture_output=True)

    def command(self, *more):
        return [
            sys.executable, str(SCRIPT), "--root", str(self.root),
            "--codex-bin", str(self.root / "fake-codex"),
            "--npm-bin", str(self.root / "fake-npm"), *more,
        ]

    def invoke(self, mode="pass", *more):
        return subprocess.run(self.command(*more), env={**os.environ, "MOCK_MODE": mode},
                              capture_output=True, text=True)

    def test_dry_run_unchanged(self):
        result = self.invoke("pass", "--dry-run")
        self.assertEqual(result.returncode, 0)
        self.assertIn("SM-001", result.stdout)
        self.assertEqual((self.root / "roadmap.md").read_text(), ROADMAP)
        self.assertFalse((self.root / "SM-001.txt").exists())

    def test_two_fresh_sessions(self):
        result = self.invoke("pass", "--max-sessions", "2")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "roadmap.md").read_text().count("[x]"), 2)
        self.assertEqual((self.root / "checks.log").read_text().splitlines(),
                         ["test", "run build", "test", "run build"])
        progress = (self.root / "progress.md").read_text()
        self.assertEqual(progress.count("— PASS"), 2)
        self.assertEqual(progress.count("自动复验"), 2)
        self.assertIn("All approved tasks complete", result.stdout)
        second = self.invoke()
        self.assertEqual(second.returncode, 0)
        self.assertNotIn("Fresh session:", second.stdout)

    def test_limit(self):
        result = self.invoke("pass", "--max-sessions", "1")
        self.assertEqual(result.returncode, 0)
        self.assertEqual((self.root / "roadmap.md").read_text().count("[x]"), 1)
        self.assertFalse((self.root / "SM-002.txt").exists())

    def test_failures_restore_checkboxes(self):
        for mode in ("exit", "nochange", "noevidence", "double", "premature", "failtest"):
            with self.subTest(mode=mode):
                (self.root / "roadmap.md").write_text(ROADMAP)
                (self.root / "progress.md").write_text(PROGRESS)
                for name in ("SM-001.txt", "SM-002.txt"):
                    (self.root / name).unlink(missing_ok=True)
                result = self.invoke(mode)
                self.assertEqual(result.returncode, 1, result.stdout)
                self.assertEqual((self.root / "roadmap.md").read_text(), ROADMAP)
                self.assertIn("SM-001 — BLOCKED", (self.root / "progress.md").read_text())
                self.assertFalse((self.root / "SM-002.txt").exists())

    def test_duplicate_session_id_stops(self):
        result = self.invoke("repeat", "--max-sessions", "2")
        self.assertEqual(result.returncode, 1)
        self.assertIn("reused", result.stderr)
        self.assertEqual((self.root / "roadmap.md").read_text().count("[x]"), 1)
        self.assertIn("SM-002 — BLOCKED", (self.root / "progress.md").read_text())


    @property
    def journal(self):
        return self.root / ".git" / "sand-maw-loop-round.json"

    def kill_only_test_round(self, mode):
        """Kill an owned mock controller, verify orphan lock, then reap its own child."""
        controller = subprocess.Popen(self.command("--max-sessions", "1"),
                                     env={**os.environ, "MOCK_MODE": mode},
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        child_pid = None
        try:
            pid_path = self.root / "child.pid"
            deadline = time.monotonic() + 12
            while time.monotonic() < deadline:
                if pid_path.exists() and pid_path.read_text():
                    child_pid = int(pid_path.read_text())
                    break
                if controller.poll() is not None:
                    self.fail("controller stopped before mock checkpoint")
                time.sleep(0.02)
            self.assertIsNotNone(child_pid)
            self.assertTrue(self.journal.exists())
            self.assertEqual(json.loads(self.journal.read_text())["phase"], "running")
            controller.kill()  # only the process we just started
            self.assertEqual(controller.wait(timeout=5), -signal.SIGKILL)
            locked = self.invoke()
            self.assertNotEqual(locked.returncode, 0)
            self.assertNotIn("All approved tasks complete", locked.stdout)
        finally:
            if controller.poll() is None:
                controller.kill()
                controller.wait(timeout=5)
            if child_pid:
                # This PID belongs to the mock child of the process started
                # above; the child started in its own process group.
                try:
                    os.killpg(child_pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                # Wait until the mock's inherited lock has actually released.
                import fcntl
                with (self.root / ".git" / "sand-maw-loop.lock").open("a") as handle:
                    for _ in range(100):
                        try:
                            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                            break
                        except BlockingIOError:
                            time.sleep(0.02)
                    else:
                        self.fail("mock child retained controller lock")

    def test_sigkill_after_early_checkbox_cannot_skip_gates(self):
        (self.root / "roadmap.md").write_text("# Roadmap\n- [ ] SM-001 | one\n")
        self.kill_only_test_round("crash")
        self.assertIn("[x]", (self.root / "roadmap.md").read_text())
        self.assertFalse((self.root / "checks.log").exists())
        self.assertNotEqual(self.invoke("pass", "--dry-run").returncode, 0)
        # Simulate an unrelated user edit between process death and recovery.
        with (self.root / "roadmap.md").open("a") as f:
            f.write("Unrelated user note.\n")
        with (self.root / "progress.md").open("a") as f:
            f.write("Unrelated evidence.\n")
        result = self.invoke()
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("All approved tasks complete", result.stdout)
        self.assertIn("- [ ] SM-001", (self.root / "roadmap.md").read_text())
        self.assertIn("Unrelated user note.", (self.root / "roadmap.md").read_text())
        progress = (self.root / "progress.md").read_text()
        self.assertNotIn("SM-001 — PASS", progress)
        self.assertIn("SM-001 — BLOCKED", progress)
        self.assertIn("Unrelated evidence.", progress)
        self.assertTrue((self.root / "SM-001.txt").exists())
        self.assertFalse((self.root / "checks.log").exists())
        self.assertFalse(self.journal.exists())

    def test_sigkill_during_gate_remains_pending(self):
        self.kill_only_test_round("hold-npm")
        self.assertEqual((self.root / "checks.log").read_text().splitlines(), ["test"])
        result = self.invoke()
        self.assertEqual(result.returncode, 1)
        self.assertIn("[ ]", (self.root / "roadmap.md").read_text())
        self.assertNotIn("— PASS", (self.root / "progress.md").read_text())
        self.assertTrue((self.root / "SM-001.txt").exists())
        self.assertEqual((self.root / "checks.log").read_text().splitlines(), ["test"])

    def test_verified_round_finalization_is_idempotent(self):
        spec = importlib.util.spec_from_file_location("iterate", SCRIPT)
        iterate = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(iterate)
        original = "# Roadmap\n- [ ] SM-001 | one\n"
        (self.root / "SM-001.txt").write_text("verified changes")
        candidate = (PROGRESS + "\n## SM-001 — CANDIDATE\n- 变更: change\n"
                     "- 测试: test build\n- 验收: evidence\n- 未验证: none\n")
        for crash_point in ("after-journal", "after-progress", "after-tick"):
            with self.subTest(crash_point=crash_point):
                (self.root / "roadmap.md").write_text(original)
                (self.root / "progress.md").write_text(candidate)
                journal = dict(version=1, id="mock-verified", phase="verified", task="SM-001",
                               head=iterate.git(self.root, "rev-parse", "HEAD"),
                               roadmap=original, progress=PROGRESS, candidate_progress=candidate,
                               verified_files=iterate.fingerprint(self.root))
                journal["final_progress"] = iterate.completed_progress(journal)
                iterate.save_round(self.journal, journal)
                # Starting from each durable stage must complete exactly once,
                # without launching extra sessions or rerunning passed gates.
                if crash_point in ("after-progress", "after-tick"):
                    (self.root / "progress.md").write_text(journal["final_progress"])
                if crash_point == "after-tick":
                    (self.root / "roadmap.md").write_text(original.replace("[ ]", "[x]"))
                result = self.invoke("pass", "--max-sessions", "1")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("All approved tasks complete", result.stdout)
                self.assertNotIn("Fresh session:", result.stdout)
                self.assertEqual((self.root / "roadmap.md").read_text().count("[x]"), 1)
                self.assertEqual((self.root / "progress.md").read_text().count("SM-001 — PASS"), 1)
                self.assertFalse((self.root / "checks.log").exists())
                self.assertFalse(self.journal.exists())

    def test_controller_rejects_premature_pass(self):
        result = self.invoke("premature")
        self.assertEqual(result.returncode, 1)
        self.assertIn("controller alone", result.stderr)
        self.assertEqual((self.root / "roadmap.md").read_text(), ROADMAP)
        self.assertNotIn("SM-001 — PASS", (self.root / "progress.md").read_text())
        self.assertFalse((self.root / "checks.log").exists())
        self.assertTrue((self.root / "SM-001.txt").exists())

    def test_ambiguous_roadmap_changes_preserved_and_blocked(self):
        self.kill_only_test_round("crash")
        road = self.root / "roadmap.md"
        road.write_text(road.read_text().replace("- [ ] SM-002 | two", "- [x] SM-002 | user note"))
        result = self.invoke()
        self.assertEqual(result.returncode, 1)
        self.assertTrue(self.journal.exists())
        self.assertIn("- [ ] SM-001", road.read_text())
        self.assertIn("- [x] SM-002 | user note", road.read_text())
        self.assertEqual(self.invoke().returncode, 1)
        self.assertNotIn("All approved tasks complete", self.invoke().stdout)

    def test_corrupt_journal_cannot_report_all_done(self):
        (self.root / "roadmap.md").write_text(ROADMAP.replace("[ ]", "[x]"))
        self.journal.write_text("{")
        result = self.invoke()
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("All approved tasks complete", result.stdout)
        self.assertTrue(self.journal.exists())


if __name__ == "__main__":
    unittest.main()

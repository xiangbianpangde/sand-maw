"""Exercise loop controls without consuming Codex sessions."""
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
if mode in ('tick', 'double', 'crash'):
    marked = before.replace('- [ ] ' + task, '- [x] ' + task, 1)
    if mode == 'double':
        marked = marked.replace('- [ ]', '- [x]')
    road.write_text(marked)
if mode != 'noevidence':
    outcome = 'PASS' if mode in ('crash', 'fakepass') else 'CANDIDATE'
    progress.write_text(previous + f'\\n## {task} — {outcome}\\n- 变更: change\\n- 测试: test build\\n- 验收: evidence\\n- 未验证: none\\n')
if mode in ('crash', 'timeout'):
    Path('mock.pid').write_text(str(os.getpid()))
    time.sleep(120)
print(json.dumps({'type':'thread.started','thread_id':'same' if mode == 'repeat' else task}))
'''
FAKE_NPM = '''#!/usr/bin/env python3
import os, sys
from pathlib import Path
with Path('checks.log').open('a') as f:
    f.write(' '.join(sys.argv[1:])+'\\n')
with Path('gate-state.log').open('a') as f:
    f.write(str(Path('roadmap.md').read_text().count('[x]')) + '\\n')
mode = os.environ.get('MOCK_MODE')
if mode == 'failtest' or (mode == 'failbuild' and sys.argv[1:] == ['run', 'build']):
    sys.exit(3)
if mode == 'gatecrash':
    Path('mock.pid').write_text(str(os.getpid()))
    import time
    time.sleep(120)
'''


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        for name, content in (("roadmap.md", ROADMAP), ("progress.md", PROGRESS),
                              (".gitignore", "checks.log\nmock.pid\ngate-state.log\n"), ("package.json", "{}\n")):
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
        return subprocess.run(self.command(*more),
                              env={**os.environ, "MOCK_MODE": mode},
                              capture_output=True, text=True, timeout=15)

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
        self.assertEqual((self.root / "gate-state.log").read_text().splitlines(),
                         ["0", "0", "1", "1"])
        self.assertFalse((self.root / ".git/sand-maw-round.json").exists())
        progress = (self.root / "progress.md").read_text()
        self.assertNotIn("CANDIDATE", progress)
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
        for mode in ("exit", "nochange", "noevidence", "tick", "double", "fakepass", "failtest", "failbuild"):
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
                self.assertFalse((self.root / ".git/sand-maw-round.json").exists())
                self.assertNotIn("— PASS", (self.root / "progress.md").read_text())
                self.assertTrue(list((self.root / ".git").glob("sand-maw-round-*.review.json")))

    def test_duplicate_session_id_stops(self):
        result = self.invoke("repeat", "--max-sessions", "2")
        self.assertEqual(result.returncode, 1)
        self.assertIn("reused", result.stderr)
        self.assertEqual((self.root / "roadmap.md").read_text().count("[x]"), 1)
        self.assertIn("SM-002 — BLOCKED", (self.root / "progress.md").read_text())


    def interrupt_fixture(self, mode):
        # Issue #6: use real SIGKILL on the disposable controller. The mock
        # signals its own PID only after candidate writes (or entering a gate).
        process = subprocess.Popen(self.command(),
                                   env={**os.environ, "MOCK_MODE": mode},
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   text=True)
        child = None
        try:
            pid_file = self.root / "mock.pid"
            deadline = time.monotonic() + 10
            while not pid_file.exists() and process.poll() is None and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertTrue(pid_file.exists(), "mock did not reach interruption point")
            child = int(pid_file.read_text())
            self.assertTrue((self.root / ".git/sand-maw-round.json").exists())
            process.kill()
            process.wait(timeout=5)
            # The still-running mock holds the inherited repository lock.
            locked = self.invoke()
            self.assertEqual(locked.returncode, 1, locked.stdout)
            self.assertNotIn("Fresh session", locked.stdout)
            self.assertTrue((self.root / ".git/sand-maw-round.json").exists())
        finally:
            if process.poll() is None:
                process.kill()
            if child is not None:
                try:
                    os.killpg(child, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            process.communicate(timeout=5)

    def test_sigkill_after_unauthorized_all_checked(self):
        one = "# Roadmap\n- [ ] SM-001 | one\n"
        (self.root / "roadmap.md").write_text(one)
        self.interrupt_fixture("crash")
        self.assertIn("[x]", (self.root / "roadmap.md").read_text())
        self.assertFalse((self.root / "checks.log").exists())
        dry = self.invoke("pass", "--dry-run")
        self.assertEqual(dry.returncode, 1)
        self.assertIn("unfinished round", dry.stderr)
        result = self.invoke()
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertNotIn("All approved tasks complete", result.stdout)
        self.assertNotIn("Fresh session", result.stdout)
        self.assertEqual((self.root / "roadmap.md").read_text(), one)
        self.assertIn("— BLOCKED", (self.root / "progress.md").read_text())
        self.assertNotIn("— PASS", (self.root / "progress.md").read_text())
        self.assertEqual((self.root / "SM-001.txt").read_text(), "SM-001")
        archive, = (self.root / ".git").glob("sand-maw-round-*.review.json")
        captured = json.loads(archive.read_text())
        self.assertIn("[x]", captured["candidate_roadmap.md"])
        self.assertIn("— PASS", captured["candidate_progress.md"])
        self.assertFalse((self.root / ".git/sand-maw-round.json").exists())
        self.assertFalse((self.root / "checks.log").exists())

    def test_sigkill_during_independent_gate(self):
        self.interrupt_fixture("gatecrash")
        self.assertEqual((self.root / "roadmap.md").read_text(), ROADMAP)
        result = self.invoke()
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertEqual((self.root / "roadmap.md").read_text(), ROADMAP)
        self.assertEqual((self.root / "checks.log").read_text().splitlines(), ["test"])
        self.assertNotIn("— PASS", (self.root / "progress.md").read_text())

    def test_timeout_stops(self):
        result = self.invoke("timeout", "--timeout", "1")
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn("timed out", result.stderr)
        self.assertEqual((self.root / "roadmap.md").read_text(), ROADMAP)
        self.assertFalse((self.root / ".git/sand-maw-round.json").exists())
        self.assertFalse((self.root / "checks.log").exists())

    def test_invalid_journal_fails_closed_even_with_all_checked(self):
        done = ROADMAP.replace("[ ]", "[x]")
        (self.root / "roadmap.md").write_text(done)
        journal = self.root / ".git/sand-maw-round.json"
        journal.write_text("{")
        result = self.invoke()
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertNotIn("All approved tasks complete", result.stdout)
        self.assertTrue(journal.exists())
        self.assertEqual((self.root / "roadmap.md").read_text(), done)


if __name__ == "__main__":
    unittest.main()

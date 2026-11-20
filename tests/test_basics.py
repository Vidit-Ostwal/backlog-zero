"""Offline tests: no network, no GitHub, no Claude. Run with: python3 -m unittest discover -s tests"""
import importlib
import json
import os
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

ISSUE = dict(repo="o/r", number=1, head="/w/head", limit=100, labels="- a: b", meta="{}")
PR = dict(ISSUE, base="/w/base", preface="", head_note="(cwd)", diff="", gate="G", feedback="{}", issue="{}",
          rebase="R", trivial_hint="H")


class PromptTests(unittest.TestCase):
    def test_every_prompt_renders_with_the_values_the_code_passes(self):
        from triage import prompts
        for name, prompt, values in (("issue", prompts.PROMPT_ISSUE, ISSUE), ("pr", prompts.PROMPT_PR, PR),
                                     ("same session", prompts.PREFACE_SAME, {"issue": 1}),
                                     ("refresh", prompts.PROMPT_REFRESH, {"facts": "x"}), ("chat", prompts.PROMPT_CHAT, {"message": "m"})):
            text = prompt.format(**values)
            self.assertFalse(re.search(r"\{[a-z_]+\}", text), f"{name}: a placeholder was left unfilled")

    def test_settings_flow_into_the_issue_prompt(self):
        saved = {k: os.environ.get(k) for k in ("TRIAGE_PROJECT_SCOPE", "TRIAGE_TEST_COMMAND")}
        os.environ["TRIAGE_PROJECT_SCOPE"], os.environ["TRIAGE_TEST_COMMAND"] = "the Foo library", "`npm test`"
        try:
            from triage import config, prompts
            importlib.reload(config); importlib.reload(prompts)
            text = prompts.PROMPT_ISSUE.format(**ISSUE)
            self.assertIn("(the Foo library)", text)
            self.assertIn("`npm test`", text)
        finally:
            for k, v in saved.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
            importlib.reload(config); importlib.reload(prompts)

    def test_prompts_mark_outside_text_as_untrusted(self):
        for name in ("common", "issue", "pr"):
            self.assertIn("untrusted", (ROOT / "prompts" / f"{name}.md").read_text(), name)


class GateTests(unittest.TestCase):
    def test_tests_and_docs_do_not_count_and_the_limit_is_exclusive(self):
        from triage.gate import gate_from_files
        g = gate_from_files([{"path": "src/a.py", "additions": 60, "deletions": 39},
                             {"path": "src/tests/t.py", "additions": 500, "deletions": 0},
                             {"path": "docs/x.md", "additions": 50, "deletions": 0}])
        self.assertEqual((g["added"], g["removed"], g["changed"], g["passes"]), (60, 39, 99, True))
        self.assertEqual((g["excluded"]["tests"], g["excluded"]["docs"]), (500, 50))
        self.assertFalse(gate_from_files([{"path": "a.py", "additions": 100, "deletions": 0}])["passes"])

    def test_a_folder_name_must_match_exactly(self):
        from triage.gate import gate_from_files
        self.assertEqual(gate_from_files([{"path": "src/contest/a.py", "additions": 5, "deletions": 0}])["changed"], 5)


class SchemaTests(unittest.TestCase):
    def test_required_fields_are_defined(self):
        from triage.schemas import ISSUE_SCHEMA, PR_SCHEMA
        for schema in (ISSUE_SCHEMA, PR_SCHEMA):
            self.assertFalse(set(schema["required"]) - set(schema["properties"]))
            json.dumps(schema)                      # must be serializable: it is passed to the claude CLI

    def test_both_reports_carry_next_steps_and_labels(self):
        from triage.schemas import ISSUE_SCHEMA, PR_SCHEMA
        for schema in (ISSUE_SCHEMA, PR_SCHEMA):
            self.assertTrue({"next_steps", "suggested_labels", "verdict"} <= set(schema["required"]))


class PriorityTests(unittest.TestCase):
    def prio(self, **kw):
        from triage.policy import derive_priority
        r = {"relevance": {"verdict": "relevant"}, "type": "bug", "verdict": "needs_human", **kw}
        derive_priority(r)
        return r["priority"]

    def test_severity_sets_the_level(self):
        self.assertEqual(self.prio(severity="critical", frequency="rare"), "p1")
        self.assertEqual(self.prio(severity="major", frequency="niche", fix_size="small"), "p2")
        self.assertEqual(self.prio(severity="minor", frequency="niche"), "p3")
        self.assertEqual(self.prio(severity="cosmetic", frequency="common"), "p4")

    def test_a_common_problem_with_a_small_fix_moves_up(self):
        self.assertEqual(self.prio(severity="major", frequency="common", fix_size="small"), "p1")
        self.assertEqual(self.prio(severity="minor", frequency="common"), "p2")

    def test_irrelevant_or_closing_is_always_p4(self):
        self.assertEqual(self.prio(severity="critical", relevance={"verdict": "spam"}), "p4")
        self.assertEqual(self.prio(severity="critical", verdict="close"), "p4")

    def test_priority_is_not_asked_of_claude(self):
        from triage.schemas import ISSUE_SCHEMA
        self.assertNotIn("priority", ISSUE_SCHEMA["properties"])


class PolicyTests(unittest.TestCase):
    def job(self):
        from triage.state import new_job
        return new_job("test-job")

    def test_a_pr_over_the_gate_is_never_merge(self):
        from triage.policy import enforce_gate
        report = {"verdict": "merge", "verdict_reason": "ok", "review_action": "approve"}
        enforce_gate("pr", report, {"passes": False, "changed": 300, "limit": 100}, [], self.job())
        self.assertEqual((report["verdict"], report["review_action"]), ("needs_human", "comment"))

    def test_open_requested_changes_block_merge(self):
        from triage.policy import enforce_feedback
        report = {"verdict": "merge", "verdict_reason": "ok", "review_action": "approve"}
        enforce_feedback(report, {"decision": "CHANGES_REQUESTED"}, self.job())
        self.assertEqual(report["verdict"], "needs_human")

    def test_a_clean_pr_keeps_its_verdict(self):
        from triage.policy import enforce_feedback, enforce_gate
        report = {"verdict": "merge", "verdict_reason": "ok", "review_action": "approve"}
        enforce_gate("pr", report, {"passes": True, "changed": 5, "limit": 100}, [], self.job())
        enforce_feedback(report, {"decision": "APPROVED"}, self.job())
        self.assertEqual(report["verdict"], "merge")


class ReviewIdTests(unittest.TestCase):
    def test_counts_reviews_of_the_same_commit_pair(self):
        import tempfile
        import triage.store as store
        def rep(head, base, mode="new"):
            return json.dumps({"report": {}, "meta": {"head_sha": head * 9, "rebase": {"base_sha": base * 9}, "mode": mode}})
        with tempfile.TemporaryDirectory() as d:
            old, store.DATA = store.DATA, Path(d)
            try:
                h = store.DATA / "history" / "k"
                h.mkdir(parents=True)
                for ts, body in [("1", rep("a", "m")), ("2", rep("a", "m")), ("3", rep("b", "m")), ("4", rep("b", "m", "refresh"))]:
                    (h / f"{ts}.json").write_text(body)
                rows = store.history_list("k")
            finally:
                store.DATA = old
        self.assertEqual([r["review_id"] for r in rows],
                         [None, "mmmmmmmmm_bbbbbbbbb_1", "mmmmmmmmm_aaaaaaaaa_2", "mmmmmmmmm_aaaaaaaaa_1"])
        self.assertEqual([r["review_no"] for r in rows][1:], [3, 2, 1])


class CiSummaryTests(unittest.TestCase):
    def test_states(self):
        from triage.github_read import ci_summary
        run = lambda n, st, c=None: {"__typename": "CheckRun", "name": n, "status": st, "conclusion": c}  # noqa: E731
        self.assertEqual(ci_summary([])["state"], "none")
        self.assertEqual(ci_summary([run("a", "COMPLETED", "SUCCESS"), run("b", "COMPLETED", "SKIPPED")])["state"], "success")
        bad = ci_summary([run("a", "COMPLETED", "SUCCESS"), run("t", "COMPLETED", "FAILURE"), run("p", "IN_PROGRESS")])
        self.assertEqual((bad["state"], bad["failing"], bad["pending"]), ("failure", ["t"], ["p"]))
        self.assertEqual(ci_summary([run("a", "COMPLETED", "SUCCESS"), run("w", "COMPLETED", "ACTION_REQUIRED")])["state"], "waiting")
        self.assertEqual(ci_summary([run("a", "COMPLETED", "SUCCESS"), run("p", "QUEUED")])["state"], "pending")
        self.assertEqual(ci_summary([{"__typename": "StatusContext", "context": "ci", "state": "ERROR"}])["state"], "failure")


class CiAutoApproveTests(unittest.TestCase):
    """The app only approves held workflows when the maintainer allowed it and the reviewed commit is untouched."""

    def setUp(self):
        import tempfile
        import triage.ci as ci
        import triage.store as store
        self.ci, self.store, self.tmp = ci, store, tempfile.TemporaryDirectory()
        self.saved = (store.DATA, store.SETTINGS, ci.DATA, ci.CI_DIR, ci.pr_ci, ci.approve_workflows, ci.run, ci.notify)
        d = Path(self.tmp.name)
        store.DATA, store.SETTINGS, ci.DATA, ci.CI_DIR = d, d / "settings.json", d, d / "ci"
        self.approved, self.files = [], ["src/a.py"]
        self.state = {"head": "a" * 40, "pr_state": "OPEN", "state": "waiting", "passed": 0, "failing": [], "pending": [], "waiting": ["Tests"], "total": 1}
        ci.pr_ci = lambda r, n: dict(self.state)
        ci.approve_workflows = lambda r, n, h: self.approved.append(h) or {"approved": 1, "failed": 0, "names": ["Tests"]}
        ci.run = lambda cmd, **k: type("P", (), {"stdout": "\n".join(self.files)})()
        ci.notify = lambda *a, **k: None
        self.report = {"report": {"verdict": "merge"}, "meta": {"head_sha": "a" * 40, "gate": {"passes": True}}}

    def tearDown(self):
        s = self.saved
        self.store.DATA, self.store.SETTINGS, self.ci.DATA, self.ci.CI_DIR = s[:4]
        self.ci.pr_ci, self.ci.approve_workflows, self.ci.run, self.ci.notify = s[4:]
        self.tmp.cleanup()

    def go(self):
        return self.ci.check("o/r", 1, report=self.report, allow_approve=True)

    def test_off_by_default(self):
        self.go()
        self.assertEqual(self.approved, [])

    def test_approves_when_allowed_and_reviewed(self):
        self.store.set_auto_ci("o/r", True)
        r = self.go()
        self.assertEqual(self.approved, ["a" * 40])
        self.assertIn("Approved", r["note"])

    def test_never_for_unreviewed_commit_workflow_files_closing_or_gate(self):
        self.store.set_auto_ci("o/r", True)
        self.report["meta"]["head_sha"] = "b" * 40
        self.assertIn("new commits", self.go()["note"])
        self.report["meta"]["head_sha"] = "a" * 40
        self.files = [".github/workflows/ci.yml"]
        self.assertIn(".github/", self.go()["note"])
        self.files = ["src/a.py"]
        self.report["report"]["verdict"] = "close"
        self.assertIn("closing", self.go()["note"])
        self.report["report"]["verdict"] = "merge"
        self.report["meta"]["gate"]["passes"] = False
        self.assertIn("size gate", self.go()["note"])
        self.assertEqual(self.approved, [])

    def test_history_only_records_changes(self):
        self.go()
        self.go()
        self.state["state"] = "success"
        r = self.go()
        self.assertEqual([h["state"] for h in r["history"]], ["waiting", "success"])


class StaticTests(unittest.TestCase):
    def test_index_only_references_files_that_exist(self):
        html = (ROOT / "static" / "index.html").read_text()
        refs = re.findall(r'(?:src|href)="(/static/[^"]+)"', html)
        self.assertGreater(len(refs), 10)
        for ref in refs:
            self.assertTrue((ROOT / ref.lstrip("/")).is_file(), ref)


class BrandTests(unittest.TestCase):
    def test_the_name_is_a_setting(self):
        from triage import config
        self.assertTrue(config.APP_NAME and config.APP_TAGLINE)
        self.assertIn(config.APP_NAME, (ROOT / "static" / "index.html").read_text())   # the page default matches



class PlannerTests(unittest.TestCase):
    def test_set_aside_and_bring_back(self):
        import tempfile
        from pathlib import Path
        from triage import store
        old = store.PLANNER
        store.PLANNER = Path(tempfile.mkdtemp()) / "planner.json"
        try:
            self.assertEqual(store.planner_list("o/r"), {})
            e = store.planner_set("o/r", 7, "no_action", " waiting on upstream ")
            self.assertEqual(e["7"]["tag"], "no_action")
            self.assertEqual(e["7"]["note"], "waiting on upstream")
            self.assertEqual(store.planner_list("o/other"), {})
            with self.assertRaises(ValueError):
                store.planner_set("o/r", 8, "bogus")
            self.assertEqual(store.planner_set("o/r", 7, ""), {})
        finally:
            store.PLANNER = old


class RulesTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        from pathlib import Path
        from triage import config
        self.old = config.PROMPTS_DIR
        config.PROMPTS_DIR = Path(tempfile.mkdtemp())
        self.config = config

    def tearDown(self):
        self.config.PROMPTS_DIR = self.old

    def test_add_append_remove_and_both(self):
        from triage import rules
        self.assertEqual(rules.apply_rules([{"target": "both", "rule": "Check Windows paths."}]), 2)
        self.assertEqual(rules.list_rules(), {"issue": ["Check Windows paths."], "pr": ["Check Windows paths."]})
        self.assertEqual(rules.apply_rules([{"target": "pr", "rule": "Check Windows paths."}]), 0)      # no duplicates
        rules.apply_rules([{"target": "pr", "rule": "Check Windows and macOS paths.", "replaces": "Check Windows paths."}])
        self.assertEqual(rules.list_rules()["pr"], ["Check Windows paths.", "Check Windows and macOS paths."])   # never reworded: added as its own line
        rules.remove_rule("pr", 0)
        rules.remove_rule("pr", 0)
        self.assertEqual(rules.list_rules()["pr"], [])
        with self.assertRaises(ValueError):
            rules.apply_rules([{"target": "nope", "rule": "x"}])
        with self.assertRaisesRegex(ValueError, "issue or pr"):
            rules.remove_rule("nope", 0)
        with self.assertRaisesRegex(ValueError, "already gone"):
            rules.remove_rule("pr", 5)

    def test_rules_reach_the_prompt_before_untrusted_data_and_braces_survive(self):
        from triage import prompts, rules
        base = prompts.PROMPT_ISSUE.format(repo="o/r", number=1, head="h", limit=100, labels="", meta="M")
        rules.apply_rules([{"target": "issue", "rule": "Return {json} when unsure."}])
        out = prompts.PROMPT_ISSUE.format(repo="o/r", number=1, head="h", limit=100, labels="", meta="M")
        self.assertIn("- Return {json} when unsure.", out)
        i = out.index("Maintainer rules")
        self.assertLess(i, out.index("\n<untrusted>\n"))
        self.assertIn("inside <untrusted> tags was written", out)        # the sentence in common.md is left whole
        self.assertGreater(i, out.index("Return ONLY the structured report."))
        self.assertNotIn("Maintainer rules", base)
        self.assertNotIn("Maintainer rules", prompts.PROMPT_PR.format(repo="o/r", number=1, head="h", base="b", gate="", rebase="", limit=100,
                                                                       labels="", issue="", feedback="", meta="", diff="", preface="", head_note="",
                                                                       trivial_hint=""))


class LiveSessionTests(unittest.TestCase):
    """A fake `claude` that answers each stream-json line with a result event, to test the open-session lifecycle."""
    FAKE = (
        "#!/usr/bin/env python3\nimport sys, json\n"
        "n = 0\n"
        "for line in sys.stdin:\n"
        "    n += 1\n"
        "    print(json.dumps({'type': 'result', 'result': 'reply %d to %s' % (n, json.loads(line)['message']['content']), 'session_id': 'x'}), flush=True)\n")

    def setUp(self):
        import stat
        import tempfile
        from pathlib import Path
        from triage import live
        self.live = live
        self.dir = Path(tempfile.mkdtemp())
        self.fake = self.dir / "claude"
        self.fake.write_text(self.FAKE)
        self.fake.chmod(self.fake.stat().st_mode | stat.S_IEXEC)
        live.RECENT = self.dir / "sessions.json"
        self.old = (live.SESSION_IDLE_SEC, live.MAX_OPEN_SESSIONS)

    def tearDown(self):
        self.live.close_all()
        self.live.SESSION_IDLE_SEC, self.live.MAX_OPEN_SESSIONS = self.old

    def job(self):
        return {"events": [], "seq": 0, "queued": 0, "status": "running"}

    def test_one_process_answers_several_messages(self):
        s = self.live.ensure("sid1", [str(self.fake)], self.dir, "Issue #1: a", "o/r", "issue", 1)
        a = self.live.turn(s, "hi", self.job(), [])
        b = self.live.turn(s, "again", self.job(), [])
        self.assertEqual(a[0]["result"], "reply 1 to hi")
        self.assertEqual(b[0]["result"], "reply 2 to again")      # the same process remembered it was asked before
        self.assertIs(self.live.get("sid1"), s)
        snap = self.live.snapshot()
        self.assertEqual([r["name"] for r in snap["open"]], ["Issue #1: a"])
        self.assertEqual(snap["open"][0]["state"], "idle")

    def test_idle_sessions_are_closed_and_listed_for_resuming(self):
        self.live.SESSION_IDLE_SEC = 0
        s = self.live.ensure("sid2", [str(self.fake)], self.dir, "PR #2: b", "o/r", "pr", 2)
        self.live.turn(s, "hi", self.job(), [])
        import time
        s.last_used -= 5
        with self.live._lock:
            for x in list(self.live._open.values()):          # one pass of what the reaper does
                if not x.busy and time.time() - x.last_used > self.live.SESSION_IDLE_SEC:
                    self.live._drop(x, "idle")
        self.assertIsNone(self.live.get("sid2"))
        self.assertEqual([r["name"] for r in self.live.snapshot()["recent"]], ["PR #2: b"])

    def test_the_least_recently_used_idle_session_makes_room(self):
        self.live.MAX_OPEN_SESSIONS = 2
        for i in (1, 2):
            s = self.live.ensure(f"s{i}", [str(self.fake)], self.dir, f"Issue #{i}", "o/r", "issue", i)
            self.live.turn(s, "x", self.job(), [])
        self.live.ensure("s3", [str(self.fake)], self.dir, "Issue #3", "o/r", "issue", 3)
        self.assertEqual(sorted(r["sid"] for r in self.live.snapshot()["open"]), ["s2", "s3"])

    def test_a_process_that_died_is_reported_so_the_caller_can_reopen(self):
        s = self.live.ensure("sid4", [str(self.fake)], self.dir, "Issue #4", "o/r", "issue", 4)
        s.proc.kill()
        s.proc.wait()
        with self.assertRaises(self.live.Gone):
            self.live.turn(s, "hi", self.job(), [])

if __name__ == "__main__":
    unittest.main()


class RunFolderTests(unittest.TestCase):
    """Each run gets its own checkout folders, so closing an old session cannot delete a newer run's checkout."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        from triage import gitrepo
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name)
        self._old_work = gitrepo.WORK
        gitrepo.WORK = self.work
        self.clone = self.work / "o__r"
        sh = lambda *a: subprocess.run(a, cwd=self.clone, check=True, capture_output=True)
        self.clone.mkdir()
        sh("git", "init", "-q", "-b", "main")
        sh("git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init")

    def tearDown(self):
        from triage import gitrepo
        gitrepo.WORK = self._old_work
        self.tmp.cleanup()

    def test_two_runs_on_one_item_get_different_folders(self):
        from triage.gitrepo import run_dirs
        a, b = run_dirs("o__r__issue1"), run_dirs("o__r__issue1")
        self.assertNotEqual(a[0], b[0])
        self.assertNotEqual(a[0], a[1])

    def test_closing_the_old_session_keeps_the_new_runs_checkout(self):
        from triage.gitrepo import add_worktree, drop_worktree, run_dirs
        (self.work / "wt").mkdir()
        old, _ = run_dirs("o__r__issue1")
        new, _ = run_dirs("o__r__issue1")
        add_worktree(self.clone, "o/r", old, "main")
        add_worktree(self.clone, "o/r", new, "main")
        drop_worktree(self.clone, "o/r", old)          # what the old session's cleanup does when it closes
        self.assertFalse(old.exists())
        self.assertTrue(new.exists())

    def test_old_reports_fall_back_to_the_fixed_names(self):
        from triage.gitrepo import saved_dirs
        head, base = saved_dirs("o/r", "issue", 999999)
        self.assertEqual(head.name, "o__r__issue999999-head")
        self.assertEqual(base.name, "o__r__issue999999-base")

    def test_the_sweep_recognizes_both_folder_names(self):
        from triage.gitrepo import NAME_RE
        for name in ("o__r__issue12-head", "o__r__pr7-3fa2b9c1-base"):
            m = NAME_RE.match(name)
            self.assertTrue(m, name)
        self.assertEqual(NAME_RE.match("o__r__pr7-3fa2b9c1-base")["n"], "7")

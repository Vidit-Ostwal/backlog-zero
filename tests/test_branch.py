"""Rebase, conflict and "no meaningful change" logic, on throwaway git repositories. Offline."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from triage.branch import conflict_comment, diff_nature, nature_text, rebase_onto, rebase_text   # noqa: E402


def git(cwd, *args):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=cwd, check=True,
                          capture_output=True, text=True).stdout.strip()


def make_repo(tmp):
    """main has a.txt (3 lines) and b.txt; returns the repo path."""
    git(tmp, "init", "-q", "-b", "main")
    (Path(tmp) / "a.txt").write_text("one\ntwo\nthree\n")
    (Path(tmp) / "b.txt").write_text("b\n")
    git(tmp, "add", "-A"); git(tmp, "commit", "-q", "-m", "base")
    return tmp


class RebaseTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.repo = make_repo(self.tmp.name)
        git(self.repo, "checkout", "-q", "-b", "feature")

    def commit(self, name, text, msg):
        (Path(self.repo) / name).write_text(text); git(self.repo, "add", "-A"); git(self.repo, "commit", "-q", "-m", msg)

    def test_up_to_date_branch_is_left_alone(self):
        self.commit("a.txt", "one\nTWO\nthree\n", "feature change")
        r = rebase_onto(self.repo, "main")
        self.assertEqual((r["status"], r["behind"]), ("up_to_date", 0))

    def test_a_clean_rebase_puts_the_branch_on_the_latest_main(self):
        self.commit("a.txt", "one\nTWO\nthree\n", "feature change")
        git(self.repo, "checkout", "-q", "main"); self.commit("b.txt", "b2\n", "main moved")
        git(self.repo, "checkout", "-q", "feature")
        r = rebase_onto(self.repo, "main")
        self.assertEqual((r["status"], r["behind"]), ("rebased", 1))
        self.assertEqual(git(self.repo, "rev-list", "--count", "main..HEAD"), "1")     # the feature commit sits on top of main now
        self.assertEqual((Path(self.repo) / "b.txt").read_text(), "b2\n")

    def test_a_conflict_is_reported_with_its_files_and_the_checkout_is_restored(self):
        self.commit("a.txt", "one\nFEATURE\nthree\n", "feature change")
        before = git(self.repo, "rev-parse", "HEAD")
        git(self.repo, "checkout", "-q", "main"); self.commit("a.txt", "one\nMAIN\nthree\n", "main change")
        git(self.repo, "checkout", "-q", "feature")
        r = rebase_onto(self.repo, "main")
        self.assertEqual((r["status"], r["files"]), ("conflict", ["a.txt"]))
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), before)                   # aborted: still the PR as submitted
        self.assertEqual(git(self.repo, "status", "--porcelain"), "")


class DiffNatureTests(unittest.TestCase):
    def diff(self, path, *lines):
        return f"diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n@@ -1 +1 @@\n" + "\n".join(lines) + "\n"

    def test_only_comments_and_blank_lines_is_trivial(self):
        n = diff_nature(self.diff("src/a.py", "-# old note", "+# new note", "+", "-// c"))
        self.assertTrue(n["trivial"]); self.assertEqual((n["code"], n["comment"], n["blank"]), (0, 3, 1))

    def test_one_code_line_makes_it_meaningful(self):
        self.assertFalse(diff_nature(self.diff("src/a.py", "-# note", "+x = 2"))["trivial"])

    def test_tests_and_docs_are_not_looked_at(self):
        d = self.diff("tests/test_a.py", "+assert 1") + self.diff("docs/a.md", "+text") + self.diff("README.md", "+hi")
        n = diff_nature(d); self.assertEqual((n["code"], n["trivial"]), (0, False))

    def test_the_hint_text(self):
        self.assertIn("comments or blank", nature_text({"code": 0, "comment": 2, "blank": 1, "trivial": True}))
        self.assertIn("are code", nature_text({"code": 4, "comment": 1, "blank": 0, "trivial": False}))


class TextTests(unittest.TestCase):
    def test_the_conflict_comment_mentions_the_author_and_the_files(self):
        c = conflict_comment("ana", "main", ["a.py", "b.py"])
        self.assertTrue(c.startswith("Hi @ana") and "`a.py`" in c and "rebase" in c)

    def test_the_prompt_text_says_what_happened(self):
        self.assertIn("MERGE CONFLICTS", rebase_text({"status": "conflict", "base": "main", "base_sha": "abc", "files": ["a"], "behind": 1}, "main"))
        self.assertIn("rebased it locally", rebase_text({"status": "rebased", "base": "main", "base_sha": "abc", "behind": 3}, "main"))


class RuleTests(unittest.TestCase):
    def job(self):
        from triage.state import new_job
        return new_job("rule-test")

    def test_conflict_blocks_merge_and_approval(self):
        from triage.policy import enforce_conflict
        r = {"verdict": "merge", "verdict_reason": "ok", "review_action": "approve"}
        enforce_conflict(r, {"status": "conflict", "base": "main"}, self.job())
        self.assertEqual((r["verdict"], r["review_action"]), ("needs_changes", "comment"))

    def test_a_comment_only_change_is_suggested_for_closing_with_a_comment(self):
        from triage.policy import enforce_meaningful
        r = {"verdict": "merge", "verdict_reason": "ok", "review_action": "approve", "review_comment": "",
             "meaningful_change": {"verdict": "yes", "note": ""}}
        enforce_meaningful(r, {"trivial": True}, self.job(), "CLOSING")
        self.assertEqual((r["verdict"], r["review_action"], r["review_comment"], r["meaningful_change"]["verdict"]), ("close", "comment", "CLOSING", "no"))

    def test_a_meaningful_change_is_left_alone(self):
        from triage.policy import enforce_meaningful
        r = {"verdict": "merge", "verdict_reason": "ok", "meaningful_change": {"verdict": "yes", "note": ""}}
        enforce_meaningful(r, {"trivial": False}, self.job(), "CLOSING")
        self.assertEqual(r["verdict"], "merge")


if __name__ == "__main__":
    unittest.main()

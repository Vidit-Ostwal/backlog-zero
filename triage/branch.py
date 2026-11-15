"""Is a PR branch current with its base branch, and does its change matter?

Before a PR is reviewed it is rebased, locally and never pushed, onto the latest base branch, so the review (and the tests
Claude runs) reflect what would actually land. If that is not possible because of conflicts, the review says so and a
comment for the author is drafted. A diff that only touches comments or blank lines is flagged, so closing can be suggested.
"""
import re

from .config import DOC_DIRS, TEST_DIRS
from .gitrepo import _git
from .shell import run

_COMMENT = re.compile(r"^\s*(#|//|/\*|\*/|\*|--|<!--|-->|\"\"\"|''')")
_DOC_FILES = (".md", ".mdx", ".rst", ".txt")


def rebase_onto(dest, base_ref):
    """Rebase the PR checkout in `dest` onto `base_ref` (for example origin/main), locally.

    Returns {"status": "up_to_date" | "rebased" | "conflict" | "error", "base", "base_sha", "behind", ...}.
    On a conflict the rebase is aborted, so the checkout stays as the PR was submitted."""
    out = {"base": base_ref.split("/", 1)[-1], "base_sha": _git(dest, "rev-parse", base_ref)[:9],
           "behind": int(_git(dest, "rev-list", "--count", f"HEAD..{base_ref}", check=False) or 0)}
    if out["behind"] == 0:
        return {**out, "status": "up_to_date"}
    p = run(["git", "-c", "user.name=backlog-zero", "-c", "user.email=backlog-zero@localhost", "rebase", base_ref],
            cwd=dest, check=False, timeout=600)
    if p.returncode == 0:
        return {**out, "status": "rebased"}
    files = _git(dest, "diff", "--name-only", "--diff-filter=U", check=False).split()
    run(["git", "rebase", "--abort"], cwd=dest, check=False, timeout=60)
    if not files:
        return {**out, "status": "error", "note": (p.stderr or p.stdout).strip()[-200:]}
    return {**out, "status": "conflict", "files": files[:20]}


def diff_nature(diff_text):
    """Count the changed lines of a unified diff in main code (files in test and docs folders, and docs files, are ignored)
    as code, comment or blank. `trivial` means only comments and blank lines changed."""
    code = comment = blank = 0
    skip = False
    for line in diff_text.splitlines():
        if line.startswith("diff --git"):
            m = re.match(r"diff --git a/.*? b/(.*)$", line)
            path = m.group(1) if m else ""
            folders = path.lower().split("/")[:-1]
            skip = any(x in TEST_DIRS or x in DOC_DIRS for x in folders) or path.lower().endswith(_DOC_FILES)
        elif skip or line.startswith(("+++", "---")) or not line[:1] in "+-":
            continue
        else:
            body = line[1:]
            if not body.strip():
                blank += 1
            elif _COMMENT.match(body):
                comment += 1
            else:
                code += 1
    return {"code": code, "comment": comment, "blank": blank, "trivial": code == 0 and comment + blank > 0}


def rebase_text(r, base):
    """How the branch state is described to Claude."""
    if not r:
        return f"The app could not check the branch against origin/{base}."
    sha = r["base_sha"]
    if r["status"] == "up_to_date":
        return f"The PR branch is already up to date with origin/{base} ({sha}); the HEAD worktree is exactly the PR."
    if r["status"] == "rebased":
        return (f"The PR branch was {r['behind']} commits behind origin/{base}. The app rebased it locally onto the latest "
                f"origin/{base} ({sha}); the HEAD worktree is that rebased result (nothing was pushed). Review and run tests "
                "on it, because it is what would land.")
    if r["status"] == "conflict":
        return (f"The PR branch has MERGE CONFLICTS with the latest origin/{base} ({sha}) in: {', '.join(r['files'])}. It could "
                "not be rebased, so the HEAD worktree is the PR as submitted. Say in review_comment that the author must rebase "
                f"on the latest {base} and resolve the conflicts. The verdict cannot be merge.")
    return f"The app could not rebase the branch onto origin/{base} ({r.get('note', 'unknown error')}); the HEAD worktree is the PR as submitted."


def nature_text(n):
    if not n:
        return "none"
    if n["trivial"]:
        return f"all {n['comment'] + n['blank']} changed lines in main code are comments or blank lines"
    if n["code"]:
        return f"{n['code']} changed lines in main code are code ({n['comment']} are comments, {n['blank']} blank)"
    return "no changed lines in main code (only tests, docs or nothing)"


def conflict_comment(author, base, files):
    shown = ", ".join(f"`{f}`" for f in files[:8]) + (f" and {len(files) - 8} more" if len(files) > 8 else "")
    return (f"Hi @{author}, this branch has merge conflicts with `{base}` in {shown}. Could you rebase it on the latest `{base}` "
            "and resolve them? Once it is up to date we can review it properly. Thank you!")


CLOSING_COMMENT = ("Thank you for the contribution! This change only touches comments or whitespace and does not change how the "
                   "code behaves, so we are going to close it. If you see a reason it should be kept, please say so and we can "
                   "take another look.")

"""Everything that changes something on GitHub. Each of these runs only after the user confirmed it in the UI,
and each is recorded in the audit log."""
from .config import APPROVE_CI, SUGGEST_LABELS
from .github_read import pending_workflows, pr_branch_info, repo_labels
from .shell import run
from .store import audit


CLOSE_REASONS = {"not_planned": "not planned", "duplicate": "duplicate", "completed": "completed"}


REVIEW_FLAGS = {"approve": "--approve", "comment": "--comment", "request_changes": "--request-changes"}


def github_user():
    p = run(["gh", "api", "user", "--jq", ".login"], check=False)
    return p.stdout.strip() or "unknown"


def close_issue(repo, number, reason, comment):
    if reason not in CLOSE_REASONS:
        raise ValueError("Pick a close reason.")
    cmd = ["gh", "issue", "close", str(number), "-R", repo, "--reason", CLOSE_REASONS[reason]]
    if comment.strip():
        cmd.append(f"--comment={comment.strip()[:20000]}")
    entry = {"repo": repo, "kind": "issue", "number": number, "action": "close", "reason": reason,
             "body": comment[:20000], "user": github_user()}
    try:
        run(cmd, timeout=60)
    except Exception as e:  # noqa: BLE001
        audit({**entry, "ok": False, "error": str(e)[:300]})
        raise
    audit({**entry, "ok": True})


def review_pr(repo, number, action, body):
    if action not in REVIEW_FLAGS:
        raise ValueError("Unknown review action.")
    body = body.strip()[:20000]
    if action != "approve" and not body:
        raise ValueError("A comment is required for this kind of review.")
    cmd = ["gh", "pr", "review", str(number), "-R", repo, REVIEW_FLAGS[action]]
    if body:
        cmd += ["--body-file", "-"]
    entry = {"repo": repo, "kind": "pr", "number": number, "action": action, "body": body, "user": github_user()}
    try:
        run(cmd, timeout=60, input=body or None)
    except Exception as e:  # noqa: BLE001
        audit({**entry, "ok": False, "error": str(e)[:300]})
        raise
    audit({**entry, "ok": True})


def close_pr(repo, number, comment):
    """Close a pull request without merging, with an optional comment."""
    cmd = ["gh", "pr", "close", str(number), "-R", repo]
    if comment.strip():
        cmd.append(f"--comment={comment.strip()[:20000]}")
    entry = {"repo": repo, "kind": "pr", "number": number, "action": "close_pr", "body": comment[:20000], "user": github_user()}
    try:
        run(cmd, timeout=60)
    except Exception as e:  # noqa: BLE001
        audit({**entry, "ok": False, "error": str(e)[:300]})
        raise
    audit({**entry, "ok": True})


def add_labels(repo, kind, number, labels):
    labels = [l for l in dict.fromkeys(labels) if l in SUGGEST_LABELS]
    if not labels:
        raise ValueError("Pick one of the suggested labels.")
    known = repo_labels(repo)
    missing = [l for l in labels if known and l not in known]
    if missing:
        raise ValueError(f"The label {missing[0]} does not exist in {repo}. Create it on GitHub first.")
    cmd = ["gh", "issue" if kind == "issue" else "pr", "edit", str(number), "-R", repo]
    for l in labels:
        cmd += ["--add-label", l]
    entry = {"repo": repo, "kind": kind, "number": number, "action": "label", "labels": labels, "user": github_user()}
    try:
        run(cmd, timeout=60)
    except Exception as e:  # noqa: BLE001
        audit({**entry, "ok": False, "error": str(e)[:300]})
        raise
    audit({**entry, "ok": True})


def update_pr_branch(repo, number, method, expected_head):
    """Bring a PR's branch up to date with its base branch, through GitHub's update-branch API."""
    if method not in ("merge", "rebase"):
        raise ValueError("Pick merge or rebase.")
    info = pr_branch_info(repo, number)
    if info["state"] != "OPEN":
        raise ValueError("The PR is not open.")
    if not expected_head or info["head"] != expected_head:
        raise ValueError("The PR has new commits since you looked at it. Reload and review them first.")
    if not info["can_modify"]:
        raise ValueError("The author did not allow maintainers to edit this branch.")
    if info["merge_state"] == "DIRTY" or info["mergeable"] == "CONFLICTING":
        raise ValueError(f"The branch has merge conflicts with {info['base']}, so GitHub cannot update it. The author has to resolve them.")
    if info["behind"] == 0:
        raise ValueError(f"The branch is already up to date with {info['base']}.")
    entry = {"repo": repo, "kind": "pr", "number": number, "action": "update_branch", "method": method, "base": info["base"],
             "head": info["head"][:9], "user": github_user()}
    try:
        run(["gh", "api", "-X", "PUT", f"repos/{repo}/pulls/{number}/update-branch", "-f", f"update_method={method}",
             "-f", f"expected_head_sha={info['head']}"], timeout=60)
    except Exception as e:  # noqa: BLE001
        audit({**entry, "ok": False, "error": str(e)[:300]})
        raise
    audit({**entry, "ok": True})


def approve_workflows(repo, number, expected_head):
    if not APPROVE_CI:
        raise ValueError("Approving workflow runs is turned off (TRIAGE_APPROVE_CI_WORKFLOWS=false). Approve them on GitHub.")
    cur = pending_workflows(repo, number)
    if cur["state"] != "OPEN":
        raise ValueError("The PR is not open.")
    if not expected_head or cur["head"] != expected_head:
        raise ValueError("The PR has new commits since you looked at it. Reload and review them first.")
    if not cur["runs"]:
        raise ValueError("No workflows are waiting for approval on this commit.")
    ok, errs = [], []
    for r in cur["runs"]:
        try:
            run(["gh", "api", "-X", "POST", f"repos/{repo}/actions/runs/{r['id']}/approve"], timeout=60)
            ok.append(r["id"])
        except Exception as e:  # noqa: BLE001
            errs.append(str(e)[:200])
    audit({"repo": repo, "kind": "pr", "number": number, "action": "approve_workflows", "head": cur["head"],
           "runs": ok, "ok": bool(ok), "error": "; ".join(errs)[:300], "user": github_user()})
    if not ok:
        raise RuntimeError(errs[0] if errs else "nothing was approved")
    return {"approved": len(ok), "failed": len(errs), "names": [r["name"] for r in cur["runs"]]}


MERGE_FLAGS = {"squash": "--squash", "merge": "--merge", "rebase": "--rebase"}


def merge_pr(repo, number, method, expected_head, auto):
    """Merge a PR now, or turn on auto-merge so GitHub merges it once the required checks pass."""
    if method not in MERGE_FLAGS:
        raise ValueError("Pick how to merge: squash, merge commit or rebase.")
    info = pr_branch_info(repo, number)
    if info["state"] != "OPEN":
        raise ValueError("The PR is not open.")
    if not expected_head or info["head"] != expected_head:
        raise ValueError("The PR has new commits since you looked at it. Reload and review them first.")
    cmd = ["gh", "pr", "merge", str(number), "-R", repo, MERGE_FLAGS[method], "--match-head-commit", expected_head]
    if auto:
        cmd.append("--auto")
    entry = {"repo": repo, "kind": "pr", "number": number, "action": "auto_merge" if auto else "merge", "method": method,
             "head": expected_head[:9], "user": github_user()}
    try:
        run(cmd, timeout=60)
    except Exception as e:  # noqa: BLE001
        audit({**entry, "ok": False, "error": str(e)[:300]})
        raise
    audit({**entry, "ok": True})

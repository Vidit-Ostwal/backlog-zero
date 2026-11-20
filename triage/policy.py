"""Rules applied to Claude's verdict after the fact, so a wrong 'merge' cannot stand: the size gate and open requested changes."""
from .config import GATE_LIMIT
from .state import log


def enforce_feedback(report, fb, job):
    """A PR with changes requested by a reviewer that are still open cannot be 'merge'."""
    if not report or not fb:
        return
    if report.get("verdict") == "merge" and fb.get("decision") == "CHANGES_REQUESTED":
        report["verdict_reason"] = "A reviewer has requested changes that are still open. " + report.get("verdict_reason", "")
        report["verdict"], report["feedback_downgraded"] = "needs_human", True
        if report.get("review_action") == "approve":
            report["review_action"] = "comment"
        log(job, "step", "Verdict lowered from merge to needs_human: changes requested by a reviewer are still open")


def enforce_gate(kind, report, gate, rel_full, job):
    """A PR over the size gate can never be 'merge'; an issue needs an open related PR that passes it."""
    if not report:
        return
    if report.get("verdict") == "merge":
        if kind == "pr" and gate and not gate["passes"]:
            why = f"{gate['changed']} changed lines outside tests and docs, over the {gate['limit']}-line limit"
        elif kind == "issue" and not any(p["state"] == "OPEN" and p["gate"]["passes"] for p in rel_full):
            why = f"no open related PR is under the {GATE_LIMIT}-line limit"
        else:
            why = None
        if why:
            report["verdict_reason"] = f"Held back by the size gate: {why}. " + report.get("verdict_reason", "")
            report["verdict"], report["gate_downgraded"] = "needs_human", True
            if report.get("review_action") == "approve":
                report["review_action"] = "comment"
            log(job, "step", f"Verdict lowered from merge to needs_human: {why}")
    if kind == "pr" and report.get("verdict") != "merge" and report.get("review_action") == "approve":
        report["review_action"] = "comment"


def enforce_conflict(report, rebase, job):
    """A PR that conflicts with its base branch cannot be merged as it is."""
    if not report or not rebase or rebase.get("status") != "conflict":
        return
    if report.get("verdict") == "merge":
        report["verdict_reason"] = f"The branch has merge conflicts with {rebase['base']}. " + report.get("verdict_reason", "")
        report["verdict"] = "needs_changes"
        log(job, "step", "Verdict lowered from merge to needs_changes: the branch has merge conflicts")
    if report.get("review_action") == "approve":
        report["review_action"] = "comment"


def enforce_meaningful(report, nature, job, closing_comment):
    """A diff that only changes comments or blank lines is suggested for closing."""
    if not report:
        return
    mc = report.get("meaningful_change") or {}
    if nature and nature.get("trivial") and mc.get("verdict") != "no":
        mc = report["meaningful_change"] = {"verdict": "no", "note": "Only comments or blank lines changed (checked by the app)."}
    if mc.get("verdict") == "no" and report.get("verdict") != "close":
        report["verdict_reason"] = "No meaningful change. " + report.get("verdict_reason", "")
        report["verdict"] = "close"
        if not report.get("review_comment"):
            report["review_comment"] = closing_comment
        log(job, "step", "Verdict changed to close: the change has no meaningful effect")
    if report.get("verdict") == "close" and report.get("review_action") == "approve":
        report["review_action"] = "comment"



def derive_priority(report):
    """Work out an issue's priority from the report instead of asking Claude for it, so the same answers always give the
    same priority: p1 = fix now, p2 = soon, p3 = normal, p4 = low. Severity sets the level; a common problem with a
    small fix moves up, and anything not relevant, invalid or being closed is p4."""
    if not report:
        return
    rel = (report.get("relevance") or {}).get("verdict", "relevant")
    sev, freq, size = report.get("severity"), report.get("frequency"), report.get("fix_size")
    if rel not in ("relevant", "unclear") or report.get("type") == "invalid" or report.get("verdict") == "close":
        p = "p4"
    elif sev == "critical":
        p = "p1"
    elif sev == "major":
        p = "p1" if freq == "common" and size == "small" else "p2"
    elif sev == "minor":
        p = "p2" if freq == "common" else "p3"
    else:                                   # cosmetic, none, or missing
        p = "p4"
    report["priority"] = p

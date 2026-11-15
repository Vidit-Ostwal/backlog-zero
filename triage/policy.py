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

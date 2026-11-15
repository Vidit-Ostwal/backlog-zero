"""The JSON schemas Claude must answer with: one for an issue triage report, one for a PR review."""
from .config import SUGGEST_LABELS


def _t(desc):
    return {"type": "string", "description": desc}


_TEST = {"enum": ["yes", "no", "unknown", "no_test", "not_applicable"]}


NEXT_STEPS = {"type": "array", "maxItems": 4, "items": {
    "type": "object", "additionalProperties": False, "required": ["label", "message", "kind", "target"],
    "properties": {"label": _t("Button text, max 6 words"),
                   "message": _t("What to do, written as an instruction to yourself in this same session"),
                   "kind": {"enum": ["review_pr", "validate_test", "investigate", "close", "reply", "post_review", "other"]},
                   "target": {"type": "integer", "description": "PR number for review_pr, otherwise 0"}}}}


LABELS_SCHEMA = {"type": "array", "maxItems": 3, "items": {
    "type": "object", "additionalProperties": False, "required": ["label", "reason"],
    "properties": {"label": {"enum": SUGGEST_LABELS}, "reason": _t("One sentence: why this label applies")}}}


PR_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["summary", "root_cause", "reproduced", "repro_details", "tests", "changes", "impact",
                 "risks", "verdict", "verdict_reason", "confidence", "route_to", "minimal", "solves_issue", "issue_test",
                 "test_review", "review_action", "review_comment", "next_steps", "prior_feedback", "suggested_labels",
                 "meaningful_change"],
    "properties": {
        "summary": _t("Max 2 sentences: what the PR does"),
        "root_cause": _t("Max 2 sentences: the root cause the PR addresses"),
        "reproduced": {"enum": ["yes", "no", "unable", "not_applicable"]},
        "repro_details": _t("Max 2 sentences: commands run and result"),
        "tests": {"type": "object", "additionalProperties": False,
                  "required": ["fails_on_base", "passes_on_branch", "evidence"],
                  "properties": {"fails_on_base": _TEST, "passes_on_branch": _TEST, "evidence": _t("Max 2 sentences")}},
        "changes": _t("Max 2 sentences: what the author changed"),
        "impact": _t("Max 2 sentences: blast radius, API / back-compat"),
        "risks": {"type": "array", "items": {"type": "string"}, "maxItems": 4},
        "verdict": {"enum": ["merge", "needs_changes", "needs_human", "close", "needs_info"]},
        "verdict_reason": _t("One sentence"),
        "confidence": {"enum": ["low", "medium", "high"]},
        "route_to": _t("Area / person best placed to review"),
        "next_steps": NEXT_STEPS,
        "suggested_labels": LABELS_SCHEMA,
        "meaningful_change": {"type": "object", "additionalProperties": False, "required": ["verdict", "note"],
                              "properties": {"verdict": {"enum": ["yes", "no", "unclear"]},
                                             "note": _t("One sentence: does the change affect behavior, fix something or add something that matters?")}},
        "prior_feedback": {"type": "object", "additionalProperties": False, "required": ["summary", "unaddressed"],
                           "properties": {"summary": _t("Max 2 sentences on what reviewers already said, or empty if nothing"),
                                          "unaddressed": {"type": "array", "maxItems": 4,
                                                          "items": _t("An open point that the current code does not address yet")}}},
        "review_action": {"enum": ["approve", "comment", "request_changes"]},
        "review_comment": _t("The GitHub review comment to post to the author, markdown, max 8 lines"),
        "minimal": {"type": "object", "additionalProperties": False, "required": ["verdict", "note", "unrelated_changes"],
                    "properties": {"verdict": {"enum": ["yes", "mostly", "no"]},
                                   "note": _t("Max 2 sentences: is the diff the smallest change that solves the problem?"),
                                   "unrelated_changes": {"type": "array", "maxItems": 4, "items": {"type": "string"}}}},
        "solves_issue": {"type": "object", "additionalProperties": False, "required": ["issue", "verdict", "evidence"],
                         "properties": {"issue": {"type": "integer", "description": "Linked issue number, 0 if none"},
                                        "verdict": {"enum": ["yes", "partially", "no", "unknown", "not_applicable"]},
                                        "evidence": _t("Max 2 sentences")}},
        "issue_test": {"type": "object", "additionalProperties": False,
                       "required": ["ran", "fails_on_base", "passes_on_branch", "evidence"],
                       "properties": {"ran": {"enum": ["yes", "no"]}, "fails_on_base": _TEST, "passes_on_branch": _TEST,
                                      "evidence": _t("Max 2 sentences: which test, what happened")}},
        "test_review": {"type": "object", "additionalProperties": False, "required": ["added", "sufficient", "gaps", "note"],
                        "properties": {"added": {"type": "array", "maxItems": 6, "items": _t("test name: what it covers")},
                                       "sufficient": {"enum": ["yes", "partial", "no", "none_added"]},
                                       "gaps": {"type": "array", "maxItems": 4, "items": _t("a missing edge case")},
                                       "note": _t("Max 2 sentences")}},
    },
}


ISSUE_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["tldr", "type", "area", "versions", "severity", "impact", "workaround", "reproduced",
                 "repro_details", "failing_test", "already_fixed", "duplicate_of", "root_cause", "fix_size",
                 "fix_locations", "approach", "risks", "good_first_issue", "related_prs", "verdict",
                 "verdict_reason", "confidence", "priority", "owner", "reply_draft", "relevance", "close_reason", "next_steps", "suggested_labels"],
    "properties": {
        "tldr": _t("One sentence, max 25 words: what the issue is, in plain words"),
        "type": {"enum": ["bug", "feature", "question", "docs", "duplicate", "invalid"]},
        "area": _t("Component or module, max 6 words"),
        "versions": _t("Affected versions, or 'unknown'"),
        "severity": {"enum": ["critical", "major", "minor", "cosmetic", "none"]},
        "impact": _t("Who is affected and how often. Max 2 sentences"),
        "workaround": _t("One sentence, or empty string if there is none"),
        "reproduced": {"enum": ["yes", "no", "unable", "not_applicable"]},
        "repro_details": _t("Max 2 sentences: what you ran and what happened"),
        "failing_test": {"type": "object", "additionalProperties": False, "required": ["path", "code"],
                         "properties": {"path": _t("Suggested test file path, or empty"),
                                        "code": _t("A minimal pytest test that FAILS on main, max 40 lines; empty string if none")}},
        "already_fixed": {"enum": ["no", "yes", "maybe"]},
        "duplicate_of": {"type": "array", "items": {"type": "integer"}, "maxItems": 3},
        "root_cause": _t("Max 3 sentences; name the file and function"),
        "fix_size": {"enum": ["small", "medium", "large", "unknown"]},
        "fix_locations": {"type": "array", "maxItems": 4, "items": _t("path:line - what to change")},
        "approach": _t("Max 3 sentences: the likely fix"),
        "risks": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
        "good_first_issue": {"type": "boolean"},
        "related_prs": {"type": "array", "maxItems": 6,
                        "items": {"type": "object", "additionalProperties": False, "required": ["number", "assessment"],
                                  "properties": {"number": {"type": "integer"}, "assessment": _t("Max 2 sentences: does it really fix this issue?")}}},
        "verdict": {"enum": ["merge", "needs_changes", "needs_human", "close", "needs_info"]},
        "verdict_reason": _t("One sentence"),
        "confidence": {"enum": ["low", "medium", "high"]},
        "priority": {"enum": ["p1", "p2", "p3", "p4"]},
        "owner": _t("Best person or team to handle it, from CODEOWNERS / git history"),
        "reply_draft": _t("Short friendly comment to the reporter (max 4 sentences). When verdict is close, this is the "
                          "comment posted when closing. Empty only if none is needed"),
        "relevance": {"type": "object", "additionalProperties": False, "required": ["verdict", "note"],
                      "properties": {"verdict": {"enum": ["relevant", "promotional", "spam", "off_topic", "unclear"]},
                                     "note": _t("One sentence: why this is or is not about the project")}},
        "close_reason": {"enum": ["not_planned", "duplicate", "completed", "none"]},
        "next_steps": NEXT_STEPS,
        "suggested_labels": LABELS_SCHEMA,
    },
}


_TARGET = {"enum": ["issue", "pr", "both"]}

RULES_SUGGEST_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["rules"],
    "properties": {"rules": {"type": "array", "maxItems": 3, "items": {
        "type": "object", "additionalProperties": False, "required": ["rule", "why", "target"],
        "properties": {"rule": _t("One general imperative rule, max 25 words"), "why": _t("Max 20 words: what the maintainer had to ask"),
                       "target": _TARGET}}}}}

RULES_REVIEW_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["results"],
    "properties": {"results": {"type": "array", "maxItems": 3, "items": {
        "type": "object", "additionalProperties": False, "required": ["rule", "target", "verdict", "final_rule", "replaces", "quote", "reason"],
        "properties": {"rule": _t("The candidate rule, as given"), "target": _TARGET, "verdict": {"enum": ["add", "merge", "skip"]},
                       "final_rule": _t("The wording to store (empty for skip)"), "replaces": _t("Exact text of the maintainer rule it replaces (merge only, else empty)"),
                       "quote": _t("The existing line that overlaps or conflicts, else empty"), "reason": _t("One short sentence for the maintainer")}}}}}

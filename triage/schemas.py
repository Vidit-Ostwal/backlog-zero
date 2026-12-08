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
    "required": ["summary", "impact",
                 "risks", "verdict", "verdict_reason", "confidence", "minimal", "solves_issue", "issue_test",
                 "test_review", "review_action", "review_comment", "next_steps", "prior_feedback", "suggested_labels",
                 "meaningful_change"],
    "properties": {
        "summary": _t("One or two sentences: what the PR changes. Not why it is good or bad"),
        "impact": _t("Max 2 sentences: blast radius, API / back-compat"),
        "risks": {"type": "array", "items": {"type": "string"}, "maxItems": 4},
        "verdict": {"enum": ["merge", "needs_changes", "needs_human", "close", "needs_info"]},
        "verdict_reason": _t("One sentence. The only place to say that tests were not run"),
        "confidence": {"enum": ["low", "medium", "high"]},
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


# The issue report answers seven questions, in this order, so the maintainer can decide from the top down:
# 1 relevant? 2 already handled (fixed or duplicate; PRs are not judged here)? 3 reproduced on main? 4 who is hit, how badly, how often? 5 the bug in the code?
# 6 the fix and its size? 7 the recommendation. Priority is not asked: policy.derive_priority works it out from 4 and 6.
ISSUE_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["tldr", "relevance", "type", "already_fixed", "duplicate_of",
                 "reproduced", "repro_details", "failing_test", "severity", "impact", "frequency", "workaround",
                 "root_cause", "safeguards", "fix_steps", "fix_locations", "fix_size", "backward_compat", "risks",
                 "verdict", "verdict_reason", "close_reason", "reply_draft", "next_steps", "suggested_labels"],
    "properties": {
        "tldr": _t("One sentence, max 25 words: the symptom a user sees, in plain words. Not the cause and no code names"),
        # 1. Is it relevant?
        "relevance": {"type": "object", "additionalProperties": False, "required": ["verdict", "note"],
                      "properties": {"verdict": {"enum": ["relevant", "promotional", "spam", "off_topic", "unclear"]},
                                     "note": _t("One sentence: why this is or is not about the project")}},
        "type": {"enum": ["bug", "feature", "question", "docs", "duplicate", "invalid"]},
        # 2. Is it already handled?
        "already_fixed": {"enum": ["no", "yes", "maybe"]},
        "duplicate_of": {"type": "array", "items": {"type": "integer"}, "maxItems": 3},
        # 3. Did we reproduce it on main?
        "reproduced": {"enum": ["yes", "no", "unable", "not_applicable"]},
        "repro_details": _t("Max 2 sentences: what you ran and the result. No setup or approval narration"),
        "failing_test": {"type": "object", "additionalProperties": False, "required": ["path", "code"],
                         "properties": {"path": _t("Suggested test file path, or empty"),
                                        "code": _t("A minimal test that FAILS on main, max 40 lines; empty string if none")}},
        # 4. Who is affected, how badly, how often?
        "severity": {"enum": ["critical", "major", "minor", "cosmetic", "none"]},
        "impact": _t("Max 2 sentences: which users are hit and what happens to them, naming the realistic caller or input"),
        "frequency": {"enum": ["common", "niche", "rare", "unknown"]},
        "workaround": _t("One sentence, or empty string if there is none"),
        # 5. What is the bug in the code?
        "root_cause": _t("Max 2 short sentences: how it happens in the code, naming the function in backticks. No file paths "
                         "(fix_locations has them) and no guesses"),
        "safeguards": _t("One sentence: an existing check that already prevents or limits it, and where; empty if none"),
        # 6. What is the fix, and how big is it?
        "fix_steps": {"type": "array", "minItems": 1, "maxItems": 4,
                      "items": _t("One step of the fix, max 20 words, an imperative; code names in backticks")},
        "fix_locations": {"type": "array", "maxItems": 4, "items": _t("path:line - what to change there, max 12 words")},
        "fix_size": {"enum": ["small", "medium", "large", "unknown"]},
        "backward_compat": _t("One sentence: does the fix keep existing inputs, data and error behavior working, and for whom not"),
        "risks": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
        # 7. The recommendation. Issues only: whether a PR is good is decided by the PR review, which the maintainer starts.
        "verdict": {"enum": ["needs_human", "needs_info", "close"]},
        "verdict_reason": _t("One sentence"),
        "close_reason": {"enum": ["not_planned", "duplicate", "completed", "none"]},
        "reply_draft": _t("Short friendly comment to the reporter (max 4 sentences). When verdict is close, this is the "
                          "comment posted when closing. Empty only if none is needed"),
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


INLINE_LIMIT = 10
INLINE_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["body", "comments"],
    "properties": {
        "body": _t("The overall review comment, 2 to 5 lines of markdown"),
        "comments": {"type": "array", "maxItems": INLINE_LIMIT, "items": {
            "type": "object", "additionalProperties": False, "required": ["path", "line", "start_line", "code", "body"],
            "properties": {"path": _t("File path exactly as in the diff header"),
                           "line": {"type": "integer", "description": "Line number in the new file"},
                           "start_line": {"type": "integer", "description": "First line of a range in the same hunk, else 0"},
                           "code": _t("The text of that line, exactly as in the diff, without the number or the +"),
                           "body": _t("1 to 3 sentences: what is wrong here and what to do instead")}}},
    },
}

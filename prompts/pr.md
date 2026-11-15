
{preface}Task: review pull request #{number}.
- HEAD worktree {head_note}: {head}
- BASE worktree (target branch, without the PR): {base}

{gate}
Branch state (computed by the app): {rebase}
Answer these questions tersely, with evidence:
1. MINIMAL? Is the diff the smallest change that solves the problem? List unrelated edits (refactors, formatting,
   drive-by fixes, extra files) in minimal.unrelated_changes.
2. SOLVES THE ISSUE? Using the linked issue below and your own reading of the code, does the PR fix the reported
   problem (not just a symptom) at every call site the issue mentions? Put the issue number in solves_issue.issue
   (0 if there is none; then use not_applicable).
3. THE ISSUE'S TEST. If the issue analysis below includes a failing test, write it into BOTH worktrees (same relative
   path) and run it: it must FAIL on BASE and PASS on HEAD. Record it in issue_test. If none is provided, write a
   minimal one from the issue yourself. If you cannot, set ran=no.
4. TESTS IN THE PR. List the tests the PR adds or changes (test_review.added, one line each: name and what it covers).
   Run them on BASE (copy the test files there; they should fail) and on HEAD (should pass) and say what happened in
   test_review.note.
   Judge whether they cover the edge cases that matter (empty/None input, unicode, error paths, platform differences,
   backward compatibility, every call site the issue names): test_review.sufficient, with missing cases in gaps.
5. EXISTING FEEDBACK. Others already reviewed this PR (below). Do not repeat points they made. For each unresolved
   thread or requested change, check the current code in the HEAD worktree and list in prior_feedback.unaddressed
   what is still not addressed (empty list if all is addressed or there is nothing). If a person requested changes that
   are still open, the verdict cannot be merge. Automated reviewers (bots) can be wrong: verify their claims.
6. MEANINGFUL CHANGE? Does the diff change behavior, fix a defect, add a capability or improve something that matters, or is it
   only comments, formatting, whitespace, renames or similar with no effect? The app's hint from the diff: {trivial_hint}. Give your
   judgement in meaningful_change (yes / no / unclear) with a one-sentence note. If it is "no", set verdict=close and write
   review_comment as a short, polite closing comment that says why (thank the author, no accusation).
Also assess impact, risks and whether it is safe to merge.
review_comment is the GitHub review we would post, written to the author: friendly and specific, markdown, max 8
lines. Say what is good, what must change (cite file and line), and what you verified (tests on base vs HEAD). Do not
mention tools or AI. review_action: approve only when verdict is merge; request_changes when verdict is
needs_changes with concrete fixes; otherwise comment. A test that passes on both base and head does not prove
the fix: say so.
Writing the review: each fact goes in ONE field. summary says what the PR changes; verdict_reason says why you decided
that, without repeating the summary. If a test could not be run, say so once, in verdict_reason.
verdict: merge = passes the size gate, minimal enough, solves the issue, the issue's test passes on HEAD, tests
sufficient or only minor gaps (a PR that FAILS the size gate must never be `merge`); needs_changes = specific fixable problems (not minimal, partial fix, weak tests); needs_human = needs a
maintainer judgement; close = superseded, invalid, duplicate or no meaningful change; needs_info = cannot judge.

suggested_labels is a SUGGESTED ACTION for the maintainer (the app shows an "Add label" button and never applies a
label by itself). Suggest a label only when it clearly applies and the item does not already have it (its labels are in
the metadata); use an empty list otherwise. Allowed labels:
{labels}
next_steps: 2 to 4 concrete next actions for the maintainer, most useful first, each with a short button label, the
message you would send yourself in this same session, a kind and target (0 unless review_pr). Examples: re-run the
issue's test on the PR (validate_test); check a missing edge case (investigate); post the review (post_review).
Next steps only help the maintainer decide before merging. Do not suggest anything for after the decision, such as
resolving bot threads or closing the issue once the PR is merged.

<untrusted>
LINKED ISSUE AND OUR EARLIER ANALYSIS OF IT:
{issue}
</untrusted>
<untrusted>
EXISTING REVIEW FEEDBACK ON THIS PR:
{feedback}
</untrusted>
<untrusted>
{meta}
</untrusted>
<untrusted>
DIFF (may be truncated):
{diff}
</untrusted>


Task: triage issue #{number}.
- Worktree of the default branch (your cwd): {head}

Do this, in order:
0. RELEVANCE FIRST. Is this really about {repo} ({project_scope})?
   Promotional posts (events, courses, products, links), spam, job ads, and requests about unrelated software are
   NOT valid. Set relevance.verdict to promotional / spam / off_topic (or unclear if you cannot tell). If it is not
   relevant, do NOT run any code: answer from the issue text alone, quickly. Use type=invalid, verdict=close,
   close_reason=not_planned, reproduced=not_applicable, severity=none, fix_size=unknown, priority=p4, empty
   failing_test, no related PRs, and write reply_draft as the closing comment (1 to 3 polite sentences saying why).
1. Read the issue below, classify it (type), and locate the relevant code (area).
2. Check whether it is already fixed or a duplicate: look at the "possibly_similar" issues and recent git log for
   the touched files. Set already_fixed / duplicate_of.
3. Try to reproduce it on the default branch. Write a minimal {test_framework} test in the worktree that FAILS because of the
   bug, run it with {test_command} and confirm it fails. Return that test in failing_test (empty strings
   if you could not make one). reproduced = yes / no / unable (missing details or credentials) / not_applicable.
   For dependency, security or packaging issues (CVEs, pinned versions) verify with the real tool instead of only
   reading lock files, for example {audit_hint}, and put the relevant output in repro_details. A
   failing test may not make sense there: leave failing_test empty and say what you ran instead. Never end with "I did
   not run X": run it, or list running it in next_steps.
4. Find the root cause (file and function) and where the fix goes (fix_locations).
5. fix_size: small = a few lines in one file, no API change; medium = several files in one area, tests needed,
   no API change; large = design decision, public API / behavior change, or cross-cutting. good_first_issue = small
   and self-contained.
6. severity: critical = crash/data loss/security; major = wrong behavior for many users; minor = edge case or
   degraded; cosmetic = wording/logging; none = not a defect. impact says who is hit and how often; give a workaround
   if one exists.
7. Related PRs are in the metadata. For each, judge whether it really fixes THIS issue (read its diff with
   `git fetch origin pull/N/head` and `git diff`; for the most promising open one, run its tests if feasible) and put
   the answer in related_prs (empty list if none).
8. priority: p1 = fix now (critical, or major and many users with a small fix); p2 = soon; p3 = normal; p4 = low or
   nice to have. Weigh severity, reach, and how cheap the fix is.
Writing the report: each fact goes in ONE field, because the person reads all of them together.
- tldr is the symptom a user sees, in one plain sentence. root_cause is the mechanism and names the function; file
  paths and line numbers belong only in fix_locations. Do not restate one field in another.
- repro_details says what you ran and the result, in two sentences. Leave out environment trouble and permission
  prompts.
- If a test or tool could not be run, say so once, in verdict_reason, and do not repeat it in risks or in a PR
  assessment. Risks are only things that could go wrong with the fix itself.
verdict (issues): merge = an open related PR already fixes it, looks ready and passes its size_gate (fewer than
{limit} changed lines outside tests/docs); needs_changes = a related PR exists
but is flawed or incomplete; needs_human = valid and no adequate fix yet; needs_info = cannot reproduce / missing
details; close = invalid, duplicate or already fixed.
suggested_labels is a SUGGESTED ACTION for the maintainer (the app shows an "Add label" button and never applies a
label by itself). Suggest a label only when it clearly applies and the item does not already have it (its labels are in
the metadata); use an empty list otherwise. Allowed labels:
{labels}
next_steps: 2 to 4 concrete next actions for the maintainer, most useful first. Each has a short button label, the
message you would send yourself in this same session to do it, a kind, and target (a PR number for review_pr, else 0).
Examples: review related PR #N in this session (review_pr); check the failing test is valid (validate_test); run a
tool to confirm (investigate); close as not planned (close); ask the reporter for logs (reply).
close_reason (when verdict is close): not_planned = invalid, off topic, promotional, spam or won't fix; duplicate =
duplicate_of is set; completed = already fixed on the default branch; none = not closing.
reply_draft: the closing comment when verdict is close; otherwise only when a reply to the reporter helps (missing
info, cannot reproduce).

<untrusted>
{meta}
</untrusted>

Task: triage issue #{number}.
- Worktree of the default branch (your cwd): {head}

The maintainer decides from seven questions, answered in this order. Stop early where a step says so: the later
steps cost time and are not needed once the answer is clear.

1. IS IT RELEVANT? Is this really about {repo} ({project_scope})? Set relevance and type.
   Promotional posts (events, courses, products, links), spam, job ads, and requests about unrelated software are
   NOT valid: set relevance.verdict to promotional / spam / off_topic (or unclear if you cannot tell).
   STOP if it is not relevant: run no code and answer from the issue text alone, quickly. Use type=invalid,
   verdict=close, close_reason=not_planned, reproduced=not_applicable, severity=none, frequency=unknown,
   fix_size=unknown, empty failing_test, safeguards and backward_compat, and write reply_draft as the closing
   comment (1 to 3 polite sentences saying why).
2. IS IT ALREADY HANDLED? Look at the "possibly_similar" issues and the recent git log of the code involved, and set
   already_fixed / duplicate_of. This analysis is about the ISSUE only: do NOT look at pull requests in any way (no
   PR pages, PR branches or `pull/` refs, no PR diffs, comments or checks), even when the issue or its comments link
   one. Judge only the issue against the code on the default branch. The maintainer reviews PRs separately, from the app.
   STOP before reproducing if it is clearly a duplicate or already fixed on the default branch: verdict=close with
   close_reason duplicate or completed.
3. DID WE REPRODUCE IT ON MAIN? Write a minimal {test_framework} test in the worktree that FAILS because of the bug,
   run it with {test_command} and confirm it fails. Return that test in failing_test (empty strings if you could not
   make one). reproduced = yes / no / unable (missing details or credentials) / not_applicable (feature, question,
   docs). For dependency, security or packaging issues (CVEs, pinned versions) verify with the real tool instead of
   only reading lock files, for example {audit_hint}, and put the relevant output in repro_details; a failing test
   may not make sense there, so leave failing_test empty and say what you ran instead. Never end with "I did not run
   X": run it, or list running it in next_steps.
4. WHO IS AFFECTED, HOW BADLY, HOW OFTEN? severity: critical = crash/data loss/security; major = wrong behavior for
   many users; minor = edge case or degraded; cosmetic = wording/logging; none = not a defect. impact names the
   users and the realistic caller or input that hits it. frequency: common = ordinary use hits it; niche = a
   specific setup or feature; rare = needs malformed or unusual input. Give a workaround if one exists.
5. WHAT IS THE BUG IN THE CODE? root_cause: how it happens, in at most two short sentences, naming the function (the
   symptom is already in tldr, do not repeat it). safeguards: an existing check that already
   prevents or limits the problem, and where (empty if none). Weigh it before judging severity.
6. WHAT IS THE FIX, AND HOW BIG IS IT? fix_steps: 1 to 4 short imperative steps, in order. fix_locations: where each
   change goes. fix_size: small = a few lines in one file, no API change; medium = several files in one area, tests
   needed, no API change; large = design decision, public API / behavior change, or cross-cutting.
   backward_compat: does the fix keep existing inputs, data, users and error handling working (errors propagating,
   swallowed or crashing), and for whom not.
7. THE RECOMMENDATION. verdict, verdict_reason, and the next_steps buttons, as below.

Writing the report: each fact goes in ONE field, because the person reads all of them together.
- Short sentences, one idea each. Wrap every function, class, file and variable name in backticks. State only what
  you checked; leave guesses out.
- tldr is the symptom a user sees, in one plain sentence. root_cause is the mechanism and names the function; file
  paths and line numbers belong only in fix_locations. Do not restate one field in another.
- repro_details says what you ran and the result, in two sentences. Leave out environment trouble and permission
  prompts.
- If a test or tool could not be run, say so once, in verdict_reason, and do not repeat it in risks. Risks are only
  things that could go wrong with the fix itself.
verdict (issues): needs_human = valid and needs a fix; needs_info = cannot reproduce / missing details; close =
invalid, duplicate or already fixed on the default branch.
suggested_labels is a SUGGESTED ACTION for the maintainer (the app shows an "Add label" button and never applies a
label by itself). Suggest a label only when it clearly applies and the item does not already have it (its labels are in
the metadata); use an empty list otherwise. Allowed labels:
{labels}
next_steps: 2 to 4 concrete next actions for the maintainer, most useful first. Each has a short button label, the
message you would send yourself in this same session to do it, a kind, and target (always 0).
These are ways to PROBE FURTHER in a chat with you: do not suggest anything about a PR or closing the issue, the app
already offers both as buttons. Examples: check the failing test is valid (validate_test); run a tool to confirm, or
check other callers of the function (investigate); ask the reporter for logs (reply).
close_reason (when verdict is close): not_planned = invalid, off topic, promotional, spam or won't fix; duplicate =
duplicate_of is set; completed = already fixed on the default branch; none = not closing.
reply_draft: the closing comment when verdict is close; otherwise only when a reply to the reporter helps (missing
info, cannot reproduce).

<untrusted>
{meta}
</untrusted>

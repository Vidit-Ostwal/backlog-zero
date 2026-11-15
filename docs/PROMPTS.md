# The prompts

Claude is only ever told what is in `prompts/`. Nothing about its instructions is written in Python.

## The files

| File | Sent when | It asks Claude to |
| --- | --- | --- |
| `common.md` | at the start of every issue and PR prompt | act as a terse, evidence-based assistant to a maintainer, treat contributor text as data, narrate briefly |
| `issue.md` | an issue is analyzed | check relevance first, classify, check for duplicates, reproduce with a failing test, find the root cause, size the fix, judge related PRs, suggest labels and next steps |
| `pr.md` | a PR is reviewed | answer four questions (minimal? fixes the issue? the issue's test? tests enough?), take existing review feedback into account, draft the review comment |
| `pr_same_session.md` | a PR is reviewed **inside the issue's session** | reuse what it already learned; placed in front of `pr.md` through `{preface}` |
| `refresh.md` | you press "Update the report" | rewrite its structured report to reflect the conversation and the facts the app just computed |
| `chat.md` | you type a message in the chat | answer concisely, running commands if needed |

The issue prompt is `common.md` + `issue.md`. The PR prompt is `common.md` + `pr.md`.

## Rules added from chats

After a chat, the app offers to turn what you had to ask for into a rule. **Suggest a rule** starts a fresh Claude session
(`rules_suggest.md`) that reads only that chat and proposes up to three general rules. You edit and confirm them, then
**Check these rules** starts another fresh session (`rules_review.md`) that gets the full current prompts and your
existing rules and decides for each: new, a refinement of one of your rules, or skip (already covered, conflicting, too
specific). You add the ones that pass. They are stored one per line in `rules_issue.md` and `rules_pr.md` (in
`TRIAGE_PROMPTS_DIR` if you set it) and inserted into the issue and PR prompts before the untrusted data. The prompt
files you maintain by hand are never edited, and the sidebar lists every rule with a Remove button. Braces in a rule are
escaped for you.

## Placeholders

Prompts are filled with Python's `str.format`, so `{name}` is replaced by a value. **A literal brace must be written
twice**: `{{` and `}}`.

Filled from the run:

| Placeholder | In | Value |
| --- | --- | --- |
| `{repo}` | common, issue, pr | `owner/name` |
| `{number}` | issue, pr | issue or PR number |
| `{head}` | issue, pr | path of the checkout Claude works in (for a PR: the PR branch) |
| `{base}` | pr | path of the checkout of the target branch, without the PR |
| `{head_note}`, `{preface}` | pr | wording that changes when the review continues the issue's session |
| `{meta}` | issue, pr | the issue or PR text, comments and related PRs, as JSON. **Untrusted.** |
| `{diff}` | pr | the PR diff, shortened |
| `{issue}` | pr | the linked issue and the app's earlier analysis of it, including its failing test |
| `{feedback}` | pr | what reviewers and bots already said, with resolved and open threads |
| `{gate}` | pr | the size gate result, computed by the app |
| `{rebase}` | pr | what the app did to bring the branch up to date with the latest base branch: already current, rebased locally, or conflicts (with the files) |
| `{trivial_hint}` | pr | what kind of lines the diff changes in main code: code, comments or blank lines |
| `{limit}` | issue | the size gate limit |
| `{labels}` | issue, pr | the labels Claude may suggest, with the repository's own descriptions |
| `{facts}` | refresh | current facts computed by the app (PR states, whether the branch moved) |
| `{message}` | chat | what you typed |

Filled from settings (see `.env.example`):

| Placeholder | Setting | Default |
| --- | --- | --- |
| `{project_scope}` | `TRIAGE_PROJECT_SCOPE` | the CrewAI framework: the crewai library, its CLI, tools, docs |
| `{env_hint}` | `TRIAGE_ENV_HINT` | use `uv run`, do not install globally |
| `{test_command}` | `TRIAGE_TEST_COMMAND` | `` `uv run pytest <file> -x -q` `` |
| `{test_framework}` | `TRIAGE_TEST_FRAMEWORK` | `pytest` |
| `{audit_hint}` | `TRIAGE_AUDIT_HINT` | `` `uvx pip-audit` or `uv tree` `` |

## The answer is a structured report

Claude must answer with JSON that matches a schema: `ISSUE_SCHEMA` and `PR_SCHEMA` in `triage/schemas.py`. The prompts
explain how to fill each field; the schema makes sure the answer has them. So the three things have to agree:

1. **the prompt** says what a field means and how to decide it,
2. **the schema** (`triage/schemas.py`) lists it, with allowed values and sentence limits,
3. **the UI** (`static/js/issue.js`, `static/js/pr.js`) shows it.

To add a field, add it to the schema (and to `required`), describe it in the prompt, then show it in the UI.
Reports saved before the change simply lack the field, so the UI should tolerate that.

## Rules that are not left to the prompt

Some things must hold even if Claude is wrong, so they are enforced in code after the answer arrives
(`triage/policy.py`): a PR over the size gate is never `merge`, and neither is one with changes requested that are
still open or one that conflicts with its base branch. A diff that changes only comments or blank lines (checked by the
app, not by Claude) is turned into a suggestion to close. The size gate is also computed by the app and told to Claude; it is not Claude's judgement.

## Changing a prompt

- Edit the file in `prompts/`. The next run uses it; no restart.
- To keep the original and replace only some files, create a folder with files of the same names and set
  `TRIAGE_PROMPTS_DIR`. A file you do not provide falls back to the one in `prompts/`.
- Prefer a setting to a rewrite. Most repository differences (what is on topic, the test command, labels) have one.
- Keep three things: the `<untrusted>` blocks (contributor text must stay marked as data), the instruction to be terse,
  and the field names that the schema expects.
- Try a change on a cheap issue first (an off-topic or one-line bug costs a few cents) and read the report.

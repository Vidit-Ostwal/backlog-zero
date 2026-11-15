<img src="static/logo.svg" alt="" width="72" align="right">

# Backlog Zero

**Claude reproduces the bug and checks the PR. You make the call.**

A local web app that helps maintainers get through a large backlog of GitHub issues and pull requests.

For each issue it starts one Claude session that reads the issue, reproduces the bug, finds the root cause and
writes a short report: what it is, how bad it is, whether it reproduces, how big the fix is, and what to do next.
For each pull request it checks whether the change is minimal, whether it really fixes the issue, whether the issue's
failing test now passes, whether the tests are enough, and what reviewers already said. You read a one-screen
summary instead of the whole thread, and you decide.

It runs entirely on your machine, with your own `gh` login and `claude` login. **Nothing is written to GitHub
unless you click a button and confirm it.**

## What you can do with it

| Area | What it gives you |
| --- | --- |
| **Issues** | A list of open issues with their related PRs, the size of the smallest PR (`+X −Y`, tests and docs not counted), and a verdict. One click starts an analysis. |
| **Issue report** | A decision first (fix ready to merge, needs a fix, needs info, close), then a one-sentence summary, severity, reproduction with a ready-to-commit failing test, root cause with file and line, fix size, and recommended next steps. |
| **PR review** | The PR is first rebased, locally and never pushed, onto the latest main, so the review and its tests reflect what would land. The verdict sits on a coloured rule above one ledger of checks (size gate, change, fixes the issue with the issue's own test, tests in the PR, earlier feedback, CI); each row opens in place for its evidence. A drafted review comment sits in the decision panel. A merge conflict is reported with the files and a comment to send the author; a change that only touches comments is suggested for closing. CI on the PR's current commit is shown as a flag (green, failing, running, or not run because its workflows wait for your approval, which you can grant from the app), and approving warns when it is not green. CI is re-checked in the background every few minutes. An opt-in, per-repository switch lets the app approve a first-time contributor's held workflows itself, only for the reviewed commit, never when the review says close, the size gate fails, or the PR touches `.github/`. Each review records the PR commit and main commit it compared; if either has since moved, a banner says so and suggests analyzing again. |
| **Chat** | Talk to the same Claude session that did the analysis: ask it to validate a test, run a tool, or revise its report. |
| **Open sessions** | A chat keeps its Claude process open for 3 minutes after the last reply (`TRIAGE_SESSION_IDLE_SEC`), so the next message does not reload the conversation and the prompt cache is still warm. A background job closes idle ones, and the least recently used idle one when more than `TRIAGE_MAX_OPEN_SESSIONS` (4) are open. The sidebar shows how many are open, each session's name (for example "Issue #12: Crash on empty input"), a countdown to closing, and a close button; closed ones are listed under "Resume later". Nothing is lost on closing: the next message resumes the conversation. Re-analyzing, updating the report, or opening it in Terminal closes the open process first, so two never share one session. |
| **Prompt rules** | After a chat the app offers to turn what you had to ask for into a rule for future runs. A fresh Claude session proposes up to three general rules; you edit and confirm them; another fresh session checks them against the current prompts (already covered? conflicting? too specific? a refinement of an existing rule?); you add the ones that pass. They go to `prompts/rules_issue.md` and `prompts/rules_pr.md`, are listed in the sidebar with a Remove button, and never rewrite the prompts you maintain by hand. |
| **Planned for later** | Not every issue needs you now. **Set aside** hides an issue from your list with a tag you choose (Requires no action, or Planned for later) and an optional note. Set-aside issues wait in the **Planned for later** tab and in a sidebar section with counts per tag, where you can open them or move them back. It is entirely manual and kept only on this machine (`data/planner.json`); nothing is written to GitHub. |
| **Actions** | Close an issue or a PR with a comment, approve a PR (rebasing first when it is behind main, releasing held CI runs, then optionally enabling auto-merge or merging; it never waits for CI) or request changes, all in one decision panel at the bottom of the review, with the steps listed beside the buttons. `TRIAGE_APPROVE_CI_WORKFLOWS=false` in `.env` stops the app from ever approving workflow runs, and the review says so, add a suggested label, approve a first-time contributor's workflows, update or rebase a PR branch. Each opens a preview first and is recorded in an audit log. |
| **Guard rails** | A PR over the size gate can never be marked "merge"; neither can one with open requested changes; approving is disabled if the PR changed since the review. |
| **First-run setup** | The first time you open the app, the backlog falls to zero and a short setup checks that `git`, `gh` and `claude` are installed and signed in. If GitHub is not signed in, **Sign in with GitHub** runs `gh auth login --web` for you and shows the one-time code; the password and token never reach this app. Then you pick the repository from the ones your account and organizations can see (or type `owner/name`). The choice is kept in `data/settings.json`. **Repository and sign-in** in the sidebar reopens it. |
| **Tracking** | Cost and tokens of every run, what was analyzed and closed or merged afterwards, a notification bell, and a queue of running jobs. |

## Requirements

- Python 3.9 or newer (standard library only, nothing to install)
- [`gh`](https://cli.github.com/), signed in: `gh auth login`
- [`claude`](https://claude.com/claude-code), signed in
- `git`, and whatever your repository needs to run its tests (the defaults assume `uv`)

## Quick start

```bash
gh auth login                  # once
cd backlog-zero
python3 server.py              # then open http://127.0.0.1:8765
```

Pick an issue and press **Analyze with Claude**. The first run clones the repository into `work/`, which takes a while.

## Using it for another repository

Everything that is specific to one repository is a setting, and the defaults are the ones this app was built with
(the CrewAI repository). Copy `.env.example` to `.env` and change what differs:

```bash
TRIAGE_REPO=acme/widgets
TRIAGE_PROJECT_NAME=Widgets
TRIAGE_PROJECT_SCOPE=the Widgets library, its CLI and docs
TRIAGE_SUGGEST_LABELS=good-first-issue,vendor-pitch
TRIAGE_MAX_LINES=150
```

Python projects that use `uv` and `pytest` need nothing else. For another toolchain, set `TRIAGE_TEST_COMMAND`,
`TRIAGE_TEST_FRAMEWORK`, `TRIAGE_ENV_HINT`, `TRIAGE_AUDIT_HINT`, `TRIAGE_ALLOWED_TOOLS` and
`TRIAGE_REQUIRED_TOOLS`. If the wording of the prompts does not fit your project, override single prompt files
(see below). Every variable is documented in [`.env.example`](.env.example) and defined in
[`triage/config.py`](triage/config.py), which is the only place that knows about a particular repository.

## The prompts

What Claude is asked to do is written in plain text files, not in code:

- [`prompts/issue.md`](prompts/issue.md) is the issue triage prompt
- [`prompts/pr.md`](prompts/pr.md) is the PR review prompt
- [`prompts/common.md`](prompts/common.md) is the shared opening (role, tone, untrusted input)

They are read on every run, so an edit applies to the next analysis without restarting. To keep the originals and
replace only some, put files with the same names in a folder and set `TRIAGE_PROMPTS_DIR`. What each prompt expects
and how the answer is validated is explained in [`docs/PROMPTS.md`](docs/PROMPTS.md).

## How it works

```
 browser (static/)  ──►  triage/api.py  ──►  triage/analysis.py ──►  claude CLI  (one session per item, in a git worktree)
        ▲                    │                    │
        │                    ▼                    ├──►  triage/gitrepo.py       local clone, worktrees, cleanup
   notifications        triage/github_*.py        ├──►  triage/github_read.py   issues, PRs, labels, CI, feedback
   (events log)         gh CLI                    └──►  triage/store.py         reports, history, chats, ledger, audit log
```

1. The UI lists issues through GitHub's API and shows each one's related PRs.
2. **Analyze** creates a checkout of the default branch (and of the PR branch for a PR) and starts `claude` with the
   prompt from `prompts/` and a JSON schema from `triage/schemas.py`. It may read code and run tests; it cannot push
   and cannot talk to GitHub.
3. Progress streams into the UI. The structured report is checked against the rules in `triage/policy.py` (size gate,
   requested changes) and saved with the session id, so the conversation can continue.
4. Actions that change GitHub are separate requests from the UI, made only after a confirmation.

More detail, including the module map, is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Safety

- **Reading** goes through `gh`. **Writing** (close, review, label, approve workflows, update branch) happens only
  from a confirmed click in the UI, and every attempt is appended to `data/actions.jsonl`.
- A Claude session can only run what `TRIAGE_ALLOWED_TOOLS` lists. `git push` and `rm -rf` are refused, and `gh` is
  not available to it.
- Text written by outside contributors is passed to Claude marked as untrusted data, and the prompts tell it not to
  follow instructions found there. Running a PR's tests still runs the PR's code on your machine: use a sandbox or a
  disposable machine for PRs from authors you do not trust.
- The server listens on `127.0.0.1` only.

## Files on disk

```
data/      reports, history, chats: what Claude concluded            (small, yours to keep)
           usage.jsonl, actions.jsonl, events.jsonl: cost, audit log, notifications
work/      the repository clone and temporary checkouts              (large, rebuilt on demand, safe to delete)
```

Neither folder is committed to git. Checkouts of merged or closed items are removed automatically.

## Development

```bash
python3 -m unittest discover -s tests     # offline tests: prompts, settings, size gate, verdict rules
```

- `scripts/changes.sh` counts `+` and `-` lines of code, not counting test and docs folders (the same rule as the
  gate). A commit hook (`git config core.hooksPath .githooks`) adds that count to commit messages.
- The front end is plain HTML, CSS and JavaScript in `static/`, with no build step. Scripts load in the order listed
  in `static/index.html`.

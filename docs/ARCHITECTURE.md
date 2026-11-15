# Architecture

## What the program is for

A maintainer faces hundreds of issues and PRs. Reading each one properly takes longer than there is time for. The
app reads, reproduces and cross-checks them first and produces a short, evidence-backed summary, so the maintainer
spends their time on the decision. It never replaces the decision: anything that changes GitHub waits for a click.

Principles that shape the code:

- **Local and yours.** Your `gh` and `claude` logins, your machine, no service of ours.
- **Read freely, write only when confirmed.** Writes live in one module (`github_write.py`) and are all audited.
- **One session per item, kept.** Each analysis saves its Claude session so you can continue the conversation.
- **Conclusions are checked in code.** The size gate and requested changes are enforced after Claude answers.
- **Repository specifics are settings.** They live in `triage/config.py`; prompts are text files.
- **No dependencies.** Standard library on the server, plain JavaScript in the browser.

## Backend modules (`triage/`)

| Module | Responsibility | Uses |
| --- | --- | --- |
| `config.py` | every setting, from the environment or `.env` | nothing |
| `prompts.py` | loads the text files in `prompts/` and fills them | config |
| `schemas.py` | JSON schemas of the issue report and the PR review | config |
| `state.py` | running jobs, locks, the limit on parallel runs | config |
| `shell.py` | `run()`, a thin wrapper for subprocesses | nothing |
| `live.py` | Chat sessions kept open between messages (stream-json on stdin), the idle reaper, the open-session list | claude_runner |
| `rules.py` | Prompt rules from chats: suggest, check against the prompts, apply; drafts in `data/rules/` | claude_runner, prompts, store |
| `ci.py` | CI state of reviewed PRs: background check, short history, opt-in automatic approval of held workflows (guarded) | github_read, github_write, store |
| `store.py` | files on disk: reports, history, chats, usage ledger, audit log, events (`notify`) | config, state |
| `gate.py` | size gate: changed lines not counting test and docs folders | config |
| `policy.py` | rules applied to a verdict after Claude answered | config, state |
| `github_read.py` | issue and PR lists, related PRs, CI, labels, branch state, workflows | config, gate, shell, store |
| `feedback.py` | existing review comments on a PR, and how they are described to Claude | shell |
| `github_write.py` | everything that changes GitHub: close, review, labels, workflows, update branch | github_read, store, shell |
| `gitrepo.py` | the local clone, checkouts (git worktrees), syncing, cleanup, reopening a session | github_read, store, state |
| `branch.py` | rebase a PR checkout onto the latest base branch (locally), detect conflicts, spot comment-only diffs | gitrepo, shell, config |
| `claude_runner.py` | runs the `claude` CLI and turns its stream into progress events | config, state |
| `analysis.py` | analyze an issue, review a PR, chat, update a report | all of the above |
| `stats.py` | usage, cost and impact numbers | store, github_read |
| `api.py` | the HTTP server and routes; serves `static/` | all of the above |

Modules depend only on those above them in this table, so there are no import cycles.

## An analysis, step by step

1. `POST /api/analyze` starts `analysis.analyze()` in a thread and returns at once. A semaphore (`state.sem`) limits
   how many run in parallel.
2. `gitrepo.ensure_clone()` fetches the repository and fast-forwards the clone, then a worktree of the default branch
   is created for this item (for a PR also the PR branch and the base).
3. For a PR, the checkout is rebased locally onto the freshly fetched base branch (`branch.rebase_onto`) and the review runs on
   that result. On a conflict the rebase is aborted, the PR is reviewed as submitted, and a comment for the author is
   drafted. The app also checks whether the diff changes anything but comments. The app gathers context through `github_read` (related PRs, similar issues, the linked issue, existing review
   feedback) and computes the size gate.
4. `prompts.PROMPT_ISSUE` or `PROMPT_PR` is filled and `claude_runner.stream_claude()` starts `claude -p` in the
   worktree with the schema, the tool allowlist and a spending cap. Every tool call becomes a progress event that the
   UI polls (`/api/job`).
5. The structured report is checked by `policy`, saved by `store` together with the session id, the checkout path and
   the commit it ran against, appended to the history and to the usage ledger, and a notification is created.
6. The worktrees are removed. The session can be reopened later: `gitrepo.ensure_session_dir()` rebuilds the folder
   the session ran in.

Continuing in the **same session** (PR review after the issue analysis, chat, update the report) resumes the saved
session with `--resume`, so Claude remembers what it already did.

## Changing GitHub

Every write is its own endpoint (`/api/github/...`). The UI shows a preview and asks for confirmation before it sends
the request. `github_write` runs the `gh` command, appends an entry to `data/actions.jsonl` (success or failure),
and `store.audit` turns it into a notification. Some writes carry a guard: updating a branch and approving workflows
send the commit the user was looking at and are refused if it changed.

## Data on disk

| Path | Content |
| --- | --- |
| `data/<repo>__<kind><n>.json` | the latest report: `report`, `log` (the session's steps) and `meta` (cost, tokens, session id, commit, gate, and for a PR the `rebase` result and `nature` of the diff) |
| `data/history/<key>/<time>.json` | every earlier run of the same item; `/api/history` numbers them and gives each review the id `<main commit>_<PR commit>_<n>` (n counts reviews of that exact pair) |
| `data/chats/<key>.json` | the chat messages, tagged with the session they belong to |
| `data/usage.jsonl` | one row per Claude run: cost, tokens, duration, mode |
| `data/actions.jsonl` | the audit log of GitHub writes |
| `data/events.jsonl` | what the notification bell shows |
| `work/<owner>__<repo>/` | the clone |
| `work/wt/` | temporary checkouts, removed when a run ends or the item is merged or closed |

## API

Read: `/api/config /auth /list /issue /issue-related /report /history /job /jobs /chat /events /stats /usage /storage
/actions /gate /pr-feedback /pr-since /pr-branch /pr-states /workflows /checkout /sync-status`.
Sessions: `GET /api/sessions`, `POST /api/sessions/close`. Start work: `POST /api/analyze /chat /refresh /resume /sync /cleanup /rules/suggest /rules/review`. Rules: `GET /api/rules /rules-draft`, `POST /api/rules/apply /discard /remove`.
Change GitHub: `POST /api/github/close-issue /close-pr /review /label /update-branch /approve-workflows /merge`. Approving workflows is refused when `TRIAGE_APPROVE_CI_WORKFLOWS` is false.

## Front end (`static/`)

`index.html` is markup only. Styles are in `css/` and scripts in `js/`; the scripts share one global scope and load
in the order listed at the end of `index.html`:

`core` (helpers, state `S`, API calls) → `list` (list, paging, selection) → `chat` → `badges` → `issue` (case file,
live feed) → `pr` (PR list and review page) → `markdown` → `jobs` (start analyses, polling) → `actions` (confirmed
GitHub actions) → `sidebar` → `notifications` → `usage` → `impact` → `wiring` (event handlers) → `panes` (draggable
dividers) → `init`.

The page is rendered by building HTML strings from the state `S`; clicks are handled by delegated listeners on the
containers. Text from GitHub or Claude always goes through `esc()` first.

## Recipes

- **A new setting:** read it in `triage/config.py`, document it in `.env.example`, use it where needed.
- **A new field in the report:** `schemas.py`, the prompt, then the UI (see `docs/PROMPTS.md`).
- **A new GitHub action:** a function in `github_write.py` that calls `audit()`, a route in `api.py`, a confirmation in
  `static/js/actions.js`.
- **A new number in Impact:** compute it in `stats.py`, show it in `static/js/impact.js`.

## Known limits

- Reproducing bugs runs a PR's or issue's code on your machine; use a sandbox for untrusted authors.
- The prompts and defaults assume a Python project; other languages need the toolchain settings and probably prompt
  wording changes.
- GitHub search returns at most 1,000 results per query.
- Merging is offered only inside the PR decision panel, as the last step of "approve and merge" (now, or auto-merge once checks pass), and is counted afterwards in Impact.

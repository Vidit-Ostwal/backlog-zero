# PR Triage (local)

Local UI that lists open PRs / issues of a GitHub repo and runs one headless Claude session per item,
returning: summary, root cause, reproduction, fail-on-base / pass-on-branch test evidence, changes, impact,
risks, and a merge verdict.

## Prerequisites
- `gh auth login` (the app uses your gh login)
- `claude` CLI, logged in
- `git`, `uv`, Python 3.9+

## Run
    cd ~/Desktop/pr-triage && python3 server.py      # then open http://127.0.0.1:8765

Env vars: `TRIAGE_REPO` (default crewAIInc/crewAI), `TRIAGE_MODEL`, `TRIAGE_BUDGET_USD` (per item, default 3),
`TRIAGE_PARALLEL` (default 2), `PORT`.

## Notes
- Reports are saved in `data/`; clones and temporary worktrees live in `work/` (safe to delete).
- WARNING: the session runs the PR's code and tests (`uv run`, `pytest`) on your machine. Do not point it at
  PRs from authors you don't trust without a sandbox/container.
- Claude cannot comment, push, or merge; `gh` is only used by the server for read-only data.

## Development
This folder is a local git repository. `work/` (clones and checkouts) and `data/` (reports, chats, usage) are ignored.
- `scripts/changes.sh [--cached | range]` shows `+` and `-` line counts for code, not counting test and docs folders.
- A commit hook (`.githooks`, enabled with `git config core.hooksPath .githooks`) adds that count to every commit message.

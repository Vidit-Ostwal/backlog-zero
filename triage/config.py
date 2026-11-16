"""Every setting of the app, in one place.

Each value can be changed with an environment variable, or with a `.env` file next to `server.py` (see `.env.example`).
The defaults are the ones this app was built with, for the CrewAI repository. Everything that is specific to one
repository (its name, what counts as "on topic", its labels, its toolchain) lives in this file and nowhere else, so
pointing the app at another project is a configuration change, not a code change.
"""
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(path):
    """Read KEY=VALUE lines from a .env file without overriding variables that are already set."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(ROOT / ".env")


def env(name, default=""):
    return os.environ.get(name, default)


def env_int(name, default):
    try:
        return int(env(name, str(default)))
    except ValueError:
        return default


def env_list(name, default):
    """A comma separated list; an unset or empty variable gives the default."""
    raw = env(name, "")
    items = [x.strip() for x in raw.split(",") if x.strip()]
    return items or list(default)


# ---------- the name shown in the UI ----------
APP_NAME = env("TRIAGE_APP_NAME", "Backlog Zero")
APP_TAGLINE = env("TRIAGE_APP_TAGLINE", "Claude reproduces the bug and checks the PR. You make the call.")

# ---------- the repository this app works on ----------
DEFAULT_REPO = env("TRIAGE_REPO", "crewAIInc/crewAI")            # owner/name, shown first; editable in the UI
PROJECT_NAME = env("TRIAGE_PROJECT_NAME", "CrewAI")              # used in the UI ("Not about CrewAI")
PROJECT_SCOPE = env("TRIAGE_PROJECT_SCOPE",                      # what "on topic" means: used by the relevance check
                    "the CrewAI framework: the crewai library, its CLI, tools, docs")
# Labels Claude may suggest. The UI shows an "Add label" button; a label is never applied without a click.
# Descriptions are read from the repository's own labels, so they must exist there.
SUGGEST_LABELS = env_list("TRIAGE_SUGGEST_LABELS", ["crewai-community", "vendor-pitch"])

# ---------- the size gate: a fix must change fewer lines than this, not counting tests and docs ----------
GATE_LIMIT = env_int("TRIAGE_MAX_LINES", 100)
TEST_DIRS = env_list("TRIAGE_TEST_DIRS", ["test", "tests"])      # a file inside a folder with one of these names is a test
DOC_DIRS = env_list("TRIAGE_DOC_DIRS", ["docs", "doc"])

# ---------- Claude runs ----------
MODEL = env("TRIAGE_MODEL", "")                                  # empty = the model the claude CLI uses by default
BUDGET = env("TRIAGE_BUDGET_USD", "3")                           # spending cap per Claude run, in dollars
PARALLEL = env_int("TRIAGE_PARALLEL", 2)                         # how many runs at the same time
TIMEOUT = env_int("TRIAGE_TIMEOUT_MIN", 25) * 60                 # a run is stopped after this long
# Toolchain hints that are written into the prompts. Defaults suit a Python project that uses uv and pytest.
ENV_HINT = env("TRIAGE_ENV_HINT",
               "Python env: use `uv run ...` inside the worktree (do not install anything globally). If the environment\n"
               "cannot be set up, say `unknown` rather than guessing. Keep each test run focused (specific files / -k).").replace("\\n", "\n")
TEST_FRAMEWORK = env("TRIAGE_TEST_FRAMEWORK", "pytest")
TEST_COMMAND = env("TRIAGE_TEST_COMMAND", "`uv run pytest <file> -x -q`")
AUDIT_HINT = env("TRIAGE_AUDIT_HINT", "`uvx pip-audit` or `uv tree`")
# What a Claude session may run. Everything else is refused. Setting these replaces the whole default list.
ALLOWED_TOOLS = ",".join(env_list("TRIAGE_ALLOWED_TOOLS", [
    "Read", "Grep", "Glob", "Edit", "Write",
    "Bash(git *)", "Bash(uv *)", "Bash(python *)", "Bash(python3 *)",
    "Bash(pytest *)", "Bash(uvx *)", "Bash(env *)", "Bash(mkdir *)", "Bash(ls *)", "Bash(cp *)", "Bash(diff *)",
]))
DISALLOWED_TOOLS = ",".join(env_list("TRIAGE_DISALLOWED_TOOLS", ["Bash(git push *)", "Bash(git remote *)", "Bash(rm -rf *)"]))
REQUIRED_TOOLS = env_list("TRIAGE_REQUIRED_TOOLS", ["gh", "git", "claude", "uv"])   # checked at startup

# ---------- housekeeping of local checkouts ----------
STALE_DAYS = env_int("TRIAGE_STALE_DAYS", 7)                     # a checkout idle this long is removed (it can be rebuilt)
SWEEP_AGE_HOURS = env_int("TRIAGE_SWEEP_AGE_HOURS", 6)           # the background sweep leaves checkouts newer than this
# May this app approve the workflow runs GitHub holds for a first-time contributor's PR? Approving runs the author's code
# in GitHub Actions. When false, no button, decision step or background pass approves workflows; you do it on GitHub.
APPROVE_CI = env("TRIAGE_APPROVE_CI_WORKFLOWS", "true").strip().lower() in ("1", "true", "yes", "on")
# A chat keeps its Claude process open for this long after the last reply, so the next message is instant. A background
# job then closes it; the conversation can always be resumed later. The most sessions open at once: the least recently
# used idle one is closed to make room.
SESSION_IDLE_SEC = env_int("TRIAGE_SESSION_IDLE_SEC", 180)
MAX_OPEN_SESSIONS = env_int("TRIAGE_MAX_OPEN_SESSIONS", 4)
CI_POLL_MIN = env_int("TRIAGE_CI_POLL_MIN", 5)                    # how often reviewed PRs are checked for CI; 0 = never in the background
SYNC_EVERY_MIN = env_int("TRIAGE_SYNC_EVERY_MIN", 30)            # background clone sync and sweep interval

# ---------- server and storage ----------
# true = listen on 0.0.0.0 so other devices on the same network can open the app. Otherwise only this machine can.
ACCEPT_OUTSIDE_REQUESTS = env("TRIAGE_ACCEPT_OUTSIDE_REQUESTS", "false").strip().lower() in ("1", "true", "yes", "on")
HOST = "0.0.0.0" if ACCEPT_OUTSIDE_REQUESTS else env("TRIAGE_HOST", "127.0.0.1")
PORT = env_int("TRIAGE_PORT", env_int("PORT", 8765))
DATA = Path(env("TRIAGE_DATA_DIR", str(ROOT / "data")))          # reports, history, chats, usage ledger, audit log
WORK = Path(env("TRIAGE_WORK_DIR", str(ROOT / "work")))          # the repository clone and temporary checkouts
PROMPTS_DIR = Path(env("TRIAGE_PROMPTS_DIR", str(ROOT / "prompts")))   # override single prompt files here, see docs/PROMPTS.md
DATA.mkdir(parents=True, exist_ok=True)
WORK.mkdir(parents=True, exist_ok=True)

# ---------- fixed ----------
PAGE_SIZE = 25                                                   # default page size (the UI sends its own, 9 cards by default)
REPO_RE = re.compile(r"^[\w.-]+/[\w.-]+$")

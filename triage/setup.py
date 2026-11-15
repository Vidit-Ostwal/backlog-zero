"""First-run setup: are the tools installed and signed in, which repository to work on.

Nothing here stores a secret. GitHub sign-in is `gh auth login --web` (the device flow) run as a child process: we only
read the one-time code it prints, and GitHub hands the token to `gh` itself. Claude sign-in is only checked, never started.
"""
import json
import os
import re
import shutil
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from .config import DEFAULT_REPO, REPO_RE
from .shell import run
from .state import ledger_lock
from .store import SETTINGS, settings

INSTALL = {
    "git": "brew install git",
    "gh": "brew install gh",
    "claude": "npm install -g @anthropic-ai/claude-code",
}
DEVICE_URL = "https://github.com/login/device"
CODE_RE = re.compile(r"one-time code: ([A-Z0-9]{4}-[A-Z0-9]{4})")


def _gh_status():
    if not shutil.which("gh"):
        return {"ok": False, "user": ""}
    p = run(["gh", "auth", "status"], check=False)
    if p.returncode != 0:
        return {"ok": False, "user": ""}
    u = run(["gh", "api", "user", "--jq", ".login"], check=False).stdout.strip()
    return {"ok": bool(u), "user": u}


def _claude_status():
    if not shutil.which("claude"):
        return {"ok": False, "email": ""}
    try:
        p = run(["claude", "auth", "status"], check=False, timeout=20)
        j = json.loads(p.stdout or "{}")
        return {"ok": bool(j.get("loggedIn")), "email": ""}   # the address is not sent to the browser
    except (ValueError, subprocess.SubprocessError, OSError):
        return {"ok": False, "email": ""}


def status():
    s = settings()
    gh, cl = _gh_status(), _claude_status()
    tools = {t: bool(shutil.which(t)) for t in ("git", "gh", "claude")}
    return {"tools": tools, "install": {t: INSTALL[t] for t, ok in tools.items() if not ok},
            "gh": gh, "claude": cl, "onboarded": bool(s.get("onboarded")), "repo": s.get("repo") or "",
            "recent": s.get("recent_repos", []), "default_repo": DEFAULT_REPO,
            "login": {"running": _login_running()}}


# ---------- GitHub sign-in through the device flow ----------
_login = {"proc": None, "code": "", "started": 0.0}
_login_lock = threading.Lock()


def _login_running():
    p = _login["proc"]
    return bool(p and p.poll() is None)


def _reader(proc):
    for line in proc.stdout:
        m = CODE_RE.search(line)
        if m:
            _login["code"] = m.group(1)


def start_gh_login():
    """Start `gh auth login --web` (or reuse the one that is running) and return its one-time code."""
    if not shutil.which("gh"):
        raise ValueError("The GitHub CLI (gh) is not installed. Install it with: " + INSTALL["gh"])
    with _login_lock:
        if not _login_running():
            env = dict(os.environ, GH_BROWSER="true", NO_COLOR="1")   # the page opens from our button, not from gh
            proc = subprocess.Popen(["gh", "auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web",
                                     "--skip-ssh-key", "-s", "repo", "-s", "workflow", "-s", "read:org"],
                                    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env)
            _login.update(proc=proc, code="", started=time.time())
            threading.Thread(target=_reader, args=(proc,), daemon=True).start()
    for _ in range(100):                      # wait up to 10 seconds for the code
        if _login["code"] or not _login_running():
            break
        time.sleep(0.1)
    if not _login["code"]:
        raise ValueError("GitHub did not give a sign-in code. Run `gh auth login` in a terminal instead.")
    return {"code": _login["code"], "url": DEVICE_URL}


def cancel_gh_login():
    p = _login["proc"]
    if p and p.poll() is None:
        p.kill()
    _login.update(proc=None, code="")


# ---------- choosing a repository ----------
_FIELDS = "nameWithOwner,description,isPrivate,viewerPermission,pushedAt,isArchived,isFork"


def _list(owner=None):
    cmd = ["gh", "repo", "list"] + ([owner] if owner else []) + ["--limit", "100" if not owner else "40", "--json", _FIELDS]
    p = run(cmd, check=False, timeout=60)
    try:
        return json.loads(p.stdout or "[]")
    except ValueError:
        return []


def list_repos():
    """The user's repositories first, then those of their organizations; most recently pushed first."""
    orgs = [o for o in run(["gh", "api", "user/orgs", "--jq", ".[].login"], check=False).stdout.split() if o][:6]
    with ThreadPoolExecutor(max_workers=4) as ex:
        groups = list(ex.map(_list, [None] + orgs))
    seen, out = set(), []
    for g in groups:
        for r in g:
            if r["nameWithOwner"] in seen or r.get("isArchived"):
                continue
            seen.add(r["nameWithOwner"])
            out.append({"name": r["nameWithOwner"], "description": (r.get("description") or "")[:160], "private": r["isPrivate"],
                        "permission": r.get("viewerPermission"), "pushed": r.get("pushedAt"), "fork": r.get("isFork")})
    out.sort(key=lambda r: r["pushed"] or "", reverse=True)
    return out


def check_repo(repo):
    """Does the repo exist, and may this account act on it? A read-only account can still browse and analyze."""
    if not REPO_RE.match(repo):
        raise ValueError("Write the repository as owner/name.")
    p = run(["gh", "repo", "view", repo, "--json", "nameWithOwner,isPrivate,viewerPermission,hasIssuesEnabled,description"],
            check=False, timeout=30)
    if p.returncode != 0:
        raise ValueError(f"Could not open {repo}. Check the spelling and that your GitHub account can see it.")
    j = json.loads(p.stdout)
    can = j.get("viewerPermission") in ("ADMIN", "MAINTAIN", "WRITE", "TRIAGE")
    return {"name": j["nameWithOwner"], "private": j["isPrivate"], "permission": j.get("viewerPermission"), "can_act": can,
            "issues_enabled": j.get("hasIssuesEnabled", True),
            "warning": None if can else "Your account can only read this repository. You can analyze issues, but closing, labeling and merging will be refused by GitHub."}


def complete(repo):
    r = check_repo(repo)
    with ledger_lock:
        s = settings()
        recent = [x for x in s.get("recent_repos", []) if x != r["name"]]
        s.update(onboarded=True, repo=r["name"], recent_repos=([r["name"]] + recent)[:8])
        SETTINGS.write_text(json.dumps(s, indent=1))
    cancel_gh_login()
    return r

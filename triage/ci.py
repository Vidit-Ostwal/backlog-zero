"""Is CI green on a reviewed PR? Checks it on a schedule, keeps a short history, and, only if the maintainer allowed it
for this repository, approves the workflows of a first-time contributor's PR that GitHub holds back.

Approving runs the PR author's code in CI, so it is off by default and limited to the commit that was reviewed."""
import json
import time

from .config import APPROVE_CI, CI_POLL_MIN, DATA
from .github_read import pr_ci
from .github_write import approve_workflows
from .state import ledger_lock
from .store import auto_ci_enabled, key_for, notify
from .shell import run

CI_DIR = DATA / "ci"


def _path(repo, number):
    return CI_DIR / f"{key_for(repo, 'pr', number)}.json"


def history(repo, number):
    try:
        return json.loads(_path(repo, number).read_text()).get("history", [])
    except (OSError, ValueError):
        return []


def _record(repo, number, c, note):
    """Append to the history only when something changed, so it reads as a short timeline."""
    h = history(repo, number)
    entry = {"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "state": c["state"], "head": c["head"][:9], "note": note}
    last = h[-1] if h else None
    changed = not last or (last["state"], last["head"], last["note"]) != (entry["state"], entry["head"], entry["note"])
    if changed:
        h = (h + [entry])[-20:]
    CI_DIR.mkdir(parents=True, exist_ok=True)
    with ledger_lock:
        _path(repo, number).write_text(json.dumps({"history": h, "checked_at": entry["ts"]}, indent=1))
    return h, last, changed


def blocked_reason(repo, number, head, report):
    """Why the workflows of this PR must not be approved automatically, or "" when it is fine."""
    meta = (report or {}).get("meta") or {}
    rep = (report or {}).get("report") or {}
    if not rep:
        return "the PR has not been reviewed"
    if meta.get("head_sha") != head:
        return "the PR has new commits since the review"
    if rep.get("verdict") == "close":
        return "the review recommends closing it"
    if (meta.get("gate") or {}).get("passes") is False:
        return "it is over the size gate"
    files = run(["gh", "api", f"repos/{repo}/pulls/{number}/files", "--paginate", "--jq", ".[].filename"], timeout=120).stdout.split()
    if any(f.startswith(".github/") for f in files):
        return "it changes files under .github/"
    return ""


def check(repo, number, report=None, allow_approve=False):
    """Read the CI state of one PR, approve held workflows when allowed, record it. Returns the state plus its history."""
    from .store import load_report
    c = pr_ci(repo, number)
    note = "" if c["pr_state"] == "OPEN" else "The PR is not open."
    if c["state"] == "waiting" and allow_approve and APPROVE_CI and auto_ci_enabled(repo) and c["pr_state"] == "OPEN":
        why = blocked_reason(repo, number, c["head"], report or load_report(key_for(repo, "pr", number)))
        if why:
            note = f"Not approved automatically: {why}."
        else:
            try:
                r = approve_workflows(repo, number, c["head"])
                note = f"Approved {r['approved']} workflow run(s) automatically."
                notify("ci", f"CI approved for PR #{number}", note, repo=repo, pr=number)
                c = pr_ci(repo, number)
            except Exception as e:  # noqa: BLE001
                note = f"Automatic approval failed: {str(e)[:120]}"
    h, last, changed = _record(repo, number, c, note)
    if changed and c["state"] in ("success", "failure") and last and last["head"] == c["head"][:9]:
        notify("ci", f"CI is {'green' if c['state'] == 'success' else 'failing'} on PR #{number}",
               ", ".join(c["failing"][:3]) if c["failing"] else f"{c['passed']} checks passed", "ok" if c["state"] == "success" else "error",
               repo=repo, pr=number)
    return {**c, "note": note, "history": h}


def reviewed_prs(repo=None):
    for f in DATA.glob("*__pr*.json"):
        try:
            j = json.loads(f.read_text())
        except ValueError:
            continue
        m = j.get("meta") or {}
        if m.get("repo") and m.get("number") and (repo is None or m["repo"] == repo):
            yield m["repo"], int(m["number"]), j


def sweep_once(repo=None):
    """One pass over the reviewed PRs. A PR whose CI already settled on the reviewed commit is not asked again."""
    for r, n, j in list(reviewed_prs(repo))[:40]:
        last = (history(r, n) or [None])[-1]
        if last and last["head"] == (j["meta"].get("head_sha") or "")[:9] and (
                last["state"] in ("success", "failure") or last["note"] == "The PR is not open."):
            continue
        try:
            check(r, n, report=j, allow_approve=True)
        except Exception:  # noqa: BLE001
            pass


def watcher():
    while CI_POLL_MIN > 0:
        try:
            sweep_once()
        except Exception:  # noqa: BLE001
            pass
        time.sleep(CI_POLL_MIN * 60)

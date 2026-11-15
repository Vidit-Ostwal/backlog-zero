"""Everything the app keeps on disk: reports and their history, chats, the usage ledger, the audit log of GitHub
actions, and the events behind the notification bell."""
import json
import time
from .config import DATA
from .state import ledger_lock


def key_for(repo, kind, number):
    return f"{repo.replace('/', '__')}__{kind}{number}"


def report_path(key):
    return DATA / f"{key}.json"


def load_report(key, ts=None):
    try:
        path = DATA / "history" / key / f"{ts}.json" if ts and str(ts).isdigit() else report_path(key)
        return json.loads(path.read_text())
    except Exception:
        return None


LEDGER = DATA / "usage.jsonl"


def record_usage(entry):
    with ledger_lock, LEDGER.open("a") as f:
        f.write(json.dumps(entry) + "\n")


def history_list(key):
    out = []
    d = DATA / "history" / key
    if d.exists():
        for f in sorted(d.glob("*.json"), reverse=True):
            try:
                j = json.loads(f.read_text())
            except ValueError:
                continue
            m = j.get("meta") or {}
            out.append({"ts": f.stem, "analyzed_at": m.get("analyzed_at"), "verdict": (j.get("report") or {}).get("verdict"),
                        "cost": m.get("cost_usd"), "mode": m.get("mode"), "has_session": bool(m.get("session_id"))})
    return out


EVENTS = DATA / "events.jsonl"


_last_event_id = 0


VERDICT_LABEL = {"merge": "Fix ready to merge", "needs_changes": "Fix needs work", "needs_human": "Needs a maintainer",
                 "close": "Close", "needs_info": "Needs more info"}


def notify(typ, title, detail="", status="ok", repo=None, issue=None, pr=None):
    """Append a user-facing event (shown in the bell at the top right of the UI)."""
    global _last_event_id
    with ledger_lock:
        eid = max(int(time.time() * 1000), _last_event_id + 1)
        _last_event_id = eid
        num = pr or issue
        url = f"https://github.com/{repo}/{'pull' if pr else 'issues'}/{num}" if repo and num else None
        with EVENTS.open("a") as f:
            f.write(json.dumps({"id": eid, "ts": time.strftime("%Y-%m-%d %H:%M:%S"), "type": typ, "status": status,
                                "title": title[:160], "detail": " ".join(str(detail).split())[:300], "repo": repo,
                                "issue": issue, "pr": pr, "url": url}) + "\n")


def events_list(after=0, limit=50):
    rows = []
    if EVENTS.exists():
        for line in EVENTS.read_text().splitlines():
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if e["id"] > after:
                rows.append(e)
    return rows[-limit:]


ACTIONS = DATA / "actions.jsonl"


def audit(entry):
    with ledger_lock, ACTIONS.open("a") as f:
        f.write(json.dumps({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), **entry}) + "\n")
    n, ok, repo = entry.get("number"), entry.get("ok"), entry.get("repo")
    a = entry.get("action")
    isissue = entry.get("kind") == "issue"
    ok_text = {"close": f"Closed issue #{n} as {str(entry.get('reason', '')).replace('_', ' ')}", "approve": f"Approved PR #{n}",
               "comment": f"Commented on PR #{n}", "request_changes": f"Requested changes on PR #{n}",
               "approve_workflows": f"Approved {len(entry.get('runs') or [])} workflow runs for PR #{n}",
               "update_branch": f"Updated the branch of PR #{n} ({'rebased on' if entry.get('method') == 'rebase' else 'merged'} {entry.get('base', 'main')})",
               "label": f"Added {', '.join(entry.get('labels') or [])} to {'issue' if isissue else 'PR'} #{n}",
               "close_pr": f"Closed PR #{n} without merging"}.get(a, f"{a} on #{n}")
    err_text = {"close": f"Could not close issue #{n}", "approve_workflows": f"Could not approve the workflows of PR #{n}",
                "update_branch": f"Could not update the branch of PR #{n}",
                "label": f"Could not add the label to {'issue' if isissue else 'PR'} #{n}",
                "close_pr": f"Could not close PR #{n}"}.get(
        a, f"Could not post the review on PR #{n}")
    notify("action", ok_text if ok else err_text, (entry.get("body") or "")[:140] if ok else entry.get("error", ""),
           "ok" if ok else "error", repo=repo, issue=n if isissue else None, pr=None if isissue else n)


def actions_list(repo):
    out = []
    if ACTIONS.exists():
        for line in ACTIONS.read_text().splitlines():
            try:
                a = json.loads(line)
            except ValueError:
                continue
            if a.get("repo") == repo and a.get("ok"):
                out.append({k: a.get(k) for k in ("ts", "kind", "number", "action", "reason", "labels")})
    return out


CHATS = DATA / "chats"


def load_chat(key):
    try:
        return json.loads((CHATS / f"{key}.json").read_text())
    except Exception:  # noqa: BLE001
        return []


def append_chat(key, msg):
    with ledger_lock:
        CHATS.mkdir(exist_ok=True)
        msgs = load_chat(key)
        msgs.append({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), **msg})
        (CHATS / f"{key}.json").write_text(json.dumps(msgs))

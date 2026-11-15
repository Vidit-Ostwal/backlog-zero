"""Usage, cost and impact numbers."""
import calendar
import json
import time
from collections import Counter
from .shell import run
from .store import ACTIONS, LEDGER, load_report


def _usage_page(rows):
    """Add a short description and the parent issue to each usage row, so the UI can show it and link to it."""
    out = []
    for r in rows:
        rep = load_report(r.get("key", "")) or {}
        R, meta = rep.get("report") or {}, rep.get("meta") or {}
        label = (R.get("tldr") or R.get("summary") or "")[:110]
        out.append({**r, "label": label, "parent": meta.get("parent_issue") if r.get("kind") == "pr" else None})
    return out


def usage_summary(offset=0, limit=15):
    rows = []
    if LEDGER.exists():
        for line in LEDGER.read_text().splitlines():
            try:
                rows.append(json.loads(line))
            except ValueError:
                pass
    tot = {"input": 0, "output": 0, "cache_read": 0, "cache_creation": 0}
    for r in rows:
        for k in tot:
            tot[k] += (r.get("tokens") or {}).get(k, 0)
    day_ago = time.time() - 86400
    by = {}
    for r in rows:
        b = by.setdefault(r.get("kind", "?"), {"runs": 0, "cost": 0.0})
        b["runs"] += 1
        b["cost"] += r.get("cost") or 0
    return {"runs": len(rows), "cost": sum(r.get("cost") or 0 for r in rows), "tokens": tot,
            "cost_24h": sum(r.get("cost") or 0 for r in rows if r.get("epoch", 0) > day_ago),
            "by_kind": by, "recent": _usage_page(rows[::-1][offset:offset + limit]), "total_rows": len(rows),
            "offset": offset, "limit": limit}


def _jsonl(path):
    out = []
    if path.exists():
        for line in path.read_text().splitlines():
            try:
                out.append(json.loads(line))
            except ValueError:
                pass
    return out


def _local_epoch(ts):
    try:
        return time.mktime(time.strptime(ts, "%Y-%m-%d %H:%M:%S"))
    except (ValueError, TypeError):
        return 0


def _iso_epoch(ts):
    try:
        return calendar.timegm(time.strptime(ts, "%Y-%m-%dT%H:%M:%SZ"))
    except (ValueError, TypeError):
        return 0


_outcome_cache: dict = {}


def item_outcomes(items):
    """Current GitHub state of analyzed items: {(repo, kind, number): {...}}. Cached for 5 minutes."""
    now = time.time()
    by_repo = {}
    for repo, kind, n in items:
        c = _outcome_cache.get((repo, kind, n))
        if not c or now - c[0] > 300:
            by_repo.setdefault(repo, []).append((kind, n))
    for repo, lst in by_repo.items():
        owner, name = repo.split("/")
        for i in range(0, len(lst), 20):
            chunk = lst[i:i + 20]
            fields = " ".join((f"i{n}: issue(number:{n}){{state stateReason closedAt}}" if k == "issue"
                               else f"p{n}: pullRequest(number:{n}){{state mergedAt closedAt}}") for k, n in chunk)
            q = "query($o:String!,$r:String!){repository(owner:$o,name:$r){" + fields + "}}"
            try:
                d = json.loads(run(["gh", "api", "graphql", "-f", f"query={q}", "-f", f"o={owner}", "-f", f"r={name}"],
                                   timeout=60).stdout)["data"]["repository"]
            except Exception:  # noqa: BLE001
                continue
            for k, n in chunk:
                v = d.get(("i" if k == "issue" else "p") + str(n))
                if v:
                    _outcome_cache[(repo, k, n)] = (now, v)
    return {i: _outcome_cache[i][1] for i in items if i in _outcome_cache}


def stats(days=0, with_outcomes=True):
    since = time.time() - days * 86400 if days else 0
    rows, acts = _jsonl(LEDGER), [a for a in _jsonl(ACTIONS) if a.get("ok")]
    analyses = [r for r in rows if r.get("mode") in ("new", "resume") and r.get("ok")]
    first = {}  # when each item was first analyzed here
    for r in analyses:
        k = (r["repo"], r["kind"], r["number"])
        first[k] = min(first.get(k, float("inf")), r.get("epoch", 0))
    in_range = [r for r in analyses if r.get("epoch", 0) >= since]
    runs = [r for r in rows if r.get("epoch", 0) >= since]
    a_in = [a for a in acts if _local_epoch(a.get("ts", "")) >= since]
    cnt = Counter(a["action"] for a in a_in)
    closes = Counter(a.get("reason") for a in a_in if a["action"] == "close")
    out = {"days": days,
           "analyzed": {"issues": len({(r["repo"], r["number"]) for r in in_range if r["kind"] == "issue"}),
                        "prs": len({(r["repo"], r["number"]) for r in in_range if r["kind"] == "pr"}),
                        "issue_runs": sum(1 for r in in_range if r["kind"] == "issue"),
                        "pr_runs": sum(1 for r in in_range if r["kind"] == "pr"),
                        "chats": sum(1 for r in runs if r.get("mode") == "chat"),
                        "updates": sum(1 for r in runs if r.get("mode") == "refresh")},
           "actions": {"closed": {"total": cnt["close"], "not_planned": closes["not_planned"],
                                  "duplicate": closes["duplicate"], "completed": closes["completed"]},
                       "approved": cnt["approve"], "commented": cnt["comment"], "changes_requested": cnt["request_changes"],
                       "merged": cnt["merge"], "auto_merge": cnt["auto_merge"], "workflows": cnt["approve_workflows"], "prs_closed": cnt["close_pr"], "branches": cnt["update_branch"], "labels": cnt["label"],
                       "items": len({(a["repo"], a["number"]) for a in a_in})},
           "cost": sum(r.get("cost") or 0 for r in runs), "outcomes": None}
    daily = []
    for d in range(13, -1, -1):
        day = time.strftime("%Y-%m-%d", time.localtime(time.time() - d * 86400))
        daily.append({"date": day,
                      "issues": sum(1 for r in analyses if r["kind"] == "issue" and time.strftime("%Y-%m-%d", time.localtime(r.get("epoch", 0))) == day),
                      "prs": sum(1 for r in analyses if r["kind"] == "pr" and time.strftime("%Y-%m-%d", time.localtime(r.get("epoch", 0))) == day),
                      "actions": sum(1 for a in acts if a.get("ts", "")[:10] == day)})
    out["daily"] = daily
    if with_outcomes and first:
        info = item_outcomes(list(first))
        closed, merged, pr_closed, via_app, merged_approved = Counter(), 0, 0, 0, 0
        closed_here = {(a["repo"], a["number"]) for a in acts if a["action"] == "close"}
        approved_here = {(a["repo"], a["number"]) for a in acts if a["action"] == "approve"}
        for (repo, kind, n), t0 in first.items():
            v = info.get((repo, kind, n))
            if not v:
                continue
            ended = _iso_epoch(v.get("mergedAt") or v.get("closedAt"))
            if v["state"] == "OPEN" or ended <= t0 or ended < since:  # only what happened after we looked at it
                continue
            if kind == "issue":
                closed[(v.get("stateReason") or "closed").lower()] += 1
                via_app += (repo, n) in closed_here
            elif v["state"] == "MERGED":
                merged += 1
                merged_approved += (repo, n) in approved_here
            else:
                pr_closed += 1
        out["outcomes"] = {"issues_closed": sum(closed.values()), "completed": closed["completed"],
                           "not_planned": closed["not_planned"], "duplicate": closed["duplicate"],
                           "closed_from_app": via_app, "prs_merged": merged, "merged_after_approval": merged_approved,
                           "prs_closed": pr_closed, "checked": len(info), "of": len(first)}
    return out

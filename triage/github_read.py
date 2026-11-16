"""Reading from GitHub through the `gh` CLI: issue and PR lists, related PRs, branch and CI state, labels."""
import json
import re
import time
from .config import PAGE_SIZE, SUGGEST_LABELS
from .gate import gate_from_files
from .shell import run
from .store import key_for, load_report


def pr_gate(repo, number):
    out = run(["gh", "api", f"repos/{repo}/pulls/{number}/files", "--paginate", "--jq",
               ".[] | {path: .filename, additions: .additions, deletions: .deletions}"], timeout=120).stdout
    return gate_from_files([json.loads(x) for x in out.splitlines() if x.strip()])


def ci_state(rollup):
    states = []
    for c in rollup or []:
        s = (c.get("conclusion") or c.get("state") or c.get("status") or "").upper()
        states.append(s)
    if not states:
        return "none"
    if any(s in ("FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "STARTUP_FAILURE") for s in states):
        return "failing"
    if any(s in ("PENDING", "IN_PROGRESS", "QUEUED", "EXPECTED", "") for s in states):
        return "pending"
    return "passing"


def auth_status():
    p = run(["gh", "auth", "status"], check=False)
    if p.returncode != 0:
        return {"ok": False, "message": "Not logged in. Run `gh auth login` in a terminal."}
    u = run(["gh", "api", "user", "--jq", ".login"], check=False).stdout.strip()
    return {"ok": True, "user": u}


PRF = ("fragment PRF on PullRequest{number title url state isDraft updatedAt headRefOid author{login} "
       "commits(last:1){nodes{commit{oid messageHeadline committedDate author{name}}}} "
       "files(first:100){totalCount nodes{path additions deletions}}}")


ISSUE_RELATED = ("related:timelineItems(itemTypes:[CROSS_REFERENCED_EVENT,CONNECTED_EVENT],first:20){nodes{__typename "
                 "... on CrossReferencedEvent{source{__typename ...PRF}} ... on ConnectedEvent{subject{__typename ...PRF}}}} "
                 "closing:closedByPullRequestsReferences(first:10,includeClosedPrs:true){nodes{...PRF}}")


GQL = """
query($q:String!,$first:Int!,$after:String){search(query:$q,type:ISSUE,first:$first,after:$after){
 issueCount pageInfo{hasNextPage endCursor}
 nodes{__typename
  ... on PullRequest{number title url isDraft createdAt updatedAt additions deletions changedFiles reviewDecision
    author{login} labels(first:6){nodes{name}} commits(last:1){nodes{commit{statusCheckRollup{state}}}}}
  ... on Issue{number title url createdAt updatedAt author{login} labels(first:6){nodes{name}} comments{totalCount} reactions{totalCount} """ + ISSUE_RELATED + """}}}}
""" + PRF + "\n"


def parse_related(node, repo):
    out, seen = [], set()

    def add(pr, rel):
        if not pr or "number" not in pr or pr["number"] in seen:
            return
        seen.add(pr["number"])
        rep = load_report(key_for(repo, "pr", pr["number"]))
        out.append({"number": pr["number"], "title": pr["title"], "url": pr["url"], "state": pr["state"],
                    "isDraft": pr["isDraft"], "updatedAt": pr["updatedAt"], "relation": rel, "head": pr.get("headRefOid"), "decision": pr.get("reviewDecision"), "merge_state": pr.get("mergeStateStatus"),
                    "latest": next(({"sha": c["commit"]["oid"][:9], "subject": c["commit"]["messageHeadline"],
                                     "date": c["commit"]["committedDate"], "author": (c["commit"].get("author") or {}).get("name")}
                                    for c in (pr.get("commits") or {}).get("nodes") or []), None),
                    "gate": gate_from_files((pr.get("files") or {}).get("nodes") or [],
                                            ((pr.get("files") or {}).get("totalCount") or 0) > len((pr.get("files") or {}).get("nodes") or [])),
                    "author": (pr.get("author") or {}).get("login", "ghost"),
                    "verdict": rep["report"]["verdict"] if rep else None})

    for pr in (node.get("closing") or {}).get("nodes") or []:
        add(pr, "fixes")
    for ev in (node.get("related") or {}).get("nodes") or []:
        if ev.get("subject"):
            add(ev["subject"], "linked")
        else:
            add(ev.get("source"), "mentions")
    out.sort(key=lambda p: (p["state"] != "OPEN", p["relation"] != "fixes"))
    return out[:8]


def related_for_issue(repo, number):
    owner, name = repo.split("/")
    q = ("query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){"
         + ISSUE_RELATED + "}}}" + PRF)
    cmd = ["gh", "api", "graphql", "-f", f"query={q}", "-f", f"o={owner}", "-f", f"r={name}", "-F", f"n={number}"]
    return parse_related(json.loads(run(cmd, timeout=60).stdout)["data"]["repository"]["issue"], repo)


SORTS = {"updated": "sort:updated-desc", "created": "sort:created-desc", "oldest": "sort:created-asc",
         "stale": "sort:updated-asc", "comments": "sort:comments-desc"}


CI_MAP = {"SUCCESS": "passing", "FAILURE": "failing", "ERROR": "failing", "PENDING": "pending", "EXPECTED": "pending"}


def _item_from_node(n, repo, kind):
    it = {"number": n["number"], "title": n["title"], "url": n["url"], "createdAt": n["createdAt"],
          "updatedAt": n["updatedAt"], "author": (n.get("author") or {}).get("login", "ghost"),
          "labels": [l["name"] for l in n["labels"]["nodes"]]}
    if kind == "pr":
        roll = ((n["commits"]["nodes"] or [{}])[0].get("commit") or {}).get("statusCheckRollup")
        it.update(isDraft=n["isDraft"], additions=n["additions"], deletions=n["deletions"],
                  changedFiles=n["changedFiles"], reviewDecision=n["reviewDecision"],
                  ci=CI_MAP.get((roll or {}).get("state"), "none"))
    else:
        it["comments"] = n["comments"]["totalCount"]
        it["reactions"] = n["reactions"]["totalCount"]
        it["related"] = parse_related(n, repo)
    rep = load_report(key_for(repo, kind, it["number"]))
    it["verdict"] = rep["report"]["verdict"] if rep else None
    it["brief"] = ({**{k: rep["report"][k] for k in ("priority", "severity", "fix_size", "type", "reproduced")
                       if k in rep["report"]},
                    **({"relevance": rep["report"]["relevance"]["verdict"]} if rep["report"].get("relevance") else {})}
                   if rep else None)
    return it


ONE_Q = ("query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){number title url state createdAt "
         "updatedAt author{login} labels(first:6){nodes{name}} comments{totalCount} reactions{totalCount} " + ISSUE_RELATED + "}}}" + PRF)


def get_issue(repo, number):
    """A single issue in the same shape as a list item (works for closed issues too)."""
    owner, name = repo.split("/")
    cmd = ["gh", "api", "graphql", "-f", f"query={ONE_Q}", "-f", f"o={owner}", "-f", f"r={name}", "-F", f"n={number}"]
    d = json.loads(run(cmd, timeout=60).stdout)["data"]["repository"]["issue"]
    if not d:
        raise ValueError(f"Issue #{number} was not found.")
    it = _item_from_node(d, repo, "issue")
    it["state"] = d["state"]
    return it


def list_items(repo, kind, after=None, q="", sort="created", draft="", ci="", review="", linked="", size=PAGE_SIZE):
    """One page (default 25) of open PRs/issues using GraphQL search with a cursor."""
    parts = [f"repo:{repo}", "is:pr" if kind == "pr" else "is:issue", "is:open", SORTS.get(sort, SORTS["updated"])]
    if kind == "pr":
        if draft in ("true", "false"):
            parts.append(f"draft:{draft}")
        if ci in ("success", "failure", "pending"):
            parts.append(f"status:{ci}")
        if review in ("none", "required", "approved", "changes_requested"):
            parts.append(f"review:{review}")
    else:
        if linked in ("yes", "no"):
            parts.append("linked:pr" if linked == "yes" else "-linked:pr")
    parts.append(" ".join(q.split())[:200])
    cmd = ["gh", "api", "graphql", "-f", f"query={GQL}", "-f", f"q={' '.join(p for p in parts if p)}",
           "-F", f"first={size}"]
    if after:
        cmd += ["-f", f"after={after}"]
    for attempt in range(3):  # GitHub sometimes answers 502/503 for a moment
        try:
            res = json.loads(run(cmd, timeout=120).stdout)["data"]["search"]
            break
        except RuntimeError as e:
            if attempt == 2 or "HTTP 50" not in str(e):
                raise
            time.sleep(1.5 * (attempt + 1))
    items = [_item_from_node(n, repo, kind) for n in res["nodes"] if n]
    return {"items": items, "total": res["issueCount"], "hasNext": res["pageInfo"]["hasNextPage"],
            "endCursor": res["pageInfo"]["endCursor"], "pageSize": size}


def issue_context(repo, pr_number, issue_no):
    """Linked issue text plus our earlier analysis of it (root cause, failing test), if we have one."""
    if not issue_no:
        try:
            refs = json.loads(run(["gh", "pr", "view", str(pr_number), "-R", repo, "--json", "closingIssuesReferences"],
                                  timeout=60).stdout)["closingIssuesReferences"]
            issue_no = refs[0]["number"] if refs else None
        except Exception:  # noqa: BLE001
            issue_no = None
    if not issue_no:
        return None
    ctx = {"issue_number": issue_no}
    try:
        i = json.loads(run(["gh", "issue", "view", str(issue_no), "-R", repo, "--json", "title,body"], timeout=60).stdout)
        ctx.update(title=i["title"], body=(i.get("body") or "")[:6000])
    except Exception:  # noqa: BLE001
        pass
    prev = load_report(key_for(repo, "issue", issue_no))
    if prev:
        R = prev["report"]
        ctx["our_analysis"] = {k: R.get(k) for k in ("tldr", "root_cause", "reproduced", "repro_details", "fix_locations") if R.get(k)}
        if (R.get("failing_test") or {}).get("code"):
            ctx["failing_test"] = R["failing_test"]
    return ctx


def item_state(repo, kind, number):
    out = run(["gh", "pr" if kind == "pr" else "issue", "view", str(number), "-R", repo, "--json", "state"], timeout=60).stdout
    return json.loads(out)["state"]  # OPEN, MERGED or CLOSED


_label_cache: dict = {}


def repo_labels(repo):
    """{name: description} of the repository's labels (cached for 10 minutes)."""
    c = _label_cache.get(repo)
    if not c or time.time() - c[0] > 600:
        try:
            d = json.loads(run(["gh", "label", "list", "-R", repo, "--limit", "200", "--json", "name,description"], timeout=60).stdout)
            c = (time.time(), {x["name"]: x["description"] for x in d})
        except Exception:  # noqa: BLE001
            c = (time.time(), {})
        _label_cache[repo] = c
    return c[1]


def label_help(repo):
    labels = repo_labels(repo)
    return "\n".join(f"- {l}: {labels.get(l) or 'no description'}" for l in SUGGEST_LABELS)


def pr_states(repo, numbers):
    """Review decision and merge state of PRs. GitHub computes both on demand, so they are far too slow for the
    bulk list query: ask for them separately, in small batches."""
    nums = sorted({int(n) for n in numbers})[:60]
    owner, name = repo.split("/")
    out = {}
    for i in range(0, len(nums), 12):
        chunk = nums[i:i + 12]
        fields = " ".join(f"p{n}: pullRequest(number:{n}){{reviewDecision mergeStateStatus}}" for n in chunk)
        q = "query($o:String!,$r:String!){repository(owner:$o,name:$r){" + fields + "}}"
        try:
            d = json.loads(run(["gh", "api", "graphql", "-f", f"query={q}", "-f", f"o={owner}", "-f", f"r={name}"],
                               timeout=60).stdout)["data"]["repository"]
        except Exception:  # noqa: BLE001
            continue
        for n in chunk:
            if d.get(f"p{n}"):
                out[n] = {"decision": d[f"p{n}"]["reviewDecision"], "merge_state": d[f"p{n}"]["mergeStateStatus"]}
    return out


def pr_branch_info(repo, number):
    d = json.loads(run(["gh", "pr", "view", str(number), "-R", repo, "--json",
                        "mergeStateStatus,mergeable,maintainerCanModify,isCrossRepository,baseRefName,headRefOid,state"], timeout=60).stdout)
    behind, base_sha = None, None
    p = run(["gh", "api", f"repos/{repo}/compare/{d['baseRefName']}...{d['headRefOid']}", "--jq",
             "{behind: .behind_by, base_sha: .base_commit.sha}"], check=False, timeout=60)
    try:
        c = json.loads(p.stdout)
        behind, base_sha = int(c["behind"]), c["base_sha"]      # base_sha: the tip of the base branch right now
    except (ValueError, KeyError, TypeError):
        pass
    return {"state": d["state"], "merge_state": d["mergeStateStatus"], "mergeable": d["mergeable"], "base": d["baseRefName"],
            "head": d["headRefOid"], "base_sha": base_sha, "behind": behind, "fork": d["isCrossRepository"],
            "can_modify": bool(d["maintainerCanModify"]) or not d["isCrossRepository"]}


def pending_workflows(repo, number):
    """Workflow runs of a PR's current commit that wait for a maintainer's approval (first-time contributors)."""
    info = json.loads(run(["gh", "pr", "view", str(number), "-R", repo, "--json", "headRefOid,state"], timeout=60).stdout)
    out = run(["gh", "api", f"repos/{repo}/actions/runs?head_sha={info['headRefOid']}&status=action_required&per_page=50",
               "--jq", "[.workflow_runs[] | {id: .id, name: .name, url: .html_url}]"], timeout=60).stdout
    return {"head": info["headRefOid"], "state": info["state"], "runs": json.loads(out or "[]")}


_FAIL = {"FAILURE", "TIMED_OUT", "CANCELLED", "STARTUP_FAILURE", "ERROR"}
_OK = {"SUCCESS", "NEUTRAL", "SKIPPED"}


def ci_summary(rollup):
    """Fold a PR's status-check rollup (check runs and commit statuses) into one state and the names behind it."""
    failing, pending, waiting, passed = [], [], [], 0
    for c in rollup or []:
        if c.get("__typename") == "StatusContext":
            name, status, concl = c.get("context") or "status", "COMPLETED", c.get("state")
            if concl in ("PENDING", "EXPECTED"):
                status = "IN_PROGRESS"
        else:
            name, status, concl = c.get("name") or "check", c.get("status"), c.get("conclusion")
        if status != "COMPLETED":
            pending.append(name)
        elif concl == "ACTION_REQUIRED":
            waiting.append(name)
        elif concl in _FAIL:
            failing.append(name)
        elif concl in _OK:
            passed += 1
    state = "failure" if failing else "waiting" if waiting else "pending" if pending else "success" if passed else "none"
    return {"state": state, "passed": passed, "failing": sorted(set(failing)), "pending": sorted(set(pending)),
            "waiting": sorted(set(waiting)), "total": passed + len(failing) + len(pending) + len(waiting)}


def pr_ci(repo, number):
    """Is CI green on the PR's current commit? (Runs that still wait for a maintainer's approval are added by the app.)"""
    info = json.loads(run(["gh", "pr", "view", str(number), "-R", repo, "--json", "headRefOid,statusCheckRollup"], timeout=60).stdout)
    # Runs of a first-time contributor wait for approval and do not show up in the rollup, so a green rollup alone can mislead.
    held_info = pending_workflows(repo, number)
    held = [{"__typename": "CheckRun", "name": r["name"], "status": "COMPLETED", "conclusion": "ACTION_REQUIRED"}
            for r in held_info["runs"]]
    return {"head": info["headRefOid"], "pr_state": held_info["state"], **ci_summary((info.get("statusCheckRollup") or []) + held)}


def pr_since(repo, number, since):
    """The PR's own commits pushed after the commit that was reviewed (merges of the base branch are flagged)."""
    if not re.match(r"^[0-9a-f]{7,40}$", since):
        raise ValueError("bad commit")
    info = json.loads(run(["gh", "pr", "view", str(number), "-R", repo, "--json", "commits,headRefOid"], timeout=60).stdout)
    commits = [{"sha": c["oid"][:9], "full": c["oid"], "subject": c["messageHeadline"], "date": c["committedDate"],
                "author": (c.get("authors") or [{}])[0].get("name")} for c in info["commits"]]
    out = {"head": info["headRefOid"][:9], "since": since[:9]}
    idx = next((i for i, c in enumerate(commits) if c["full"].startswith(since) or since.startswith(c["full"])), None)
    if idx is None:  # the reviewed commit is no longer part of the PR: the branch was force-pushed
        return {**out, "status": "rewritten", "commits": [], "count": None}
    newer = commits[idx + 1:]
    for c in newer:
        c.pop("full")
    return {**out, "status": "ahead" if newer else "same", "count": len(newer), "commits": newer[-8:],
            "only_merges": bool(newer) and all(c["subject"].startswith("Merge ") for c in newer)}

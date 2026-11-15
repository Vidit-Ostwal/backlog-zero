"""The review comments that already exist on a PR: fetching them and describing them to Claude."""
import json
from .shell import run


FB_Q = """query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){
 reviewDecision headRefOid
 reviews(last:30){nodes{author{login __typename} state body submittedAt commit{oid}}}
 reviewThreads(first:60){nodes{isResolved isOutdated path line originalLine comments(first:8){nodes{author{login __typename} body createdAt}}}}
 comments(last:30){nodes{author{login __typename} body createdAt}}}}}"""


def _who(a):
    a = a or {}
    login = a.get("login") or "ghost"
    return {"login": login, "bot": a.get("__typename") == "Bot" or login.endswith("[bot]")}


def pr_feedback(repo, number):
    """What reviewers have already said on a PR: reviews, inline threads (with resolved state) and conversation comments."""
    owner, name = repo.split("/")
    cmd = ["gh", "api", "graphql", "-f", f"query={FB_Q}", "-f", f"o={owner}", "-f", f"r={name}", "-F", f"n={number}"]
    d = json.loads(run(cmd, timeout=60).stdout)["data"]["repository"]["pullRequest"]
    reviews = [{**_who(x["author"]), "state": x["state"], "body": (x["body"] or "")[:1500], "at": x["submittedAt"],
                "commit": ((x.get("commit") or {}).get("oid") or "")[:9]}
               for x in d["reviews"]["nodes"] if x["state"] != "PENDING" and ((x["body"] or "").strip() or x["state"] in ("APPROVED", "CHANGES_REQUESTED"))]
    threads = [{"path": t["path"], "line": t.get("line") or t.get("originalLine"), "resolved": t["isResolved"], "outdated": t["isOutdated"],
                "comments": [{**_who(c["author"]), "body": (c["body"] or "")[:1200], "at": c["createdAt"]} for c in t["comments"]["nodes"]]}
               for t in d["reviewThreads"]["nodes"]]
    comments = [{**_who(c["author"]), "body": (c["body"] or "")[:1200], "at": c["createdAt"]} for c in d["comments"]["nodes"]]
    open_t = [t for t in threads if not t["resolved"]]
    return {"decision": d["reviewDecision"], "head": d["headRefOid"][:9], "reviews": reviews, "threads": threads, "comments": comments,
            "counts": {"reviews": len(reviews), "threads": len(threads), "open_threads": len(open_t),
                       "open_human_threads": sum(1 for t in open_t if any(not c["bot"] for c in t["comments"])), "comments": len(comments)}}


def feedback_for_prompt(fb):
    """Compact text for Claude: people first, automated reviewers shortened."""
    if not fb:
        return "No review feedback could be loaded."
    def cut(x, n):
        return {**x, "body": x["body"][:n]}
    people = lambda xs: [x for x in xs if not x["bot"]]  # noqa: E731
    bots = lambda xs: [cut(x, 500) for x in xs if x["bot"]][:6]  # noqa: E731
    out = {"review_decision": fb["decision"], "counts": fb["counts"],
           "reviews_by_people": people(fb["reviews"]), "reviews_by_bots": bots(fb["reviews"]),
           "threads": [{"path": t["path"], "line": t["line"], "resolved": t["resolved"], "outdated": t["outdated"],
                        "comments": [cut(c, 700) for c in t["comments"]]} for t in fb["threads"]][:25],
           "comments_by_people": people(fb["comments"]), "comments_by_bots": bots(fb["comments"])}
    return json.dumps(out, indent=1)[:14000]

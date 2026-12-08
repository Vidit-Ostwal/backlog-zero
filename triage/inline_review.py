"""Request changes as comments on lines: the PR's own Claude session drafts them, the maintainer edits them, then they are
posted as one GitHub review.

GitHub only accepts a line comment on a line that is in the PR's diff (an added or unchanged line of a hunk), so every
drafted comment is checked against the diff as GitHub has it. A comment whose line moved is found again by its code; one
that cannot be placed stays in the draft, and is posted as part of the review body instead."""
import json
import re
import threading
import time
from . import live
from .analysis import _live_report, session_opener
from .claude_runner import _tokens
from .config import DATA, WORK
from .gitrepo import drop_worktree
from .prompts import PROMPT_INLINE
from .schemas import INLINE_LIMIT, INLINE_SCHEMA
from .shell import run
from .state import jobs, log, new_job, sem
from .store import audit, key_for, load_report, notify, record_usage

DRAFTS = DATA / "inline"
HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")


def job_key(repo, number):
    return key_for(repo, "pr", number) + "__inline"


def _path(key):
    DRAFTS.mkdir(parents=True, exist_ok=True)
    return DRAFTS / f"{key}.json"


def load_draft(repo, number):
    try:
        return json.loads(_path(key_for(repo, "pr", number)).read_text())
    except Exception:  # noqa: BLE001
        return None


def save_draft(repo, number, d):
    _path(key_for(repo, "pr", number)).write_text(json.dumps(d, indent=1))


def discard_draft(repo, number):
    try:
        _path(key_for(repo, "pr", number)).unlink()
    except OSError:
        pass


def status(repo, number):
    j = jobs.get(job_key(repo, number)) or {}
    return {"draft": load_draft(repo, number), "status": j.get("status"), "phase": j.get("phase"),
            "started": j.get("started"), "error": j.get("error")}


def pr_files(repo, number):
    """The PR's head commit and, per file, the lines a comment can go on: {path: {(line): text}} on the new side, in hunks."""
    head = run(["gh", "pr", "view", str(number), "-R", repo, "--json", "headRefOid", "--jq", ".headRefOid"], timeout=60).stdout.strip()
    raw = run(["gh", "api", "--paginate", f"repos/{repo}/pulls/{number}/files?per_page=100",
               "--jq", ".[] | {filename, patch, status}"], timeout=120).stdout       # one compact object per line, across pages
    files = [json.loads(x) for x in raw.splitlines() if x.strip()]
    out = {}
    for f in files:
        lines, cur = {}, None
        for ln in (f.get("patch") or "").splitlines():
            m = HUNK.match(ln)
            if m:
                cur = int(m.group(1))
                continue
            if cur is None or ln.startswith("\\"):
                continue
            if ln.startswith("-"):
                continue
            lines[cur] = ln[1:]
            cur += 1
        out[f["filename"]] = {"lines": lines, "patch": f.get("patch") or "", "status": f.get("status")}
    return head, out


def numbered_diff(files, limit=60000):
    """The diff with each commentable line's number in front, so Claude can name lines exactly."""
    parts = []
    for path, f in files.items():
        if not f["patch"]:
            parts.append(f"=== {path} ({f['status']}, no text diff)")
            continue
        rows, cur = [f"=== {path}"], None
        for ln in f["patch"].splitlines():
            m = HUNK.match(ln)
            if m:
                cur = int(m.group(1))
                rows.append(ln)
            elif ln.startswith("-"):
                rows.append(f"{'':>6} {ln}")
            elif cur is not None and not ln.startswith("\\"):
                rows.append(f"{cur:>6} {ln}")
                cur += 1
        parts.append("\n".join(rows))
    text = "\n\n".join(parts)
    return text if len(text) <= limit else text[:limit] + "\n... (the diff is cut here)"


def _same(a, b):
    return " ".join(str(a).split()) == " ".join(str(b).split())


def place(c, files):
    """Check one drafted comment against the diff: (comment with ok, line and start_line fixed where possible)."""
    out = {"path": str(c.get("path") or "").lstrip("./"), "line": int(c.get("line") or 0), "start_line": int(c.get("start_line") or 0),
           "code": str(c.get("code") or ""), "body": str(c.get("body") or "").strip(), "ok": False, "note": ""}
    f = files.get(out["path"])
    if not f:
        out["note"] = "That file is not in this PR's diff."
        return out
    lines = f["lines"]
    if out["line"] not in lines or (out["code"] and not _same(lines[out["line"]], out["code"])):
        hits = [n for n, t in lines.items() if out["code"].strip() and _same(t, out["code"])]
        if not hits:
            out["note"] = "That line is not in this PR's diff."
            return out
        moved = min(hits, key=lambda n: abs(n - out["line"])) - out["line"]
        out["line"] += moved
        if out["start_line"]:
            out["start_line"] += moved
    s = out["start_line"]
    if s and not (s < out["line"] and all(n in lines for n in range(s, out["line"] + 1))):
        out["start_line"] = 0                       # a range must be inside one hunk; fall back to the single line
    out["ok"] = True
    out["snippet"] = [[n, lines[n]] for n in range(out["start_line"] or out["line"], out["line"] + 1) if n in lines][-6:]
    return out


def draft(repo, number):
    """Start the drafting run in the background. The PR must have been reviewed: its session knows the PR."""
    rep = load_report(key_for(repo, "pr", number)) or {}
    if not (rep.get("meta") or {}).get("session_id"):
        raise ValueError(f"Review PR #{number} with Claude first: the line comments are drafted in that review's session.")
    if (jobs.get(job_key(repo, number)) or {}).get("status") in ("queued", "running"):
        raise ValueError("Claude is already drafting the line comments for this PR.")
    job = new_job(job_key(repo, number))
    job.update(kind="pr", number=number)
    threading.Thread(target=_draft_run, args=(repo, number, job), daemon=True).start()


def _draft_run(repo, number, job):
    key = key_for(repo, "pr", number)
    wts = []
    with sem:
        job.update(status="running", started=time.time())
        try:
            log(job, "step", "Reading the diff as GitHub shows it", "Reading the diff")
            head, files = pr_files(repo, number)
            if not any(f["lines"] for f in files.values()):
                raise ValueError("This PR has no text lines to comment on.")
            log(job, "step", "Opening the review session", "Opening the review session")
            start, strip, sid = session_opener(repo, "pr", number, None, wts)
            prompt = PROMPT_INLINE.format(number=number, limit=INLINE_LIMIT, diff=numbered_diff(files))
            log(job, "step", "Asking Claude for comments on lines", "Drafting the comments")
            t0 = time.time()
            try:
                final, out, stderr, timed_out, _sid, bad = _live_report(start(), prompt, INLINE_SCHEMA, job, strip)
            except live.Gone:
                final, out, stderr, timed_out, _sid, bad = _live_report(start(), prompt, INLINE_SCHEMA, job, strip)
            if final:
                record_usage({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "epoch": time.time(), "key": key, "repo": repo, "kind": "pr",
                              "number": number, "mode": "inline-review", "ok": bool(out), "session_id": sid,
                              "cost": final.get("total_cost_usd"), "tokens": _tokens(final), "turns": final.get("num_turns"),
                              "duration_s": round(time.time() - t0), "models": list((final.get("modelUsage") or {}).keys())})
            if timed_out or not out:
                raise RuntimeError("No usable answer came back." + (f" {'; '.join(bad)}" if bad else f" {(stderr or '')[:200]}"))
            log(job, "step", "Checking each comment against the diff", "Checking the lines")
            comments = [place(c, files) for c in out.get("comments", []) if str(c.get("body") or "").strip()]
            save_draft(repo, number, {"head": head, "body": str(out.get("body") or "").strip(), "comments": comments,
                                      "created": time.strftime("%Y-%m-%d %H:%M"), "session_id": sid})
            ok = sum(c["ok"] for c in comments)
            log(job, "step", f"Draft ready: {ok} line comment{'' if ok == 1 else 's'}"
                             + (f", {len(comments) - ok} not on a changed line" if ok < len(comments) else ""), "Draft ready")
            job.update(status="done", finished=time.time())
            notify("review", f"Line comments drafted for PR #{number}", "Check them, then post the review.", repo=repo, pr=number)
        except Exception as e:  # noqa: BLE001
            log(job, "error", f"Stopped: {str(e)[:300]}", "Failed")
            job.update(status="error", error=str(e)[:500])
            for w in wts:
                try:
                    drop_worktree(WORK / repo.replace("/", "__"), repo, w)
                except Exception:  # noqa: BLE001
                    pass


def post(repo, number, body, comments, head):
    """Post one review that requests changes, with its comments on lines. Comments that could not be placed go into the body."""
    from .github_write import github_user        # imported here: github_write is the module for writes, this one only calls it
    body = str(body or "").strip()
    cur, files = pr_files(repo, number)
    if head and cur != head:
        raise ValueError("The PR has new commits since these comments were drafted. Draft them again so the lines match.")
    placed, loose = [], []
    for c in comments or []:
        if not str(c.get("body") or "").strip():
            continue
        p = place(c, files)
        p["body"] = str(c["body"]).strip()[:4000]
        (placed if p["ok"] else loose).append(p)
    if not placed and not body and not loose:
        raise ValueError("Write a review comment or keep at least one line comment.")
    if loose:
        body += ("\n\n" if body else "") + "\n".join(f"- `{c['path']}:{c['line']}`: {c['body']}" for c in loose)
    if not body:
        body = "Requesting changes, see the comments on the lines below."
    payload = {"commit_id": cur, "event": "REQUEST_CHANGES", "body": body[:20000],
               "comments": [{"path": c["path"], "line": c["line"], "side": "RIGHT", "body": c["body"],
                             **({"start_line": c["start_line"], "start_side": "RIGHT"} if c["start_line"] else {})} for c in placed]}
    entry = {"repo": repo, "kind": "pr", "number": number, "action": "request_changes", "body": body[:20000],
             "line_comments": len(placed), "user": github_user()}
    try:
        run(["gh", "api", "-X", "POST", f"repos/{repo}/pulls/{number}/reviews", "--input", "-"], timeout=60, input=json.dumps(payload))
    except Exception as e:  # noqa: BLE001
        audit({**entry, "ok": False, "error": str(e)[:300]})
        raise
    audit({**entry, "ok": True})
    discard_draft(repo, number)
    return {"line_comments": len(placed), "in_body": len(loose)}

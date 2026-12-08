"""The core of the app: analyze an issue, review a PR, continue the conversation, update a report."""
import json
import re
import threading
import time
import uuid
from . import ci
from . import live
from . import structured as sj
from .claude_runner import _claude_cmd, _tokens, stream_claude
from .config import ALLOWED_TOOLS, BUDGET, DATA, DISALLOWED_TOOLS, GATE_LIMIT, MODEL, TIMEOUT, WORK
from .feedback import feedback_for_prompt, pr_feedback
from .gate import gate_text
from .github_read import issue_context, item_state, label_help, pr_gate, related_for_issue
from .gitrepo import (_git, add_worktree, default_branch, drop_worktree, ensure_clone, ensure_session_dir, freshness, run_dirs, saved_dirs,
                      session_extra_dirs, sync_session_checkout)
from .branch import CLOSING_COMMENT, conflict_comment, diff_nature, nature_text, rebase_onto, rebase_text
from .policy import derive_priority, enforce_conflict, enforce_feedback, enforce_gate, enforce_meaningful
from .prompts import PREFACE_SAME, PROMPT_CHAT, PROMPT_ISSUE, PROMPT_PR, PROMPT_REFRESH
from .schemas import ISSUE_SCHEMA, PR_SCHEMA
from .shell import run
from .state import log, new_job, sem
from .store import VERDICT_LABEL, append_chat, key_for, load_report, notify, record_usage, report_path


# An issue analysis must not look at pull requests: these refuse fetching or checking out a PR's branch.
ISSUE_NO_PR = ",Bash(git fetch *pull*),Bash(git checkout *pull*),Bash(git switch *pull*),Bash(git worktree *pull*)"


def session_opener(repo, kind, number, ts, wts):
    """The analysis's own Claude session, as (start, strip, sid). start() returns the open session, reopening it when needed;
    the worktrees it adds are collected in `wts` until the session owns them."""
    key = key_for(repo, kind, number)
    dest, sid, meta = ensure_session_dir(repo, kind, number, ts)
    name = live.session_name(kind, number, meta, load_report(key, ts))
    clone = WORK / repo.replace("/", "__")

    def start():
        """A new session needs the checkout brought up to date and, for a PR, its extra folders."""
        s = live.get(sid)
        if s:
            return s
        sync_session_checkout(repo, kind, number, ts)
        extra = []
        if kind == "pr":
            for d in session_extra_dirs(repo, number, dest, ts):
                wts.append(d)
                extra += ["--add-dir", str(d)]
        dirs = list(wts)
        wts.clear()               # they belong to the open session now and are removed when it closes
        return live.ensure(sid, _claude_cmd(sid, extra), dest, name, repo, kind, number,
                           on_close=lambda: [drop_worktree(clone, repo, w) for w in dirs])
    return start, [(str(dest) + "/", "")], sid


def chat_run(repo, kind, number, message, ts=None):
    """One chat turn in the analysis's own Claude session, with live progress in a job."""
    key = key_for(repo, kind, number)
    job = new_job(key + "__chat")
    job.update(kind=kind, number=number, chat=True)
    job["_dirs"] = wts = []
    with sem:
        job.update(status="running", started=time.time())
        log(job, "step", "Reopening the session", "Reopening the session")
        try:
            start, strip, sid = session_opener(repo, kind, number, ts, wts)
            if live.get(sid):
                log(job, "step", "Session is open, sending your message", "Thinking")

            append_chat(key, {"role": "user", "text": message, "sid": sid})
            log(job, "step", "Sending your message", "Thinking")
            t0 = time.time()
            prompt = PROMPT_CHAT.format(message=message)
            try:
                final, _, stderr, timed_out, _sid = live.turn(start(), prompt, job, strip)
            except live.Gone:             # the process had ended in between: reopen the session once and send again
                log(job, "step", "Reopening the session")
                final, _, stderr, timed_out, _sid = live.turn(start(), prompt, job, strip)
            text = ((final or {}).get("result") or "").strip()
            if final:
                record_usage({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "epoch": time.time(), "key": key, "repo": repo,
                              "kind": kind, "number": number, "mode": "chat", "ok": bool(text), "session_id": sid,
                              "cost": final.get("total_cost_usd"), "tokens": _tokens(final), "turns": final.get("num_turns"),
                              "duration_s": round(time.time() - t0), "models": list((final.get("modelUsage") or {}).keys())})
            if timed_out or not text:
                raise RuntimeError(f"No reply. {(stderr or '')[:300]}")
            append_chat(key, {"role": "assistant", "text": text, "sid": sid, "cost": (final or {}).get("total_cost_usd"),
                              "turns": (final or {}).get("num_turns"), "seconds": round(time.time() - t0),
                              "actions": sum(1 for e in job["events"] if e["kind"] in ("run", "read", "search", "write"))})
            job.update(status="done", finished=time.time())
            notify("chat", f"Claude replied on {'PR' if kind == 'pr' else 'issue'} #{number}", text, repo=repo,
                   issue=number if kind == "issue" else None, pr=number if kind == "pr" else None)
        except Exception as e:  # noqa: BLE001
            log(job, "error", f"Stopped: {str(e)[:300]}", "Failed")
            append_chat(key, {"role": "error", "text": str(e)[:400]})
            notify("chat", f"The chat on {'PR' if kind == 'pr' else 'issue'} #{number} stopped", str(e), "error", repo=repo,
                   issue=number if kind == "issue" else None, pr=number if kind == "pr" else None)
            for w in wts:
                try:
                    drop_worktree(WORK / repo.replace("/", "__"), repo, w)
                except Exception:  # noqa: BLE001
                    pass
            job.update(status="error", error=str(e)[:800])


def current_facts(repo, kind, number, meta, prev_report):
    lines = []
    try:
        if kind == "issue":
            lines.append(f"- The issue is {item_state(repo, 'issue', number)}")   # no PRs: an issue is judged on its own
        else:
            info = json.loads(run(["gh", "pr", "view", str(number), "-R", repo, "--json", "state,headRefOid"], timeout=60).stdout)
            lines.append(f"- The PR is {info['state']}; its head is {info['headRefOid'][:9]} (you reviewed {str(meta.get('head_sha'))[:9]})")
            fb = pr_feedback(repo, number)
            lines.append(f"- Review feedback now: decision {fb['decision']}, {fb['counts']['reviews']} reviews, "
                         f"{fb['counts']['open_threads']} open threads, {fb['counts']['comments']} comments")
        fr = freshness(repo, {"meta": meta, "report": prev_report})
        if fr:
            lines.append(f"- The default branch moved {fr['commits_since']} commits since your report"
                         + (f"; these touched the files you pointed to: {', '.join(c['sha'] + ' ' + c['subject'] for c in fr['touching'])}"
                            if fr["touching"] else ""))
    except Exception:  # noqa: BLE001
        pass
    return "\n".join(lines) or "- (none)"


def refresh_report(repo, kind, number, ts=None):
    """Ask the same session to rewrite its structured report after the conversation, and save it as a new run."""
    key = key_for(repo, kind, number)
    job = new_job(key)
    job.update(kind=kind, number=number)
    job["_dirs"] = wts = []
    with sem:
        job.update(status="running", started=time.time())
        log(job, "step", "Reopening the session", "Reopening the session")
        try:
            dest, sid, meta0 = ensure_session_dir(repo, kind, number, ts)
            log(job, "step", "Syncing the clone and checking what changed on GitHub")
            sync_session_checkout(repo, kind, number, ts)
            live.close(sid, "replaced")
            prev = load_report(key, ts) or {}
            facts = current_facts(repo, kind, number, meta0, prev.get("report"))
            extra = []
            if kind == "pr":
                for d in session_extra_dirs(repo, number, dest, ts):
                    wts.append(d)
                    extra += ["--add-dir", str(d)]
            log(job, "step", "Asking Claude to update the report", "Updating the report")
            t0 = time.time()
            final, structured, stderr, timed_out, _sid = stream_claude(
                _claude_cmd(sid, extra, PR_SCHEMA if kind == "pr" else ISSUE_SCHEMA), dest, PROMPT_REFRESH.format(facts=facts), job,
                [(str(dest) + "/", "")])
            report = (final or {}).get("structured_output") or structured
            if timed_out or not report:
                raise RuntimeError(f"No report came back. {((final or {}).get('result') or stderr or '')[:300]}")
            rel = []
            if kind == "issue":
                try:
                    rel = related_for_issue(repo, number)
                except Exception:  # noqa: BLE001
                    rel = []
            enforce_gate(kind, report, meta0.get("gate"), rel, job)
            if kind == "issue":
                derive_priority(report)
            if kind == "pr":
                try:
                    enforce_feedback(report, pr_feedback(repo, number), job)
                except Exception:  # noqa: BLE001
                    pass
            tokens = _tokens(final)
            if final:
                record_usage({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "epoch": time.time(), "key": key, "repo": repo,
                              "kind": kind, "number": number, "mode": "refresh", "ok": True, "session_id": sid,
                              "cost": final.get("total_cost_usd"), "tokens": tokens, "turns": final.get("num_turns"),
                              "duration_s": round(time.time() - t0), "models": list((final.get("modelUsage") or {}).keys())})
            log(job, "step", "Report updated", "Done")
            report_path(key).write_text(json.dumps({
                "report": report, "log": job["events"][-300:],
                "meta": {**meta0, "analyzed_at": time.strftime("%Y-%m-%d %H:%M:%S"), "duration_s": round(time.time() - t0),
                         "cost_usd": final.get("total_cost_usd"), "tokens": tokens, "turns": final.get("num_turns"),
                         "session_id": sid, "mode": "refresh",
                         "main_sha": _git(dest, "rev-parse", "HEAD", check=False) if meta0.get("cwd_ref", "origin/HEAD") == "origin/HEAD" else meta0.get("main_sha")}},
                indent=1))
            hist = DATA / "history" / key
            hist.mkdir(parents=True, exist_ok=True)
            (hist / f"{int(time.time())}.json").write_text(report_path(key).read_text())
            for w in wts:
                drop_worktree(WORK / repo.replace("/", "__"), repo, w)
            wts.clear()
            job.update(status="done", finished=time.time())
            notify("refresh", f"Report updated for {'PR' if kind == 'pr' else 'issue'} #{number}: {VERDICT_LABEL.get(report.get('verdict'), '')}",
                   report.get("verdict_reason", ""), repo=repo, issue=number if kind == "issue" else None,
                   pr=number if kind == "pr" else None)
        except Exception as e:  # noqa: BLE001
            log(job, "error", f"Stopped: {str(e)[:300]}", "Failed")
            notify("refresh", f"Updating the report of {'PR' if kind == 'pr' else 'issue'} #{number} failed", str(e), "error",
                   repo=repo, issue=number if kind == "issue" else None, pr=number if kind == "pr" else None)
            for w in wts:
                try:
                    drop_worktree(WORK / repo.replace("/", "__"), repo, w)
                except Exception:  # noqa: BLE001
                    pass
            job.update(status="error", error=str(e)[:800])


def _check_ci(repo, number):
    try:
        ci.check(repo, number, allow_approve=True)
    except Exception:  # noqa: BLE001
        pass


def _live_report(s, prompt, schema, job, strip):
    """Ask an open session for a report. The schema is in the prompt, not on the command line, so the reply is checked here
    and a reply that does not match goes back to the same session once. Returns (final, report, stderr, timed_out, sid, problems)."""
    final, _, stderr, timed_out, sid = live.turn(s, prompt + sj.ask(schema), job, strip)
    bad = []
    for attempt in range(2):
        if timed_out:
            return final, None, stderr, True, sid, bad
        report = sj.extract(((final or {}).get("result") or ""), schema)
        bad = sj.problems(report, schema) if report else ["no JSON object in the reply"]
        if not bad:
            return final, report, stderr, False, sid, []
        if attempt == 0:
            log(job, "step", "The report did not match the format, asking again", "Writing the report")
            final, _, stderr, timed_out, sid = live.turn(
                s, "Your reply did not match the schema: " + "; ".join(bad) + ". Reply again with ONLY the corrected JSON object.", job, strip)
    return final, None, stderr, False, sid, bad


def analyze(repo, kind, number, sid_resume=None, parent=None):
    key = key_for(repo, kind, number)
    mode = "resume" if sid_resume else "new"
    reuse = bool(kind == "pr" and sid_resume and live.get(sid_resume))   # the issue's Claude session is still open: ask it directly
    job = new_job(key)
    job.update(kind=kind, number=number, issue=parent)
    clone, wts, live_sid_holder = None, [], []
    job["_dirs"] = wts

    def cleanup():
        while wts:
            try:
                drop_worktree(clone, repo, wts.pop())
            except Exception:  # noqa: BLE001
                pass

    with sem:
        job.update(status="running", started=time.time())
        log(job, "step", "Session started", "Preparing the repository")
        try:
            log(job, "step", f"Updating the local clone of {repo}")
            clone = ensure_clone(repo)
            main_sha = _git(clone, "rev-parse", f"origin/{default_branch(clone)}", check=False)
            wt_dir = WORK / "wt"
            wt_dir.mkdir(exist_ok=True)
            head_dir, base_dir = run_dirs(key)           # this run's own folders: closing another session never removes them
            strip = [(str(head_dir) + "/", ""), (str(base_dir) + "/", "base/")]
            cwd, cwd_ref = head_dir, "origin/HEAD"
            gate, rel_full, fb, rebase, nature = None, [], None, None, None
            if kind == "pr":
                meta = json.loads(run(["gh", "pr", "view", str(number), "-R", repo, "--json",
                                       "title,body,author,baseRefName,headRefOid,files,additions,deletions,labels,"
                                       "reviewDecision,comments,isDraft,mergeable"], timeout=120).stdout)
                diff = run(["gh", "pr", "diff", str(number), "-R", repo], check=False, timeout=120).stdout[:60000]
                log(job, "step", f"Fetching the branch of PR #{number} and the base branch")
                run(["git", "fetch", "origin", f"+pull/{number}/head:refs/triage/pr-{number}"], cwd=clone, timeout=300)
                add_worktree(clone, repo, head_dir, f"refs/triage/pr-{number}")
                wts.append(head_dir)
                add_worktree(clone, repo, base_dir, f"origin/{meta['baseRefName']}")
                wts.append(base_dir)
                base_ref = f"origin/{meta['baseRefName']}"
                try:
                    log(job, "step", f"Rebasing the PR onto the latest {base_ref} (locally, nothing is pushed)")
                    rebase = rebase_onto(head_dir, base_ref)
                    if rebase["status"] in ("up_to_date", "rebased"):
                        diff = run(["git", "diff", f"{base_ref}...HEAD"], cwd=head_dir, check=False, timeout=120).stdout[:60000] or diff
                    log(job, "step", {"up_to_date": f"Already up to date with {base_ref}",
                                      "rebased": f"Rebased onto {base_ref} ({rebase['base_sha']}), {rebase['behind']} commits newer",
                                      "conflict": f"Merge conflict with {base_ref} in {len(rebase.get('files', []))} files",
                                      "error": "Could not rebase; reviewing the PR as submitted"}[rebase["status"]])
                except Exception:  # noqa: BLE001
                    rebase = None
                nature = diff_nature(diff)
                if rebase and rebase["status"] == "conflict":
                    rebase["comment"] = conflict_comment((meta.get("author") or {}).get("login", "there"), rebase["base"], rebase["files"])
                meta["comments"] = [{"author": (c.get("author") or {}).get("login"), "body": c.get("body", "")[:1500]}
                                    for c in meta.get("comments", [])[-10:]]
                if reuse:
                    live.hold(sid_resume)           # not idle while the checkouts are prepared
                    log(job, "step", f"Using the open session of issue #{parent}", "No need to start Claude again")
                    extra, preface, head_note = [], PREFACE_SAME.format(issue=parent), "(the PR branch; use absolute paths)"
                elif sid_resume:
                    issue_head = saved_dirs(repo, "issue", parent)[0]   # the issue session resumes in its own folder
                    log(job, "step", f"Reopening the session of issue #{parent}")
                    add_worktree(clone, repo, issue_head, "origin/HEAD")
                    wts.append(issue_head)
                    strip.append((str(issue_head) + "/", "issue/"))
                    cwd = issue_head
                    extra = ["--resume", sid_resume, "--add-dir", str(head_dir), "--add-dir", str(base_dir)]
                    preface, head_note = PREFACE_SAME.format(issue=parent), "(the PR branch; use absolute paths)"
                else:
                    extra, preface, head_note = ["--add-dir", str(base_dir)], "", "(your cwd, the PR branch)"
                    cwd_ref = f"refs/triage/pr-{number}"
                gate = pr_gate(repo, number)
                log(job, "step", f"Size gate: {gate['changed']} changed lines outside tests and docs, "
                                 f"{'passes' if gate['passes'] else 'FAILS'} (limit {gate['limit']})")
                try:
                    fb = pr_feedback(repo, number)
                    log(job, "step", f"Loaded the existing review feedback: {fb['counts']['reviews']} reviews, "
                                     f"{fb['counts']['open_threads']} open threads, {fb['counts']['comments']} comments")
                except Exception:  # noqa: BLE001
                    fb = None
                log(job, "step", "Collecting the linked issue and its failing test")
                ctx = issue_context(repo, number, parent)
                prompt = PROMPT_PR.format(repo=repo, number=number, head=head_dir, base=base_dir, preface=preface,
                                          head_note=head_note, meta=json.dumps(meta, indent=1)[:20000], diff=diff,
                                          gate="Size gate (computed by the app, not by you): " + gate_text(gate), feedback=feedback_for_prompt(fb),
                                          labels=label_help(repo), rebase=rebase_text(rebase, meta["baseRefName"]),
                                          trivial_hint=nature_text(nature),
                                          issue=json.dumps(ctx, indent=1)[:12000] if ctx else "No linked issue was found.")
                parent = (ctx or {}).get("issue_number") or parent
                job["issue"] = parent
                sha, schema = meta.get("headRefOid"), PR_SCHEMA
            else:
                meta = json.loads(run(["gh", "issue", "view", str(number), "-R", repo, "--json",
                                       "title,body,author,labels,comments"], timeout=120).stdout)
                meta["comments"] = [{"author": (c.get("author") or {}).get("login"), "body": c.get("body", "")[:1500]}
                                    for c in meta.get("comments", [])[:15]]
                log(job, "step", "Collecting similar issues")
                try:
                    rel_full = related_for_issue(repo, number)   # for the app (the Related PRs tab), never shown to Claude:
                except Exception:  # noqa: BLE001              # the issue is analyzed on its own, PRs are reviewed separately
                    rel_full = []
                try:
                    words = " ".join(re.findall(r"[A-Za-z_]{4,}", meta["title"])[:8])
                    sim = json.loads(run(["gh", "issue", "list", "-R", repo, "--state", "all", "--search", words,
                                          "--limit", "8", "--json", "number,title,state"], timeout=60).stdout)
                    meta["possibly_similar"] = [x for x in sim if x["number"] != number]
                except Exception:  # noqa: BLE001
                    meta["possibly_similar"] = []
                log(job, "step", "Checking out the default branch")
                add_worktree(clone, repo, head_dir, "origin/HEAD")
                wts.append(head_dir)
                prompt = PROMPT_ISSUE.format(repo=repo, number=number, head=head_dir, limit=GATE_LIMIT, labels=label_help(repo),
                                             meta=json.dumps(meta, indent=1)[:20000])
                sha, extra, schema = None, [], ISSUE_SCHEMA

            if reuse and not live.get(sid_resume):
                reuse = False                       # it closed while we were preparing: resume it the usual way
                issue_head = saved_dirs(repo, "issue", parent)[0]
                add_worktree(clone, repo, issue_head, "origin/HEAD")
                wts.append(issue_head)
                strip.append((str(issue_head) + "/", "issue/"))
                cwd = issue_head
                extra = ["--resume", sid_resume, "--add-dir", str(head_dir), "--add-dir", str(base_dir)]
            if sid_resume and not reuse:
                live.close(sid_resume, "replaced")    # two processes must never share one session
            cmd = ["claude", "-p", "--output-format", "stream-json", "--verbose", "--json-schema", json.dumps(schema),
                   "--allowedTools", ALLOWED_TOOLS, "--disallowedTools", DISALLOWED_TOOLS + (ISSUE_NO_PR if kind == "issue" else ""),
                   "--max-budget-usd", str(BUDGET)] + extra
            if MODEL:
                cmd += ["--model", MODEL]
            log(job, "step", "Asking the open session" if reuse else "Continuing the issue's session" if sid_resume else "Starting a new Claude session",
                "Reading the issue" if kind == "issue" else "Reading the diff")
            t0 = time.time()
            if reuse or kind == "issue":
                # Kept open afterwards: the next step (a chat, or the review of a PR) goes to this same process.
                if reuse:
                    sid, s = sid_resume, live.get(sid_resume)
                    if s is None:
                        raise RuntimeError("The issue's session closed just now. Try again.")
                else:
                    sid = str(uuid.uuid4())
                    i = cmd.index("--json-schema")
                    base = cmd[:i] + cmd[i + 2:]       # no schema flag: it cannot change between turns of one session
                    live_sid_holder.append(sid)
                    s = live.ensure(sid, base + ["--session-id", sid, "--add-dir", str(wt_dir)], cwd,
                                    live.session_name(kind, number, {"title": meta.get("title")}, None), repo, kind, number)
                held = list(wts) if kind == "issue" or reuse else []
                if held:
                    wts.clear()             # they belong to the open session now and are removed when it closes
                    live.add_cleanup(sid, lambda: [drop_worktree(clone, repo, w) for w in held])
                try:
                    final, report, stderr, timed_out, sid, bad = _live_report(s, prompt, schema, job, strip)
                except live.Gone:
                    raise RuntimeError("The Claude session ended before it answered. Try again.")
                if timed_out:
                    raise RuntimeError(f"Timed out after {TIMEOUT // 60} min")
                if final and report is None:
                    raise RuntimeError("The report did not match the format: " + "; ".join(bad))
                if final:                       # a session keeps one running total: count only this turn
                    total = final.get("total_cost_usd") or 0
                    final = {**final, "total_cost_usd": max(0, total - getattr(s, "cost_mark", 0))}
                    s.cost_mark = total
            else:
                final, structured, stderr, timed_out, sid = stream_claude(cmd, cwd, prompt, job, strip)
                if timed_out:
                    raise RuntimeError(f"Timed out after {TIMEOUT // 60} min")
                report = (final or {}).get("structured_output") or structured
                if report is None and isinstance((final or {}).get("result"), str):
                    m = re.search(r"\{.*\}", final["result"], re.S)
                    report = json.loads(m.group(0)) if m else None
            enforce_gate(kind, report, gate, rel_full, job)
            if kind == "issue":
                derive_priority(report)
            if kind == "pr":
                enforce_feedback(report, fb, job)
                enforce_conflict(report, rebase, job)
                enforce_meaningful(report, nature, job, CLOSING_COMMENT)
                if rebase and rebase["status"] == "conflict" and report and "conflict" not in (report.get("review_comment") or "").lower():
                    report["review_comment"] = ((report.get("review_comment") or "").rstrip() + "\n\n" + rebase["comment"]).strip()
            u = (final or {}).get("usage") or {}
            tokens = {"input": u.get("input_tokens", 0), "output": u.get("output_tokens", 0),
                      "cache_read": u.get("cache_read_input_tokens", 0), "cache_creation": u.get("cache_creation_input_tokens", 0)}
            sid = (final or {}).get("session_id") or sid
            if final:
                record_usage({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "epoch": time.time(), "key": key, "repo": repo,
                              "kind": kind, "number": number, "mode": mode, "ok": bool(report), "session_id": sid,
                              "cost": final.get("total_cost_usd"), "tokens": tokens, "turns": final.get("num_turns"),
                              "duration_s": round(time.time() - t0), "models": list((final.get("modelUsage") or {}).keys())})
            if not report:
                raise RuntimeError(f"No structured report returned. {((final or {}).get('result') or stderr or '')[:400]}")
            log(job, "step", "Report ready", "Done")
            report_path(key).write_text(json.dumps({
                "report": report,
                "log": job["events"][-300:],
                "meta": {"repo": repo, "kind": kind, "number": number, "head_sha": sha, "title": str((meta or {}).get("title") or "")[:200],
                         "analyzed_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                         "duration_s": round(time.time() - t0),
                         "cost_usd": (final or {}).get("total_cost_usd"), "tokens": tokens,
                         "turns": (final or {}).get("num_turns"), "session_id": sid, "mode": mode,
                         "parent_issue": parent, "cwd": str(cwd), "cwd_ref": cwd_ref, "gate": gate, "rebase": rebase, "nature": nature,
                         "main_sha": main_sha, "related_states": {p["number"]: p["state"] for p in rel_full},
                         "dirs": {"head": str(head_dir), "base": str(base_dir)}},
            }, indent=1))
            hist = DATA / "history" / key
            hist.mkdir(parents=True, exist_ok=True)
            (hist / f"{int(time.time())}.json").write_text(report_path(key).read_text())
            cleanup()
            job.update(status="done", finished=time.time())
            if kind == "pr":  # look at CI right away, and approve held workflows if the maintainer allowed that
                threading.Thread(target=_check_ci, args=(repo, number), daemon=True).start()
            label = VERDICT_LABEL.get(report.get("verdict"), "")
            notify("analysis", f"{'PR' if kind == 'pr' else 'Issue'} #{number} {'reviewed' if kind == 'pr' else 'analyzed'}: {label}",
                   report.get("verdict_reason") or report.get("tldr", ""), repo=repo,
                   issue=number if kind == "issue" else parent, pr=number if kind == "pr" else None)
        except Exception as e:  # noqa: BLE001
            log(job, "error", f"Stopped: {str(e)[:300]}", "Failed")
            if reuse and sid_resume:
                live.hold(sid_resume, False)
            if kind == "issue" and live_sid_holder:
                live.close(live_sid_holder[0], "error")
            cleanup()
            job.update(status="error", error=str(e)[:800])
            notify("analysis", f"{'Review of PR' if kind == 'pr' else 'Analysis of issue'} #{number} failed", str(e), "error",
                   repo=repo, issue=number if kind == "issue" else parent, pr=number if kind == "pr" else None)
        finally:
            cleanup()

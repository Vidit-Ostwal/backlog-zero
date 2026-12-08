"""The HTTP server: serves the UI and the JSON API."""
import json
import mimetypes
import re
import shutil
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
from .analysis import analyze, chat_run, refresh_report
from .config import (ACCEPT_OUTSIDE_REQUESTS, APPROVE_CI, APP_NAME, APP_TAGLINE, BUDGET, DEFAULT_REPO, GATE_LIMIT, HOST, PAGE_SIZE, PARALLEL, PORT, PROJECT_NAME, REPO_RE, REQUIRED_TOOLS, ROOT,
                     SUGGEST_LABELS)
from .feedback import pr_feedback
from .github_read import auth_status, get_issue, list_items, pending_workflows, pr_branch_info, pr_gate, pr_since, pr_states, related_for_issue
from .github_write import add_labels, approve_workflows, close_issue, close_pr, merge_pr, review_pr, update_pr_branch
from . import ci, inline_review, live, rules, setup
from .gitrepo import checkout_info, freshness, resume_in_terminal, storage_report, sweep, sweeper, sync_repo, sync_status
from .state import jobs
from .stats import stats, usage_summary
from .store import planner_list, planner_set, actions_list, auto_ci_enabled, set_auto_ci, events_list, history_list, key_for, load_chat, load_report, notify


STATIC_DIR = ROOT / "static"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def local_only(self):
        """Setup routes start a GitHub sign-in, so only a page served from this machine may call them."""
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        origin = self.headers.get("Origin")
        ok = host in ("127.0.0.1", "localhost", "::1") and (not origin or urlparse(origin).hostname in ("127.0.0.1", "localhost", "::1"))
        if not ok:
            self.send_json({"error": "Setup is only available from this machine."}, 403)
        return ok

    def params(self):
        q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
        repo = q.get("repo", DEFAULT_REPO)
        if not REPO_RE.match(repo):
            raise ValueError("bad repo")
        kind = q.get("kind", "pr")
        if kind not in ("pr", "issue"):
            raise ValueError("bad kind")
        return repo, kind, q

    def do_GET(self):
        path = urlparse(self.path).path
        try:
            if path == "/" or path.startswith("/static/"):
                rel = "index.html" if path == "/" else path[len("/static/"):]
                f = (STATIC_DIR / rel).resolve()
                if STATIC_DIR.resolve() not in f.parents or not f.is_file():
                    return self.send_json({"error": "not found"}, 404)
                body = f.read_bytes()
                kind = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
                self.send_response(200)
                self.send_header("Content-Type", kind + ("; charset=utf-8" if kind.startswith("text/") or kind.endswith("javascript") else ""))
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.wfile.write(body)
            elif path == "/api/config":
                self.send_json({"app_name": APP_NAME, "app_tagline": APP_TAGLINE, "default_repo": DEFAULT_REPO, "parallel": PARALLEL, "budget": BUDGET, "project_name": PROJECT_NAME,
                                "gate_limit": GATE_LIMIT, "approve_ci": APPROVE_CI, "suggest_labels": SUGGEST_LABELS, "page_size": PAGE_SIZE})
            elif path == "/api/setup/status":
                if self.local_only():
                    self.send_json(setup.status())
            elif path == "/api/setup/repos":
                if self.local_only():
                    self.send_json({"repos": setup.list_repos()})
            elif path == "/api/setup/check-repo":
                if self.local_only():
                    q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
                    try:
                        self.send_json(setup.check_repo(q.get("repo", "")))
                    except ValueError as e:
                        self.send_json({"error": str(e)}, 400)
            elif path == "/api/auth":
                self.send_json(auth_status())
            elif path == "/api/list":
                repo, kind, q = self.params()
                self.send_json(list_items(repo, kind, q.get("after") or None, q.get("q", ""), q.get("sort", "created"),
                                          q.get("draft", ""), q.get("ci", ""), q.get("review", ""), q.get("linked", ""),
                                          min(50, max(1, int(q.get("size") or PAGE_SIZE)))))
            elif path == "/api/jobs":
                def _issue_of(k, v):
                    if v.get("kind") != "pr" or v.get("issue"):
                        return v.get("issue")
                    m = re.match(r"^(.+?__.+?)__pr(\d+)", k)
                    rep = load_report(f"{m.group(1)}__pr{m.group(2)}") if m else None
                    return ((rep or {}).get("meta") or {}).get("parent_issue")
                self.send_json({k: {kk: v[kk] for kk in v if kk != "events" and not kk.startswith("_")}
                                | {"last": (v["events"][-1]["text"] if v["events"] else ""), "issue": _issue_of(k, v)}
                                for k, v in list(jobs.items())})
            elif path == "/api/gate":
                repo, kind, q = self.params()
                self.send_json(pr_gate(repo, int(q["number"])))
            elif path == "/api/sync-status":
                repo, kind, q = self.params()
                self.send_json(sync_status(repo))
            elif path == "/api/chat":
                repo, kind, q = self.params()
                key = key_for(repo, kind, int(q["number"]))
                self.send_json({"messages": load_chat(key), "status": (jobs.get(key + "__chat") or {}).get("status")})
            elif path == "/api/events":
                q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
                self.send_json(events_list(int(q.get("after", 0)), min(int(q.get("limit", 50)), 200)))
            elif path == "/api/stats":
                q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
                self.send_json(stats(max(0, min(int(q.get("days", 0)), 3650)), q.get("outcomes", "1") == "1"))
            elif path == "/api/pr-states":
                repo, kind, q = self.params()
                self.send_json(pr_states(repo, [x for x in q.get("numbers", "").split(",") if x.isdigit()]))
            elif path == "/api/pr-branch":
                repo, kind, q = self.params()
                self.send_json(pr_branch_info(repo, int(q["number"])))
            elif path == "/api/issue-related":
                repo, kind, q = self.params()
                self.send_json(related_for_issue(repo, int(q["number"])))
            elif path == "/api/pr-feedback":
                repo, kind, q = self.params()
                self.send_json(pr_feedback(repo, int(q["number"])))
            elif path == "/api/pr-since":
                repo, kind, q = self.params()
                self.send_json(pr_since(repo, int(q["number"]), q.get("since", "")))
            elif path == "/api/pr-ci":
                repo, kind, q = self.params()
                self.send_json(ci.check(repo, int(q["number"])))
            elif path == "/api/ci-auto":
                repo, kind, q = self.params()
                self.send_json({"enabled": auto_ci_enabled(repo)})
            elif path == "/api/workflows":
                repo, kind, q = self.params()
                self.send_json(pending_workflows(repo, int(q["number"])))
            elif path == "/api/planner":
                repo, kind, q = self.params()
                self.send_json({"entries": planner_list(repo)})
            elif path == "/api/sessions":
                self.send_json(live.snapshot())
            elif path == "/api/rules":
                self.send_json(rules.list_rules())
            elif path == "/api/rules-draft":
                repo, kind, q = self.params()
                key = key_for(repo, kind, int(q["number"]))
                st = {n: (jobs.get(key + n) or {}).get("status") for n in ("__rules", "__rulesrev")}
                self.send_json({"draft": rules.load_draft(key), "running": "running" in st.values() or "queued" in st.values()})
            elif path == "/api/actions":
                repo, kind, q = self.params()
                self.send_json(actions_list(repo))
            elif path == "/api/storage":
                self.send_json(storage_report())
            elif path == "/api/usage":
                q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
                self.send_json(usage_summary(max(0, int(q.get("offset", 0))), min(50, max(1, int(q.get("limit", 15))))))
            elif path == "/api/issue":
                repo, kind, q = self.params()
                self.send_json(get_issue(repo, int(q["number"])))
            elif path == "/api/inline-review":
                repo, kind, q = self.params()
                self.send_json(inline_review.status(repo, int(q["number"])))
            elif path == "/api/job":
                q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
                j = jobs.get(q.get("key", ""))
                since = int(q.get("since", 0))
                self.send_json({"status": (j or {}).get("status"), "phase": (j or {}).get("phase"),
                                "started": (j or {}).get("started"),
                                "events": [e for e in (j or {}).get("events", []) if e["i"] > since]})
            elif path == "/api/report":
                repo, kind, q = self.params()
                rep = load_report(key_for(repo, kind, int(q["number"])), q.get("ts")) or {}
                if rep:
                    try:
                        rep["freshness"] = freshness(repo, rep)
                    except Exception:  # noqa: BLE001
                        rep["freshness"] = None
                self.send_json(rep)
            elif path == "/api/checkout":
                repo, kind, q = self.params()
                self.send_json(checkout_info(repo, kind, int(q["number"]), q.get("ts")))
            elif path == "/api/history":
                repo, kind, q = self.params()
                self.send_json(history_list(key_for(repo, kind, int(q["number"]))))
            else:
                self.send_json({"error": "not found"}, 404)
        except Exception as e:  # noqa: BLE001
            self.send_json({"error": str(e)[:500]}, 500)

    def do_POST(self):
        try:
            route = urlparse(self.path).path
            if route.startswith("/api/setup/"):
                if not self.local_only():
                    return
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                try:
                    if route == "/api/setup/gh-login":
                        return self.send_json(setup.start_gh_login())
                    if route == "/api/setup/gh-login-cancel":
                        setup.cancel_gh_login()
                        return self.send_json({"ok": True})
                    if route == "/api/setup/complete":
                        return self.send_json(setup.complete(str(b.get("repo") or "")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                return self.send_json({"error": "not found"}, 404)
            if route == "/api/resume":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or b.get("kind") not in ("pr", "issue"):
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    return self.send_json(resume_in_terminal(b["repo"], b["kind"], int(b["number"]), str(b.get("ts") or ""),
                                                             bool(b.get("update"))))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            if route in ("/api/chat", "/api/refresh"):
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                repo, kind, number = b.get("repo", ""), b.get("kind", ""), int(b.get("number", 0))
                if not REPO_RE.match(repo) or kind not in ("pr", "issue") or number <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                key = key_for(repo, kind, number)
                if any((jobs.get(k) or {}).get("status") in ("queued", "running") for k in (key, key + "__chat")):
                    return self.send_json({"error": "Claude is already working on this item. Wait for it to finish."}, 400)
                rep = load_report(key, str(b.get("ts") or ""))
                if not ((rep or {}).get("meta") or {}).get("session_id"):
                    return self.send_json({"error": "This analysis has no saved session. Analyze it again first."}, 400)
                if route == "/api/chat":
                    msg = str(b.get("message") or "").strip()[:8000]
                    if not msg:
                        return self.send_json({"error": "Write a message first."}, 400)
                    threading.Thread(target=chat_run, args=(repo, kind, number, msg, str(b.get("ts") or "")), daemon=True).start()
                else:
                    threading.Thread(target=refresh_report, args=(repo, kind, number, str(b.get("ts") or "")), daemon=True).start()
                return self.send_json({"status": "queued"})
            if route == "/api/sessions/close":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                return self.send_json({"closed": live.close(str(b.get("sid") or ""), "user")})
            if route.startswith("/api/rules/"):
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                try:
                    if route == "/api/rules/remove":
                        idx = b.get("index")
                        if b.get("target") not in ("issue", "pr"):
                            return self.send_json({"error": "Say which prompt the rule is in: issue or pr."}, 400)
                        if isinstance(idx, bool) or not isinstance(idx, int):
                            return self.send_json({"error": "Say which rule to remove by its position in the list."}, 400)
                        rules.remove_rule(b["target"], idx)
                        return self.send_json(rules.list_rules())
                    if not REPO_RE.match(str(b.get("repo", ""))):
                        return self.send_json({"error": "Pick a repository as owner/name first."}, 400)
                    if b.get("kind") not in ("pr", "issue"):
                        return self.send_json({"error": "Say whether this is an issue or a PR."}, 400)
                    if int(b.get("number", 0)) <= 0:
                        return self.send_json({"error": "Give the issue or PR number."}, 400)
                    repo, kind, number = b["repo"], b["kind"], int(b["number"])
                    if route == "/api/rules/suggest":
                        rules.suggest_rules(repo, kind, number, str(b.get("ts") or ""))
                    elif route == "/api/rules/review":
                        rules.review_rules(repo, kind, number, b.get("items") or [])
                    elif route == "/api/rules/apply":
                        n = rules.apply_rules(b.get("items") or [])
                        rules.discard_draft(key_for(repo, kind, number))
                        notify("rules", f"Added {n} prompt rule{'s' if n != 1 else ''}", "They apply from the next run.", repo=repo)
                        return self.send_json({"changed": n, "rules": rules.list_rules()})
                    elif route == "/api/rules/discard":
                        rules.discard_draft(key_for(repo, kind, number))
                    else:
                        return self.send_json({"error": "That rules action does not exist."}, 404)
                    return self.send_json({"ok": True})
                except (TypeError, ValueError) as e:
                    return self.send_json({"error": str(e)}, 400)
            if route == "/api/planner":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    return self.send_json({"entries": planner_set(b["repo"], int(b["number"]), str(b.get("tag") or ""), str(b.get("note") or ""))})
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
            if route == "/api/github/close-pr":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    close_pr(b["repo"], int(b["number"]), str(b.get("comment") or ""))
                    return self.send_json({"ok": True})
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"GitHub refused it: {str(e)[:300]}"}, 422)
            if route == "/api/github/label":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or b.get("kind") not in ("pr", "issue") or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    add_labels(b["repo"], b["kind"], int(b["number"]), [str(x) for x in b.get("labels", [])])
                    return self.send_json({"ok": True})
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"GitHub refused it: {str(e)[:300]}"}, 422)
            if route == "/api/github/update-branch":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    update_pr_branch(b["repo"], int(b["number"]), str(b.get("method", "")), str(b.get("head") or ""))
                    return self.send_json({"ok": True})
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"GitHub refused it: {str(e)[:300]}"}, 422)
            if route == "/api/github/merge":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    merge_pr(b["repo"], int(b["number"]), str(b.get("method", "")), str(b.get("head") or ""), bool(b.get("auto")))
                    return self.send_json({"ok": True})
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"GitHub refused it: {str(e)[:300]}"}, 422)
            if route == "/api/ci-auto":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")):
                    return self.send_json({"error": "bad request"}, 400)
                set_auto_ci(b["repo"], bool(b.get("enabled")))
                if b.get("enabled"):  # act on the PRs that are already reviewed instead of waiting for the next pass
                    threading.Thread(target=ci.sweep_once, args=(b["repo"],), daemon=True).start()
                return self.send_json({"enabled": auto_ci_enabled(b["repo"])})
            if route == "/api/github/approve-workflows":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    return self.send_json(approve_workflows(b["repo"], int(b["number"]), str(b.get("head") or "")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"GitHub refused it: {str(e)[:300]}"}, 422)
            if route in ("/api/inline-review/draft", "/api/inline-review/discard", "/api/github/review-inline"):
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(str(b.get("repo", ""))) or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                repo, number = b["repo"], int(b["number"])
                try:
                    if route.endswith("/draft"):
                        inline_review.draft(repo, number)
                        return self.send_json({"ok": True})
                    if route.endswith("/discard"):
                        inline_review.discard_draft(repo, number)
                        return self.send_json({"ok": True})
                    if not isinstance(b.get("comments", []), list):
                        return self.send_json({"error": "bad request"}, 400)
                    return self.send_json(inline_review.post(repo, number, str(b.get("body") or ""), b.get("comments") or [], str(b.get("head") or "")))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"GitHub refused it: {str(e)[:300]}"}, 422)
            if route in ("/api/github/close-issue", "/api/github/review"):
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")) or int(b.get("number", 0)) <= 0:
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    if route.endswith("close-issue"):
                        close_issue(b["repo"], int(b["number"]), b.get("reason", ""), str(b.get("comment") or ""))
                    else:
                        review_pr(b["repo"], int(b["number"]), b.get("action", ""), str(b.get("body") or ""))
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"GitHub refused it: {str(e)[:300]}"}, 422)
                return self.send_json({"ok": True})
            if route == "/api/sync":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                if not REPO_RE.match(b.get("repo", "")):
                    return self.send_json({"error": "bad request"}, 400)
                try:
                    r = sync_repo(b["repo"])
                    notify("sync", f"Synced {r['branch']}" if r["changed"] else f"{r['branch']} was already up to date",
                           f"{r['commits']} new commits, now at {r['after']}: {r['latest']}" if r["changed"] else "", repo=b["repo"])
                    return self.send_json(r)
                except ValueError as e:
                    return self.send_json({"error": str(e)}, 400)
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": f"Could not sync: {str(e)[:300]}"}, 422)
            if route == "/api/cleanup":
                b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                r = sweep(1, everything=bool(b.get("all")))
                what = "checkouts" if b.get("all") else "merged or closed checkouts"
                notify("cleanup", f"Freed {r['freed_bytes'] / 1e9:.1f} GB from {len(r['removed'])} {what}" if r["removed"]
                       else "Nothing to free up", "")
                return self.send_json(r)
            if route != "/api/analyze":
                return self.send_json({"error": "not found"}, 404)
            n = int(self.headers.get("Content-Length", 0))
            b = json.loads(self.rfile.read(n) or b"{}")
            repo, kind, number = b.get("repo", ""), b.get("kind", ""), int(b.get("number", 0))
            if not REPO_RE.match(repo) or kind not in ("pr", "issue") or number <= 0:
                return self.send_json({"error": "bad request"}, 400)
            key = key_for(repo, kind, number)
            if jobs.get(key, {}).get("status") in ("queued", "running"):
                return self.send_json({"key": key, "status": "already running"})
            sid, parent = None, (int(b["issue"]) if kind == "pr" and b.get("issue") else None)
            if kind == "pr" and b.get("session_from"):
                parent = int(b["session_from"])
                prev = load_report(key_for(repo, "issue", parent))
                sid = ((prev or {}).get("meta") or {}).get("session_id")
                if not sid:
                    return self.send_json({"error": f"Analyze issue #{parent} first; there is no session to continue."}, 400)
            threading.Thread(target=analyze, args=(repo, kind, number, sid, parent), daemon=True).start()
            self.send_json({"key": key, "status": "queued"})
        except Exception as e:  # noqa: BLE001
            self.send_json({"error": str(e)[:500]}, 500)


def main():
    missing = [t for t in REQUIRED_TOOLS if not shutil.which(t)]
    if missing:
        raise SystemExit(f"Missing required tools on PATH: {', '.join(missing)}")
    threading.Thread(target=ci.watcher, daemon=True).start()  # checks CI of reviewed PRs every CI_POLL_MIN minutes
    threading.Thread(target=live.reaper, daemon=True).start()  # closes chat sessions that sat idle too long
    threading.Thread(target=sweeper, daemon=True).start()  # first pass now, then every SYNC_EVERY_MIN minutes
    print(f"{APP_NAME} running at http://{HOST}:{PORT}  (repo: {DEFAULT_REPO})")
    if ACCEPT_OUTSIDE_REQUESTS:
        print("Open to other devices on this network: use http://<this machine's IP>:%d. Setup stays limited to this machine." % PORT)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()

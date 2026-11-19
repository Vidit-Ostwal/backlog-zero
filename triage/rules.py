"""Rules the maintainer adds to the prompts after a chat.

A chat shows what the analysis missed. Three steps turn that into a rule, and the maintainer confirms each one:
1. suggest: a fresh Claude session reads the chat and proposes up to three general rules;
2. review: another fresh session checks the confirmed rules against the current prompts (already covered? conflicting?
   too specific? or a refinement of an existing rule?);
3. apply: the maintainer adds the ones that passed.

Rules live in `prompts/rules_issue.md` and `prompts/rules_pr.md` (or in TRIAGE_PROMPTS_DIR), one `- rule` line each, and
are placed in the issue and PR prompts before the untrusted data. The hand-written prompts are never edited."""
import json
import threading
import time

from . import config
from .claude_runner import _tokens, stream_claude
from .config import BUDGET, DATA, DISALLOWED_TOOLS, MODEL, TIMEOUT
from .prompts import PROMPT_ISSUE, PROMPT_PR, PROMPT_RULES_REVIEW, PROMPT_RULES_SUGGEST, read_rules
from .schemas import RULES_REVIEW_SCHEMA, RULES_SUGGEST_SCHEMA
from .state import ledger_lock, log, new_job, sem
from .store import key_for, load_chat, load_report, record_usage

FILES = {"issue": "rules_issue", "pr": "rules_pr"}
DRAFTS = DATA / "rules"


def list_rules():
    return {k: read_rules(f) for k, f in FILES.items()}


def _write(target, rules):
    config.PROMPTS_DIR.mkdir(parents=True, exist_ok=True)
    (config.PROMPTS_DIR / f"{FILES[target]}.md").write_text("".join(f"- {r}\n" for r in rules))


def _clean(text):
    return " ".join(str(text or "").split())[:300]


def apply_rules(items):
    """items: [{target: issue|pr|both, rule}]. Adds each rule as its own line, once. Returns how many were added."""
    changed = 0
    with ledger_lock:
        for it in items:
            rule = _clean(it.get("rule"))
            if not rule:
                continue
            for t in ("issue", "pr") if it.get("target") == "both" else (it.get("target"),):
                if t not in FILES:
                    raise ValueError("Pick where the rule goes: the issue prompt, the PR prompt, or both.")
                cur = read_rules(FILES[t])
                if rule not in cur:               # always its own line: an existing rule is never reworded
                    cur.append(rule)
                else:
                    continue
                _write(t, cur)
                changed += 1
    return changed


def remove_rule(target, index):
    if target not in FILES:
        raise ValueError("Say which prompt the rule is in: issue or pr.")
    with ledger_lock:
        cur = read_rules(FILES[target])
        if not 0 <= index < len(cur):
            raise ValueError("That rule is already gone.")
        cur.pop(index)
        _write(target, cur)


def _draft_path(key):
    return DRAFTS / f"{key}.json"


def load_draft(key):
    try:
        return json.loads(_draft_path(key).read_text())
    except (OSError, ValueError):
        return None


def save_draft(key, d):
    with ledger_lock:
        DRAFTS.mkdir(exist_ok=True)
        _draft_path(key).write_text(json.dumps(d, indent=1))


def discard_draft(key):
    try:
        _draft_path(key).unlink()
    except OSError:
        pass


def _session(key, ts):
    meta = (load_report(key, ts) or {}).get("meta") or {}
    return meta.get("session_id") or ""


def _ask(job, prompt, schema, key, mode):
    """One fresh Claude session with no memory of the chat, reading nothing but the prompt. Returns the structured answer."""
    scratch = DATA / "scratch"
    scratch.mkdir(exist_ok=True)
    cmd = ["claude", "-p", "--output-format", "stream-json", "--verbose", "--json-schema", json.dumps(schema),
           "--disallowedTools", "Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch", "--max-budget-usd", str(min(float(BUDGET), 1.0))]
    if MODEL:
        cmd += ["--model", MODEL]
    t0 = time.time()
    final, structured, stderr, timed_out, sid = stream_claude(cmd, scratch, prompt, job, [])
    if final:
        record_usage({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "epoch": time.time(), "key": key, "mode": mode, "ok": True,
                      "session_id": sid, "cost": final.get("total_cost_usd"), "tokens": _tokens(final), "turns": final.get("num_turns"),
                      "duration_s": round(time.time() - t0), "models": list((final.get("modelUsage") or {}).keys())})
    out = (final or {}).get("structured_output") or structured
    if timed_out or not out:
        raise RuntimeError(f"No answer came back. {((final or {}).get('result') or stderr or '')[:300]}")
    return out


def _run(key, name, work):
    job = new_job(key + name)
    with sem:
        job.update(status="running", started=time.time())
        try:
            work(job)
            job["status"] = "done"
        except Exception as e:  # noqa: BLE001
            job.update(status="error", error=str(e)[:300])
            d = load_draft(key) or {}
            save_draft(key, {**d, "stage": "error", "error": str(e)[:300]})


def suggest_rules(repo, kind, number, ts=None):
    """Step 1: read the chat of this session and propose general rules."""
    key = key_for(repo, kind, number)
    sid = _session(key, ts)
    msgs = [m for m in load_chat(key) if not sid or not m.get("sid") or m.get("sid") == sid]
    if not any(m.get("role") == "user" for m in msgs):
        raise ValueError("There is no chat yet, so there is nothing to learn from.")
    transcript = "\n".join(f"{'MAINTAINER' if m['role'] == 'user' else 'ASSISTANT'}: {str(m.get('text', ''))[:1500]}" for m in msgs if m.get("role") in ("user", "bot"))[-12000:]
    rep = (load_report(key, ts) or {}).get("report") or {}
    summary = json.dumps({k: rep.get(k) for k in ("tldr", "summary", "verdict", "verdict_reason", "root_cause") if rep.get(k)}, indent=1)
    save_draft(key, {"stage": "suggesting", "sid": sid, "kind": kind})

    def work(job):
        log(job, "step", "Reading the chat for rules the analysis was missing", "Reading the chat")
        out = _ask(job, PROMPT_RULES_SUGGEST.format(repo=repo, kind=kind, report=summary[:4000], transcript=transcript), RULES_SUGGEST_SCHEMA, key, "rules-suggest")
        cands = [{"rule": _clean(r["rule"]), "why": _clean(r["why"]), "target": r["target"]} for r in out.get("rules", []) if _clean(r.get("rule"))]
        save_draft(key, {"stage": "suggested", "sid": sid, "kind": kind, "candidates": cands})
    threading.Thread(target=_run, args=(key, "__rules", work), daemon=True).start()


def review_rules(repo, kind, number, items):
    """Step 2: a fresh session checks the confirmed rules against the current prompts and the existing rules."""
    key = key_for(repo, kind, number)
    items = [{"rule": _clean(i.get("rule")), "target": i.get("target")} for i in items if _clean(i.get("rule")) and i.get("target") in ("issue", "pr", "both")]
    if not items:
        raise ValueError("Pick at least one rule to check.")
    d = load_draft(key) or {}
    save_draft(key, {**d, "stage": "reviewing", "confirmed": items})
    targets = {t for i in items for t in (("issue", "pr") if i["target"] == "both" else (i["target"],))}
    current = "\n\n".join(f"=== {t.upper()} PROMPT ===\n{(PROMPT_ISSUE if t == 'issue' else PROMPT_PR).text()}" for t in sorted(targets))

    def work(job):
        log(job, "step", "Checking the rules against the current prompts", "Checking the rules")
        out = _ask(job, PROMPT_RULES_REVIEW.format(current=current[:30000], candidates="\n".join(f"- ({i['target']}) {i['rule']}" for i in items)),
                   RULES_REVIEW_SCHEMA, key, "rules-review")
        res = []
        for r in out.get("results", []):
            v = r["verdict"] if r.get("verdict") in ("add", "merge", "skip") else "skip"
            overlap = v == "merge"
            if overlap:                   # overlapping an existing rule is no reason to rewrite it: keep yours as a new line
                v = "add"
            final = _clean(r.get("rule")) if overlap else _clean(r.get("final_rule")) or _clean(r.get("rule"))
            res.append({"rule": _clean(r.get("rule")), "target": r.get("target") if r.get("target") in ("issue", "pr", "both") else "both", "verdict": v,
                        "final_rule": final if v != "skip" else "", "replaces": "",
                        "quote": _clean(r.get("quote")), "reason": (_clean(r.get("reason")) + (" It overlaps an existing rule; yours is added as its own line." if overlap else "")).strip()})
        save_draft(key, {**(load_draft(key) or {}), "stage": "reviewed", "results": res})
    threading.Thread(target=_run, args=(key, "__rulesrev", work), daemon=True).start()

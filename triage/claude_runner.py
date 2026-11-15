"""Running the `claude` CLI and turning its streamed output into progress events."""
import json
import subprocess
import threading
from .config import ALLOWED_TOOLS, BUDGET, DISALLOWED_TOOLS, MODEL, TIMEOUT
from .state import log


def _claude_cmd(sid, extra, schema=None):
    cmd = ["claude", "-p", "--resume", sid, "--output-format", "stream-json", "--verbose",
           "--allowedTools", ALLOWED_TOOLS, "--disallowedTools", DISALLOWED_TOOLS, "--max-budget-usd", str(BUDGET)]
    if schema:
        cmd += ["--json-schema", json.dumps(schema)]
    if MODEL:
        cmd += ["--model", MODEL]
    return cmd + extra


def _tokens(final):
    u = (final or {}).get("usage") or {}
    return {"input": u.get("input_tokens", 0), "output": u.get("output_tokens", 0),
            "cache_read": u.get("cache_read_input_tokens", 0), "cache_creation": u.get("cache_creation_input_tokens", 0)}


def _result_text(c):
    if isinstance(c, list):
        c = " ".join(x.get("text", "") for x in c if isinstance(x, dict))
    return str(c or "")


def read_turn(proc, job, strip):
    """Read stream-json events from a running claude until its `result` event (one turn). A process kept open for chat
    is read again for the next turn. Returns (result_event, structured_output, session_id); result_event is None when
    the process ended first."""
    def clean(x):
        for p, r in strip:
            x = x.replace(p, r)
        return x

    final, structured, names, sid = None, None, {}, None
    for line in proc.stdout:
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            d = json.loads(line)
        except ValueError:
            continue
        kind = d.get("type")
        sid = d.get("session_id") or sid
        msg = d.get("message")
        content = msg.get("content") if isinstance(msg, dict) else None
        if kind == "assistant" and isinstance(content, list):
            for blk in (b for b in content if isinstance(b, dict)):
                if blk.get("type") == "text" and blk.get("text", "").strip():
                    log(job, "note", clean(blk["text"]))
                elif blk.get("type") == "tool_use":
                    name, inp = blk.get("name", ""), blk.get("input") or {}
                    names[blk.get("id")] = name
                    if name == "StructuredOutput":
                        if structured is None:
                            log(job, "step", "Writing the report", "Writing the report")
                        structured = inp
                    elif name == "Bash":
                        cmdline = inp.get("command", "")
                        ph = "Running tests" if "pytest" in cmdline else "Running commands"
                        log(job, "run", "$ " + clean(cmdline), ph)
                    elif name == "Read":
                        log(job, "read", "Reading " + clean(inp.get("file_path", "")), "Reading code")
                    elif name in ("Grep", "Glob"):
                        log(job, "search", f"Searching for {inp.get('pattern', '')}", "Searching the code")
                    elif name in ("Edit", "Write"):
                        log(job, "write", "Writing " + clean(inp.get("file_path", "")), "Writing a repro test")
                    else:
                        log(job, "tool", name)
        elif kind == "user" and isinstance(content, list):
            for blk in (b for b in content if isinstance(b, dict)):
                if blk.get("type") != "tool_result" or names.get(blk.get("tool_use_id")) != "Bash":
                    continue
                text = _result_text(blk.get("content")).strip()
                tail = " | ".join(x.strip() for x in text.splitlines()[-2:] if x.strip())
                bad = blk.get("is_error") or "Traceback" in text
                log(job, "error" if bad else "result", clean(tail) or "(no output)")
        elif kind == "result":
            final = d
            break
    return final, structured, sid


def stream_claude(cmd, cwd, prompt, job, strip):
    """Run claude once with stream-json, logging each step into the job; returns (result_event, structured_fallback, stderr, timed_out, session_id)."""
    proc = subprocess.Popen(cmd, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    timer = threading.Timer(TIMEOUT, proc.kill)
    timer.start()
    err: list[str] = []
    threading.Thread(target=lambda: err.append(proc.stderr.read()), daemon=True).start()
    proc.stdin.write(prompt)
    proc.stdin.close()
    final, structured, sid = read_turn(proc, job, strip)
    proc.wait()
    timed_out = proc.returncode is not None and proc.returncode < 0
    timer.cancel()
    return final, structured, "".join(err), timed_out, sid

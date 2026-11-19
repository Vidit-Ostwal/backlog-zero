"""Claude sessions kept open between chat messages.

Every chat reply used to start a new `claude --resume` process, which reloads the whole conversation each time. Now the
process stays open for SESSION_IDLE_SEC (3 minutes) after the last reply, so the next message is quick and the prompt cache
is still warm. A background job closes sessions that sat idle too long, or the least recently used idle one when
MAX_OPEN_SESSIONS is reached. Closing loses nothing: the conversation is saved by claude, and the next message simply
resumes it (`--resume`) in a new process.

Messages go in as stream-json lines on stdin; a turn ends at claude's `result` event."""
import atexit
import json
import subprocess
import threading
import time

from .claude_runner import read_turn
from .config import DATA, MAX_OPEN_SESSIONS, SESSION_IDLE_SEC, TIMEOUT
from .state import ledger_lock


class Gone(RuntimeError):
    """The process behind a session had already ended; start a new one and send again."""


class Live:
    def __init__(self, sid, name, repo, kind, number, proc, on_close):
        self.sid, self.name, self.repo, self.kind, self.number, self.proc = sid, name, repo, kind, number, proc
        self.started = self.last_used = time.time()
        self.busy = False
        self.lock = threading.Lock()        # one turn at a time
        self.err: list[str] = []
        self.on_close = on_close


_open: dict[str, Live] = {}
_lock = threading.RLock()
RECENT = DATA / "sessions.json"


def session_name(kind, number, meta, rep):
    """A readable name: 'Issue #12: what it is about'. Older reports have no saved title, so fall back to the summary."""
    r = (rep or {}).get("report") or {}
    title = (meta or {}).get("title") or r.get("tldr") or r.get("summary") or ""
    title = " ".join(str(title).split())[:48]
    return f"{'PR' if kind == 'pr' else 'Issue'} #{number}" + (f": {title}" if title else "")


def get(sid):
    with _lock:
        s = _open.get(sid)
        if s and s.proc.poll() is not None:
            _drop(s, "ended")
            return None
        return s


def _remember(s, reason):
    if reason == "ended" or reason == "error":
        return
    with ledger_lock:
        try:
            cur = json.loads(RECENT.read_text())
        except (OSError, ValueError):
            cur = []
        cur = [x for x in cur if x["sid"] != s.sid]
        cur.insert(0, {"sid": s.sid, "name": s.name, "repo": s.repo, "kind": s.kind, "number": s.number,
                       "closed_at": time.strftime("%Y-%m-%d %H:%M:%S"), "reason": reason})
        RECENT.write_text(json.dumps(cur[:8]))


def _shutdown(s):
    try:
        s.proc.stdin.close()               # a clean end: claude saves the conversation and exits
    except OSError:
        pass
    try:
        s.proc.wait(timeout=8)
    except subprocess.TimeoutExpired:
        s.proc.kill()
    if s.on_close:
        try:
            s.on_close()
        except Exception:  # noqa: BLE001
            pass


def _drop(s, reason):
    _open.pop(s.sid, None)
    _remember(s, reason)
    threading.Thread(target=_shutdown, args=(s,), daemon=True).start()


def close(sid, reason="user"):
    with _lock:
        s = _open.get(sid)
        if s:
            _drop(s, reason)
    return bool(s)


def hold(sid, on=True):
    """Keep an open session from being closed as idle (or evicted) while the app prepares its next message."""
    with _lock:
        s = _open.get(sid)
        if s:
            s.busy = on
            s.last_used = time.time()
        return bool(s)


def add_cleanup(sid, fn):
    """Run `fn` as well when the session closes (the folders a later turn of the same session worked in)."""
    with _lock:
        s = _open.get(sid)
        if not s:
            return False
        prev = s.on_close

        def both():
            for f in (prev, fn):
                try:
                    f and f()
                except Exception:  # noqa: BLE001
                    pass
        s.on_close = both
        return True


def ensure(sid, cmd, cwd, name, repo, kind, number, on_close=None):
    """The open session for `sid`, started if there is none. Makes room first when too many are open."""
    with _lock:
        s = get(sid)
        if s:
            s.name = name
            return s
        while len(_open) >= MAX_OPEN_SESSIONS:
            idle = [x for x in _open.values() if not x.busy]
            if not idle:
                raise RuntimeError(f"{MAX_OPEN_SESSIONS} sessions are working right now. Try again when one finishes.")
            _drop(min(idle, key=lambda x: x.last_used), "evicted")
        proc = subprocess.Popen(cmd + ["--input-format", "stream-json", "-n", name], cwd=cwd, stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        s = Live(sid, name, repo, kind, number, proc, on_close)
        threading.Thread(target=lambda: s.err.append(proc.stderr.read()[-2000:]), daemon=True).start()
        _open[sid] = s
        return s


def turn(s, text, job, strip):
    """Send one message and read until claude finishes the turn. Same return shape as stream_claude."""
    if not s.lock.acquire(blocking=False):
        raise RuntimeError("Claude is still replying in this session.")
    try:
        s.busy = True
        if s.proc.poll() is not None:
            raise Gone("The session had closed.")
        killed = []
        timer = threading.Timer(TIMEOUT, lambda: (killed.append(1), s.proc.kill()))
        timer.start()
        try:
            s.proc.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": text}}) + "\n")
            s.proc.stdin.flush()
        except OSError:
            timer.cancel()
            close(s.sid, "ended")
            raise Gone("The session had closed.")
        final, structured, sid = read_turn(s.proc, job, strip)
        timer.cancel()
        if final is None:                   # the process ended, or was killed for taking too long, before answering
            close(s.sid, "ended")
            if killed:
                return None, structured, "".join(s.err), True, sid
            raise Gone("The session ended before it answered.")
        return final, structured, "".join(s.err), False, sid
    finally:
        s.busy = False
        s.last_used = time.time()
        s.lock.release()


def snapshot():
    now = time.time()
    with _lock:
        rows = [{"sid": s.sid, "name": s.name, "repo": s.repo, "kind": s.kind, "number": s.number,
                 "state": "working" if s.busy else "idle", "started": s.started,
                 "expires_in": None if s.busy else max(0, round(SESSION_IDLE_SEC - (now - s.last_used)))}
                for s in sorted(_open.values(), key=lambda x: -x.last_used)]
    try:
        recent = json.loads(RECENT.read_text())
    except (OSError, ValueError):
        recent = []
    open_sids = {r["sid"] for r in rows}
    return {"open": rows, "recent": [x for x in recent if x["sid"] not in open_sids][:5],
            "idle_sec": SESSION_IDLE_SEC, "max": MAX_OPEN_SESSIONS}


def reaper():
    """Close sessions that have been idle for SESSION_IDLE_SEC. Runs for the life of the server."""
    while True:
        time.sleep(5)
        now = time.time()
        with _lock:
            for s in list(_open.values()):
                if s.proc.poll() is not None:
                    _drop(s, "ended")
                elif not s.busy and now - s.last_used > SESSION_IDLE_SEC:
                    _drop(s, "idle")


def close_all():
    with _lock:
        for s in list(_open.values()):
            try:
                s.proc.stdin.close()
                s.proc.terminate()
            except OSError:
                pass
        _open.clear()


atexit.register(close_all)

"""The local clone and the temporary checkouts Claude works in: syncing, worktrees, cleanup, and reopening a session."""
import json
import os
import re
import shlex
import shutil
import sys
import time
import uuid
from pathlib import Path
from .config import DATA, STALE_DAYS, SWEEP_AGE_HOURS, SYNC_EVERY_MIN, WORK
from .github_read import item_state
from .shell import run
from .state import jobs, lock_for
from .store import key_for, load_report


def _git(clone, *args, check=True, timeout=120):
    return run(["git", *args], cwd=clone, check=check, timeout=timeout).stdout.strip()


def default_branch(clone):
    ref = _git(clone, "symbolic-ref", "--short", "refs/remotes/origin/HEAD", check=False)
    return ref.split("/", 1)[1] if "/" in ref else "main"


def _sync_locked(clone):
    """Fetch origin and bring the clone's default branch to origin's. The caller must hold the repo lock."""
    before = _git(clone, "rev-parse", "HEAD", check=False)
    _git(clone, "fetch", "origin", "--prune", "--tags", timeout=600)
    _git(clone, "remote", "set-head", "origin", "--auto", check=False, timeout=60)  # follows a renamed default branch
    branch = default_branch(clone)
    if _git(clone, "rev-parse", "--abbrev-ref", "HEAD", check=False) != branch:
        _git(clone, "checkout", "-q", branch, check=False)
    target = f"origin/{branch}"
    behind = int(_git(clone, "rev-list", "--count", f"HEAD..{target}", check=False) or 0)
    reset = False
    if run(["git", "merge", "--ff-only", "-q", target], cwd=clone, check=False, timeout=120).returncode != 0:
        _git(clone, "reset", "--hard", "-q", target)  # the clone is only a cache, nobody commits to it
        reset = True
    after = _git(clone, "rev-parse", "HEAD")
    return {"branch": branch, "before": before[:9], "after": after[:9], "commits": behind, "changed": before != after,
            "reset": reset, "latest": _git(clone, "log", "-1", "--format=%s", check=False)[:120],
            "at": time.strftime("%Y-%m-%d %H:%M:%S")}


def sync_repo(repo):
    clone = WORK / repo.replace("/", "__")
    if not (clone / ".git").exists():
        raise ValueError("There is no local clone yet. It is created the first time you analyze an item.")
    with lock_for(repo):
        return _sync_locked(clone)


def freshness(repo, rep):
    """Has main moved since this analysis, and did it touch the files the report points to? (local git only)"""
    sha = (rep.get("meta") or {}).get("main_sha")
    clone = WORK / repo.replace("/", "__")
    if not sha or not (clone / ".git").exists():
        return None
    if run(["git", "cat-file", "-e", f"{sha}^{{commit}}"], cwd=clone, check=False).returncode != 0:
        return None
    target = f"origin/{default_branch(clone)}"
    n = int(_git(clone, "rev-list", "--count", f"{sha}..{target}", check=False) or 0)
    paths = []
    for loc in (rep.get("report") or {}).get("fix_locations") or []:
        pth = loc.split(" - ")[0].rsplit(":", 1)[0].strip()
        if pth and ("/" in pth or "." in pth):
            paths.append(pth)
    touching = []
    if n and paths:
        out = _git(clone, "log", "--format=%h %s", f"{sha}..{target}", "--", *paths[:8], check=False)
        touching = [{"sha": x.split(" ", 1)[0], "subject": x.split(" ", 1)[1][:100]} for x in out.splitlines()[:5] if " " in x]
    return {"commits_since": n, "touching": touching, "analyzed_sha": sha[:9],
            "current_sha": _git(clone, "rev-parse", target, check=False)[:9]}


def _checkout_dest(repo, kind, number, ts):
    rep = load_report(key_for(repo, kind, number), ts)
    meta = (rep or {}).get("meta") or {}
    if not meta.get("cwd"):
        return None, meta
    dest = Path(meta["cwd"]).resolve()
    if (WORK / "wt").resolve() not in dest.parents:
        return None, meta
    return dest, meta


def checkout_info(repo, kind, number, ts=None):
    """How far behind the default branch the saved chat checkout is (only for checkouts that follow it)."""
    dest, meta = _checkout_dest(repo, kind, number, ts)
    if dest is None or not dest.exists():
        return {"exists": False}
    if (meta.get("cwd_ref") or "origin/HEAD") != "origin/HEAD":
        return {"exists": True, "tracked": False}  # pinned to a PR commit, not to the default branch
    clone = WORK / repo.replace("/", "__")
    branch = default_branch(clone)
    cur = _git(dest, "rev-parse", "HEAD", check=False)
    behind = int(_git(clone, "rev-list", "--count", f"{cur}..origin/{branch}", check=False) or 0)
    dirty = bool(_git(dest, "status", "--porcelain", "--untracked-files=no", check=False))
    return {"exists": True, "tracked": True, "sha": cur[:9], "behind": behind, "dirty": dirty, "branch": branch}


def update_checkout(repo, kind, number, ts=None):
    info = checkout_info(repo, kind, number, ts)
    if not info.get("exists") or not info.get("tracked") or not info["behind"]:
        return info
    if info["dirty"]:
        raise ValueError("The saved checkout has uncommitted changes to tracked files, so it was not updated.")
    dest, _ = _checkout_dest(repo, kind, number, ts)
    with lock_for(repo):
        run(["git", "checkout", "-q", "--detach", f"origin/{info['branch']}"], cwd=dest, timeout=300)
    return checkout_info(repo, kind, number, ts)


def sync_status(repo):
    clone = WORK / repo.replace("/", "__")
    if not (clone / ".git").exists():
        return {"exists": False}
    branch = default_branch(clone)
    local = _git(clone, "rev-parse", "HEAD", check=False)
    remote = (run(["git", "ls-remote", "origin", f"refs/heads/{branch}"], cwd=clone, check=False, timeout=30).stdout.split() or [""])[0]
    known = bool(remote) and run(["git", "cat-file", "-e", f"{remote}^{{commit}}"], cwd=clone, check=False).returncode == 0
    behind = int(_git(clone, "rev-list", "--count", f"{local}..{remote}", check=False) or 0) if known else None
    return {"exists": True, "branch": branch, "local": local[:9], "remote": remote[:9], "reachable": bool(remote),
            "in_sync": bool(remote) and local == remote, "behind": behind}


def ensure_clone(repo):
    path = WORK / repo.replace("/", "__")
    with lock_for(repo):
        if not path.exists():
            run(["gh", "repo", "clone", repo, str(path)], timeout=1800)
        else:
            _sync_locked(path)
    return path


def add_worktree(clone, repo, dest, ref):
    with lock_for(repo):
        run(["git", "worktree", "remove", "--force", str(dest)], cwd=clone, check=False)
        run(["git", "worktree", "add", "--detach", str(dest), ref], cwd=clone, timeout=300)


def drop_worktree(clone, repo, dest):
    with lock_for(repo):
        run(["git", "worktree", "remove", "--force", str(dest)], cwd=clone, check=False)


SID_RE = re.compile(r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")


def ensure_session_dir(repo, kind, number, ts=None):
    """Recreate the saved working directory of an analysis's Claude session if it is gone."""
    rep = load_report(key_for(repo, kind, number), ts)
    meta = (rep or {}).get("meta") or {}
    sid, cwd, ref = meta.get("session_id"), meta.get("cwd"), meta.get("cwd_ref") or "origin/HEAD"
    if not sid or not SID_RE.match(sid) or not cwd:
        raise ValueError("This analysis has no saved session. Analyze it again to create one.")
    dest = Path(cwd).resolve()
    if (WORK / "wt").resolve() not in dest.parents:
        raise ValueError("Saved working directory is outside the app folder.")
    if not dest.exists():
        clone = ensure_clone(repo)
        m = re.match(r"^refs/triage/pr-(\d+)$", ref)
        if m:
            run(["git", "fetch", "origin", f"+pull/{m.group(1)}/head:{ref}"], cwd=clone, timeout=300)
        elif ref != "origin/HEAD":
            raise ValueError("Unexpected saved ref.")
        add_worktree(clone, repo, dest, ref)
    os.utime(dest)  # marks it as in use, so the sweep leaves it alone for a while
    return dest, sid, meta


def run_dirs(key):
    """The checkout folders of one run: unique per run, so a session that closes only removes its own folders and never
    those of a newer run on the same item."""
    wt, rid = WORK / "wt", uuid.uuid4().hex[:8]
    return wt / f"{key}-{rid}-head", wt / f"{key}-{rid}-base"


def saved_dirs(repo, kind, number, ts=None):
    """The head and base folders a saved run used. Reports from before per-run folders fall back to the old fixed names."""
    rep = load_report(key_for(repo, kind, number), ts)
    d = ((rep or {}).get("meta") or {}).get("dirs") or {}
    wt, key = WORK / "wt", key_for(repo, kind, number)
    return Path(d.get("head") or wt / f"{key}-head"), Path(d.get("base") or wt / f"{key}-base")


def session_extra_dirs(repo, number, dest, ts=None):
    """A PR session also worked in the PR head and base checkouts. --add-dir is not remembered on resume."""
    clone = WORK / repo.replace("/", "__")
    head, base = saved_dirs(repo, "pr", number, ts)
    if (WORK / "wt").resolve() not in head.resolve().parents or (WORK / "wt").resolve() not in base.resolve().parents:
        raise ValueError("Saved PR checkouts are outside the app folder.")
    info = json.loads(run(["gh", "pr", "view", str(number), "-R", repo, "--json", "baseRefName"], timeout=60).stdout)
    out = []
    if head.resolve() != dest:
        run(["git", "fetch", "origin", f"+pull/{number}/head:refs/triage/pr-{number}"], cwd=clone, timeout=300)
        add_worktree(clone, repo, head, f"refs/triage/pr-{number}")
        out.append(head)
    add_worktree(clone, repo, base, f"origin/{info['baseRefName']}")
    out.append(base)
    return out


def resume_in_terminal(repo, kind, number, ts=None, update=False):
    """Open `claude --resume` for an analysis's session in a new Terminal window."""
    dest, sid, _ = ensure_session_dir(repo, kind, number, ts)
    from . import live
    live.close(sid, "terminal")                 # the Terminal takes over the session; two processes must not share it
    if update:
        update_checkout(repo, kind, number, ts)
    os.utime(dest)  # marks it as in use, so the sweep leaves it alone for a while
    command = f"cd {shlex.quote(str(dest))} && claude --resume {sid}"
    opened = False
    if sys.platform == "darwin":
        esc_cmd = command.replace("\\", "\\\\").replace('"', '\\"')
        p = run(["osascript", "-e", 'tell application "Terminal" to activate',
                 "-e", f'tell application "Terminal" to do script "{esc_cmd}"'], check=False, timeout=20)
        opened = p.returncode == 0
    return {"opened": opened, "command": command, "session_id": sid}


NAME_RE = re.compile(r"^(?P<repo>[\w.-]+__[\w.-]+?)__(?P<kind>issue|pr)(?P<n>\d+)(?:-[0-9a-f]{8})?-(?:head|base)$")


last_sweep: dict = {}


def dir_bytes(path):
    p = run(["du", "-sk", str(path)], check=False, timeout=120)
    try:
        return int(p.stdout.split()[0]) * 1024
    except (ValueError, IndexError):
        return 0


def sweep(min_age_h=6, everything=False):
    """Delete local checkouts (and PR refs) of items that are merged or closed. Reports and history are kept.

    With everything=True (the Free up button) every checkout that no running job uses is removed, whatever the item's state:
    they are all rebuilt on demand."""
    freed, removed, states = 0, [], {}
    wt = WORK / "wt"

    def state(repo, kind, n):
        if (repo, kind, n) not in states:
            try:
                states[(repo, kind, n)] = item_state(repo, kind, n)
            except Exception:  # noqa: BLE001
                states[(repo, kind, n)] = None
        return states[(repo, kind, n)]

    busy = {str(w) for j in list(jobs.values()) if j.get("status") in ("queued", "running") for w in j.get("_dirs", [])}
    for d in sorted(wt.iterdir()) if wt.exists() else []:
        m = NAME_RE.match(d.name)
        if not m or str(d) in busy or (not everything and time.time() - d.stat().st_mtime < min_age_h * 3600):
            continue
        repo = m["repo"].replace("__", "/", 1)
        stale = time.time() - d.stat().st_mtime > STALE_DAYS * 86400  # rebuildable via Continue this chat, so don't keep it forever
        if not everything and not stale and state(repo, m["kind"], int(m["n"])) not in ("MERGED", "CLOSED"):
            continue
        size, clone = dir_bytes(d), WORK / m["repo"]
        with lock_for(repo):
            if clone.exists():
                run(["git", "worktree", "remove", "--force", str(d)], cwd=clone, check=False)
        shutil.rmtree(d, ignore_errors=True)
        freed += size
        removed.append(d.name)
    for clone in WORK.iterdir():
        if clone.name == "wt" or not (clone / ".git").exists():
            continue
        repo = clone.name.replace("__", "/", 1)
        with lock_for(repo):
            refs = run(["git", "for-each-ref", "--format=%(refname)", "refs/triage/"], cwd=clone, check=False).stdout.split()
            for ref in refs:
                m = re.match(r"^refs/triage/pr-(\d+)$", ref)
                if m and state(repo, "pr", int(m.group(1))) in ("MERGED", "CLOSED"):
                    run(["git", "update-ref", "-d", ref], cwd=clone, check=False)
            run(["git", "worktree", "prune"], cwd=clone, check=False)
    last_sweep.update(at=time.strftime("%Y-%m-%d %H:%M:%S"), freed_bytes=freed, removed=removed)
    return dict(last_sweep)


def sweeper():
    while True:
        try:
            sweep(SWEEP_AGE_HOURS)
        except Exception:  # noqa: BLE001
            pass
        for clone in WORK.iterdir():
            if clone.name != "wt" and (clone / ".git").exists():
                try:
                    sync_repo(clone.name.replace("__", "/", 1))
                except Exception:  # noqa: BLE001
                    pass
        time.sleep(SYNC_EVERY_MIN * 60)


def storage_report():
    wt = WORK / "wt"
    trees = []
    for d in sorted(wt.iterdir()) if wt.exists() else []:
        m = NAME_RE.match(d.name)
        trees.append({"name": d.name, "kind": m["kind"] if m else "?", "number": int(m["n"]) if m else 0,
                      "bytes": dir_bytes(d), "age_h": round((time.time() - d.stat().st_mtime) / 3600, 1)})
    clones = sum(dir_bytes(c) for c in WORK.iterdir() if c.name != "wt" and c.is_dir())
    wt_bytes = sum(t["bytes"] for t in trees)
    return {"clones_bytes": clones, "worktrees_bytes": wt_bytes, "data_bytes": dir_bytes(DATA),
            "total_bytes": clones + wt_bytes + dir_bytes(DATA), "worktrees": trees, "last_sweep": dict(last_sweep)}


def sync_session_checkout(repo, kind, number, ts):
    """Fetch origin and move the session's checkout to the latest default branch (skipped if it has local edits)."""
    ensure_clone(repo)
    try:
        update_checkout(repo, kind, number, ts)
    except ValueError:
        pass

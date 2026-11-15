"""Runtime state shared by the whole app: running jobs, locks and the limit on parallel Claude runs."""
import threading
import time
from .config import PARALLEL


sem = threading.Semaphore(PARALLEL)


jobs: dict[str, dict] = {}


repo_locks: dict[str, threading.Lock] = {}


def lock_for(repo):
    return repo_locks.setdefault(repo, threading.Lock())


ledger_lock = threading.Lock()


def new_job(key):
    jobs[key] = {"status": "queued", "queued": time.time(), "events": [], "seq": 0, "phase": "Waiting for a free slot"}
    return jobs[key]


def log(job, kind, text, phase=None):
    job["seq"] += 1
    job["events"].append({"i": job["seq"], "t": round(time.time() - job.get("started", job["queued"]), 1),
                          "kind": kind, "text": " ".join(str(text).split())[:420]})
    if len(job["events"]) > 500:
        del job["events"][:100]
    if phase:
        job["phase"] = phase

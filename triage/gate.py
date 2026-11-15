"""The size gate: how many lines a change touches, not counting tests and docs."""
from .config import DOC_DIRS, GATE_LIMIT, TEST_DIRS


def gate_from_files(files, truncated=False):
    """Added/removed lines in main code, not counting files inside test/tests or docs/doc folders.
    Passes when added + removed is fewer than GATE_LIMIT."""
    added = removed = tests = docs = 0
    counted = []
    for f in files:
        a, d = f.get("additions") or 0, f.get("deletions") or 0
        folders = f["path"].lower().split("/")[:-1]
        if any(x in TEST_DIRS for x in folders):
            tests += a + d
        elif any(x in DOC_DIRS for x in folders):
            docs += a + d
        else:
            added += a
            removed += d
            counted.append({"path": f["path"], "additions": a, "deletions": d})
    counted.sort(key=lambda x: -(x["additions"] + x["deletions"]))
    changed = added + removed
    return {"changed": changed, "added": added, "removed": removed, "files": len(counted), "files_list": counted[:15],
            "excluded": {"tests": tests, "docs": docs}, "limit": GATE_LIMIT, "truncated": truncated,
            "passes": changed < GATE_LIMIT and not truncated}


def gate_text(g):
    more = " or more (too many files to count them all)" if g["truncated"] else ""
    return (f"+{g['added']} -{g['removed']}{more} ({g['changed']} changed lines) outside tests and docs in {g['files']} files "
            f"({g['excluded']['tests']} test lines and {g['excluded']['docs']} docs lines not counted); "
            f"limit {g['limit']}: {'PASS' if g['passes'] else 'FAIL'}")

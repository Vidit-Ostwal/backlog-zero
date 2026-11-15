"""Running commands."""
import subprocess



def run(cmd, cwd=None, timeout=120, check=True, input=None):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout, input=input)
    if check and p.returncode != 0:
        raise RuntimeError(f"{' '.join(map(str, cmd[:4]))}… failed: {(p.stderr or p.stdout).strip()[:500]}")
    return p

"""Verify the production package against the checkout and all generated build files."""
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile


root = Path(__file__).resolve().parents[1]
commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
with tempfile.TemporaryDirectory() as temporary:
    package = Path(temporary) / f"white-gloss-panel-{commit}.tar.gz"
    result = subprocess.check_output(
        ["node", "scripts/package-ionos.mjs", str(package)], cwd=root, text=True
    )
    evidence = json.loads(result)
    if evidence["commit"] != commit or evidence["sha256"] != hashlib.sha256(package.read_bytes()).hexdigest():
        raise ValueError("Package or commit hash differs from the packager's report.")
    fixed = {"README.md", "package.json", "package-lock.json"}
    expected = fixed | {
        p.relative_to(root).as_posix()
        for folder in ("src", "server", "deploy", "dist", "docs")
        for p in (root / folder).rglob("*") if p.is_file()
    }
    required = {"dist/server/index.js", "dist/.openai/hosting.json", "dist/release.json",
                "dist/client/index.html", "dist/client/ki-assistent-actions.js", "server/start.mjs"}
    if not required <= expected:
        raise ValueError(f"Build lacks required release files: {sorted(required - expected)}")
    with tarfile.open(package, "r:gz") as archive:
        seen = set()
        for entry in archive:
            if entry.isdir():
                continue
            if not entry.isfile() or entry.name not in expected or entry.name in seen:
                raise ValueError(f"Unexpected release member: {entry.name}")
            data = archive.extractfile(entry).read()
            if data != (root / entry.name).read_bytes():
                raise ValueError(f"Archived bytes differ from build: {entry.name}")
            if entry.name == "dist/release.json" and json.loads(data)["commit"] != commit:
                raise ValueError("Release manifest refers to a different commit.")
            seen.add(entry.name)
        if seen != expected:
            raise ValueError(f"Files missing from package: {sorted(expected - seen)}")
        # Import aus dem tatsächlich ausgelieferten Paket, ohne lokale Abhängigkeiten oder Serverstart.
        target = Path(temporary) / "stand"
        archive.extractall(target, filter="data")
        subprocess.run(["node", "--input-type=module", "--eval", "await import('./server/start.mjs')"],
                       cwd=target, check=True, timeout=30)
print(f"All {len(expected)} packaged files match the build for {commit}.")

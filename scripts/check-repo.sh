#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for file in scripts/*.sh database/test.sh; do sh -n "$file"; done
python3 - <<'PY'
from pathlib import Path
import json, re, subprocess, sys
from urllib.parse import unquote

files = {Path(x) for x in subprocess.check_output(
    ["git", "ls-files", "-co", "--exclude-standard", "-z"]
).decode().split("\0") if x}
errors = []
for path in sorted(files):
    if not path.is_file():
        continue
    if (path.name.startswith(".env") and path.name != ".env.example") or path.suffix in {".key", ".p12", ".pem", ".dump", ".backup"}:
        errors.append(f"{path}: 秘密値・バックアップの可能性があります")
    if path.suffix == ".md":
        for target in re.findall(r"\]\(([^)]+)\)", path.read_text()):
            if re.match(r"^[a-z]+:", target):
                continue
            name = unquote(target.split("#")[0])
            if name:
                dest = (path.parent / name).resolve()
                if not dest.is_relative_to(Path.cwd()) or dest.relative_to(Path.cwd()) not in files:
                    errors.append(f"{path}: リンク先がありません {name}")
for line in Path(".env.example").read_text().splitlines():
    if line.strip() and not line.startswith("#") and not line.endswith("="):
        errors.append(".env.example の設定値を空にしてください")
spec = json.loads(Path("docs/openapi.json").read_text())
for schema in re.findall(r'"#/components/schemas/([^"]+)"', json.dumps(spec)):
    if schema not in spec["components"]["schemas"]:
        errors.append(f"OpenAPI schema missing: {schema}")
if errors:
    sys.exit("\n".join(errors))
print("Repository checks passed")
PY

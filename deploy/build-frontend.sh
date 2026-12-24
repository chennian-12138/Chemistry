#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_dir/frontend"

node -e '
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 20 || (major === 20 && minor < 9)) {
    console.error("前端构建需要 Node.js 20.9 或更新版本。");
    process.exit(1);
  }
'

package_file="$(node -e '
  const spec = require("./package.json").dependencies["hcqr.js"];
  if (!spec?.startsWith("file:vendor/")) {
    throw new Error("frontend/package.json 缺少本地编辑器安装包");
  }
  process.stdout.write(spec.slice(5));
')"
if [ ! -s "$package_file" ]; then
  printf '缺少编辑器安装包 frontend/%s\n' "$package_file" >&2
  exit 1
fi

pnpm_version="$(node -p 'require("./package.json").packageManager.split("@")[1]')"
if [ -n "${PNPM_BIN:-}" ]; then
  pnpm_cmd=("$PNPM_BIN")
elif command -v corepack >/dev/null; then
  pnpm_cmd=(corepack "pnpm@$pnpm_version")
elif command -v pnpm >/dev/null && [ "$(pnpm --version)" = "$pnpm_version" ]; then
  pnpm_cmd=(pnpm)
else
  pnpm_cmd=(npm exec --yes --package "pnpm@$pnpm_version" -- pnpm)
fi

"${pnpm_cmd[@]}" install --frozen-lockfile --prod=false
"${pnpm_cmd[@]}" run build

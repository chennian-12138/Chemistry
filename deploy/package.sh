#!/usr/bin/env bash
# 从本地工作区打包，包含本次未提交的改动。仅选择运行和部署需要的文件。
set -euo pipefail
umask 077
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
archive="$(realpath -m -- "${1:-$root/deploy/dist/chemistry-$(date +%Y%m%d-%H%M%S).tar.gz}")"
mkdir -p -- "$(dirname "$archive")"
[[ ! -e "$archive" ]] || { echo "文件已存在，请换一个包名 $archive" >&2; exit 1; }
cd "$root"
editor="$(node -p 'require("./frontend/package.json").dependencies["hcqr.js"].slice(5)')"
[[ "$editor" == vendor/hcqr.js-*.tgz && -s "frontend/$editor" ]] || {
  echo "缺少编辑器包 frontend/$editor" >&2; exit 1
}
tmp="$(mktemp "$archive.XXXXXXXX")"
trap 'rm -f -- "$tmp"' EXIT
tar -czf "$tmp" --exclude='.env*' --exclude=node_modules --exclude=.venv --exclude=.next \
  --exclude=__pycache__ --exclude='*.pyc' --exclude='*.tsbuildinfo' \
  README.md deploy.sh deploy/{README.md,systemd,package.sh,upgrade.sh,runtime.sh,build-frontend.sh,backup-db.sh,migrate-db.sh,restore-db.sh} \
  backend/{lib,src,package.json,package-lock.json,tsconfig.json,prisma,prisma.config.ts,python_service} \
  backend/data/{journals_with_if,subfields_filter}.csv \
  backend/scripts/{apply-*.sql,rag_pgvector.sql,migrate-deploy.ts} \
  frontend/{app,components,hooks,lib,public,src,store,types,vendor/kekule} "frontend/$editor" \
  frontend/{package.json,pnpm-lock.yaml,pnpm-workspace.yaml,next.config.ts,postcss.config.mjs,tsconfig.json,components.json}
mv -- "$tmp" "$archive"
(cd -- "$(dirname "$archive")" && sha256sum -- "$(basename "$archive")") > "$archive.sha256"
echo "部署包 $archive"
cat "$archive.sha256"

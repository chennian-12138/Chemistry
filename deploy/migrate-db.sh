#!/usr/bin/env bash
# 默认只读预检。写入前停掉所有写入进程，upgrade.sh 会自动处理。
set -euo pipefail
umask 077
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$here/runtime.sh"
mode="${1:---check}"
if (( $# > 1 )) || [[ "$mode" != --check && "$mode" != --apply ]]; then
  echo "用法: bash deploy/migrate-db.sh [--check|--apply]" >&2
  exit 2
fi
chemistry_database
base="$(realpath -m -- "${BACKUP_DIR:-/www/backup/database}/migrations")"
cd "$here/../backend"
[[ -x node_modules/.bin/tsx ]] || { echo "缺少 tsx，请先运行 upgrade.sh <新目录> --check 或 npm ci --include=dev" >&2; exit 1; }
mkdir -p "$base"
run="$(mktemp -d "$base/$(date +%Y%m%d_%H%M%S).XXXXXX")"
if [[ "$mode" == --apply ]]; then
  # 独立目录，不参与日常备份的自动轮转。
  BACKUP_DIR="$run" KEEP=14 PLAIN=0 bash "$here/backup-db.sh"
fi
exec node_modules/.bin/tsx scripts/migrate-deploy.ts "$mode" "$run/report.json"

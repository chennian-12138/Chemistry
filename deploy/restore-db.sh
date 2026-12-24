#!/usr/bin/env bash
# 仅恢复可信的 pg_dump 备份到显式指定的空库，不切换应用的数据库。
set -euo pipefail
umask 077
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$here/runtime.sh"
file="$(realpath -- "${1:?用法: bash deploy/restore-db.sh <备份文件>}")"
[[ -s "$file" ]] || { echo "备份为空或不存在" >&2; exit 1; }
if [[ -n "${RESTORE_DB:-}" ]]; then
  chemistry_node
  chemistry_config
  DATABASE_URL="$(node -e '
    const u = new URL(process.env.DATABASE_URL);
    const name = process.env.RESTORE_DB;
    if (!/^[a-z_][a-z0-9_]*$/.test(name) || decodeURIComponent(u.pathname) === "/" + name) {
      throw new Error("RESTORE_DB 必须指定与当前库不同的新库名");
    }
    u.pathname = "/" + name;
    process.stdout.write(u.href);
  ')"
fi
: "${DATABASE_URL:?必须显式指定新空库 RESTORE_DB 或 DATABASE_URL}"
chemistry_database
sql=(psql -X -w -v ON_ERROR_STOP=1 -d "$PGURL")
"${sql[@]}" -c "SELECT current_database(),current_user,current_setting('port')"
[[ "$("${sql[@]}" -Atc "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')")" == 0 ]] ||
  { echo "目标数据库已有表，拒绝覆盖。" >&2; exit 1; }
[[ "$("${sql[@]}" -Atc "SELECT 1 FROM pg_extension WHERE extname='vector'")" == 1 ]] ||
  { echo "请先在新空库中安装 vector 扩展。" >&2; exit 1; }
if [[ -f "$file.sha256" ]]; then
  [[ "$(sha256sum "$file" | cut -d' ' -f1)" == "$(cut -d' ' -f1 "$file.sha256")" ]] ||
    { echo "备份校验失败" >&2; exit 1; }
fi
if [[ "$file" == *.gz ]]; then
  tmp="$(mktemp)"
  trap 'rm -f -- "$tmp"' EXIT
  gzip -dc -- "$file" > "$tmp"
  file="$tmp"
fi
if [[ "$(head -c 5 "$file")" == PGDMP ]]; then
  pg_restore -w -d "$PGURL" --single-transaction --no-owner --no-privileges --no-comments "$file"
else
  # vector 由管理员安装，应用角色无权修改扩展备注。旧 SQL 由 --no-owner 导出。
  sed '/^COMMENT ON EXTENSION vector IS /d' "$file" | "${sql[@]}" --single-transaction -f - -q
fi
"${sql[@]}" -c 'SELECT count(*) AS reactions FROM public.reaction;'

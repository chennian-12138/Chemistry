#!/usr/bin/env bash
# 用法 sudo bash deploy/backup-db.sh
# 可选 BACKUP_DIR=/www/backup/database，PLAIN=1 额外保存 SQL，KEEP=14 日常保留份数
set -euo pipefail
umask 077
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$here/runtime.sh"
chemistry_database
BACKUP_DIR="${BACKUP_DIR:-/www/backup/database}"
KEEP="${KEEP:-14}"
[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || { echo "KEEP 必须是正整数" >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
BACKUP_DIR="$(realpath -- "$BACKUP_DIR")"
base="$BACKUP_DIR/chemistry_$(date +%Y%m%d_%H%M%S)"
dump="$base.dump"
[[ ! -e "$dump" ]] || { echo "备份已存在 $dump" >&2; exit 1; }
psql -X -w -v ON_ERROR_STOP=1 -d "$PGURL" -c '
  SELECT current_database() AS db, current_user AS role,
    (SELECT count(*) FROM public.reaction) AS reactions,
    (SELECT count(*) FROM public.reaction_section) AS sections,
    (SELECT count(*) FROM public.section_description) AS descriptions,
    (SELECT count(*) FROM public.draft) AS drafts,
    (SELECT count(*) FROM public."user") AS users;'
tmp="$(mktemp "$BACKUP_DIR/.backup.XXXXXXXX")"
trap 'rm -f -- "$tmp" "$tmp.sql.gz"' EXIT
pg_dump -w -d "$PGURL" -Fc --no-owner --no-privileges -f "$tmp"
toc="$(pg_restore --list "$tmp")"
for table in reaction reaction_section section_reaction section_description draft user; do
  grep -Fq "TABLE DATA public $table " <<<"$toc" || {
    echo "备份缺少 $table 数据" >&2; exit 1
  }
done
# 读完整包，发现截断或解压失败立即中止。
pg_restore --file=/dev/null "$tmp"
if [[ "${PLAIN:-0}" == 1 ]]; then
  pg_dump -w -d "$PGURL" --no-owner --no-privileges | gzip -6 > "$tmp.sql.gz"
  mv -- "$tmp.sql.gz" "$base.sql.gz"
fi
mv -- "$tmp" "$dump"
sha256sum "$dump" > "$dump.sha256"
sha256sum -c "$dump.sha256"
echo "数据库备份 $dump"

# 仅轮转本目录内由本脚本生成的文件，保留专用迁移备份目录。
shopt -s nullglob
files=("$BACKUP_DIR"/chemistry_????????_??????.dump)
for ((i=0; i<${#files[@]}-KEEP; i++)); do
  old="${files[i]}"
  [[ "$old" == "$dump" || ! "${old##*/}" =~ ^chemistry_[0-9]{8}_[0-9]{6}\.dump$ ]] && continue
  rm -f -- "$old" "$old.sha256" "${old%.dump}.sql.gz"
done
echo "恢复到空库的步骤见 deploy/README.md。"

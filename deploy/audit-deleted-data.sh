#!/usr/bin/env bash
# ============================================================================
# 取证：查「反应数据是不是被批量删过」以及删了多少
#
#   sudo bash deploy/audit-deleted-data.sh
#   sudo bash deploy/audit-deleted-data.sh /path/a.dump /path/b.sql.gz   # 只跑备份时间线
#
# 说明：PostgreSQL 默认 log_statement=none，不会记 DELETE 语句，
#       所以「哪条 SQL 删的」查不到；但下面三组证据能还原「删没删、删了多少、大概什么时候」：
#         A. pg_stat 累计删除计数（自统计基线以来删了多少行）
#         B. 孤立数据指纹（反应被删后，reaction_tag 会变成没人用的孤儿）
#         C. 历史备份行数时间线（每个版本/备份里 reaction / pattern / role 各多少）
# ============================================================================
set -uo pipefail

URL="${DATABASE_URL:-}"
if [ -z "$URL" ] && [ -f /www/chemistry.env ]; then
  URL="$(grep -E '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL=' /www/chemistry.env \
        | tail -1 | cut -d= -f2- | tr -d '"'"'"' ')"
fi
PGURL="${URL%%\?*}"
HAVE_DB=0
[ -n "$PGURL" ] && psql "$PGURL" -X -qAt -c 'select 1' >/dev/null 2>&1 && HAVE_DB=1

if [ "$HAVE_DB" = "1" ]; then
  echo "库: $(printf '%s' "$URL" | sed -E 's#(://[^:/@]+:)[^@]+@#\1****@#g')"
else
  echo "⚠️  连不上数据库，只跑备份时间线（可传 DATABASE_URL 覆盖）"
fi

# ---------------------------------------------------------------- A. 累计删除
if [ "$HAVE_DB" = "1" ]; then
  echo
  echo "=================== A. 累计删除计数（Postgres 统计） ==================="
  psql "$PGURL" -X <<'SQL'
\echo '-- 有没有开语句审计（none = 删除语句根本没记录，属正常默认） --'
SELECT name AS 参数, setting AS 当前值 FROM pg_settings
WHERE name IN ('log_statement','logging_collector','track_commit_timestamp');

\echo '-- 整个库自统计基线以来的累计动作 --'
SELECT datname AS 库, tup_inserted AS 插入, tup_updated AS 更新, tup_deleted AS 删除,
       stats_reset::timestamp(0) AS 统计基线
FROM pg_stat_database WHERE datname = current_database();

\echo '-- 各表累计动作（n_tup_del 就是「删过多少行」） --'
SELECT relname AS 表, n_live_tup AS 当前估计行数, n_tup_ins AS 累计插入,
       n_tup_upd AS 累计更新, n_tup_del AS 累计删除,
       last_autovacuum::timestamp(0) AS 最近自动vacuum
FROM pg_stat_user_tables
WHERE relname IN ('reaction','reaction_tag','_ReactionToReactionTag',
                  'reaction_pattern','molecule_role','reaction_section',
                  'section_reaction','section_description','review')
ORDER BY n_tup_del DESC;
SQL

  # ------------------------------------------------------------ B. 孤儿指纹
  echo
  echo "=================== B. 孤儿数据指纹 ==================="
  psql "$PGURL" -X <<'SQL'
WITH j AS (SELECT count(*) AS links, count(DISTINCT "B") AS used_tags FROM "_ReactionToReactionTag"),
     t AS (SELECT count(*) AS total_tags FROM reaction_tag),
     r AS (SELECT count(*) AS total_rxn FROM reaction)
SELECT
  r.total_rxn                                   AS "反应数",
  t.total_tags                                  AS "标签总数",
  j.links                                       AS "标签关联行数",
  j.used_tags                                   AS "被用到的标签数",
  t.total_tags - j.used_tags                    AS "孤儿标签数",
  round(100.0 * (t.total_tags - j.used_tags) / NULLIF(t.total_tags,0), 1) AS "孤儿占比%",
  round(j.links::numeric / NULLIF(r.total_rxn,0), 2) AS "每反应平均标签数"
FROM j, t, r;

\echo '-- 各子表是否有指向不存在父记录的行（正常应为 0） --'
SELECT
  (SELECT count(*) FROM reaction_pattern p
     WHERE NOT EXISTS (SELECT 1 FROM reaction r WHERE r.id = p."reactionId")) AS "孤儿pattern",
  (SELECT count(*) FROM molecule_role m
     WHERE NOT EXISTS (SELECT 1 FROM reaction_pattern p WHERE p.id = m."patternId")) AS "孤儿molecule_role",
  (SELECT count(*) FROM reaction_section s
     WHERE NOT EXISTS (SELECT 1 FROM reaction r WHERE r.id = s."reactionId")) AS "孤儿section",
  (SELECT count(*) FROM section_description d
     WHERE NOT EXISTS (SELECT 1 FROM reaction_section s WHERE s.id = d."sectionId")) AS "孤儿描述",
  (SELECT count(*) FROM "_ReactionToReactionTag" x
     WHERE NOT EXISTS (SELECT 1 FROM reaction r WHERE r.id = x."A")) AS "指向不存在反应的关联";
SQL
fi

# ------------------------------------------------------------ C. 备份时间线
echo
echo "=================== C. 历史备份里的行数时间线 ==================="

# 在任意格式的 dump 里数某张表的行数（自定义格式 / 纯文本 / gzip 都支持）
count_in_dump() {
  local f="$1" tbl="$2" tmp
  tmp="$(mktemp)"
  case "$(file -b "$f" 2>/dev/null)" in
    gzip*) gunzip -c "$f" > "$tmp" 2>/dev/null || { rm -f "$tmp"; echo "?"; return; } ;;
    *)     cp "$f" "$tmp" 2>/dev/null || { rm -f "$tmp"; echo "?"; return; } ;;
  esac
  if head -c 5 "$tmp" | grep -q 'PGDMP'; then
    pg_restore -a -t "$tbl" -f - "$tmp" 2>/dev/null \
      | awk '/^COPY /{f=1;next} /^\\\.$/{f=0} f{n++} END{print n+0}'
  else
    awk -v t="public.$tbl" '/^COPY /{ f=($2==t); next } /^\\\.$/{f=0} f{n++} END{print n+0}' "$tmp"
  fi
  rm -f "$tmp"
}

# 目标文件：命令行参数优先；否则扫描已知位置
if [ "$#" -gt 0 ]; then
  FILES=("$@")
else
  FILES=()
  while IFS= read -r f; do FILES+=("$f"); done < <(
    find /www -maxdepth 4 -type f \
         \( -name 'chemistry*.dump' -o -name 'chemistry*.sql' -o -name 'chemistry*.sql.gz' \) \
         -size +50k 2>/dev/null | sort
  )
fi

if [ "${#FILES[@]}" -eq 0 ]; then
  echo "  没找到备份文件。"
else
  printf '%-22s %8s %10s %10s %10s %10s\n' "文件/时间" "大小" "reaction" "pattern" "molecule_role" "tag"
  printf '%-22s %8s %10s %10s %10s %10s\n' "----------------------" "--------" "----------" "----------" "----------" "----------"
  for f in "${FILES[@]}"; do
    [ -f "$f" ] || continue
    when="$(date -r "$f" '+%m-%d %H:%M' 2>/dev/null)"
    size="$(du -h "$f" | cut -f1)"
    r=$(count_in_dump "$f" reaction)
    p=$(count_in_dump "$f" reaction_pattern)
    m=$(count_in_dump "$f" molecule_role)
    g=$(count_in_dump "$f" reaction_tag)
    printf '%-22s %8s %10s %10s %10s %10s  %s\n' "$when" "$size" "$r" "$p" "$m" "$g" "$f"
  done
fi

cat <<'EOF'

=================== 怎么解读 ===================
n_tup_del 很大而 n_live_tup 很小  → 这张表确实被批量删过（数字≈删了多少行）
孤儿标签占比极高                 → 反应被删、reaction_tag 留下（级联只删关联表）
备份时间线某一行骤降             → 删除发生在这一行对应的时间之后
注意：stats 只统计「统计基线之后」，基线被重置过就看不到更早的删除。
EOF

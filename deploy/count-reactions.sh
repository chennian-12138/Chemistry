#!/usr/bin/env bash
# ============================================================================
# 统计 reaction 数量 & 各种角色的 SMARTS 数量（只读查询）
#
#   sudo bash deploy/count-reactions.sh
#   或：DATABASE_URL="postgresql://chemapp:<密码>@localhost:5433/chemistry?schema=public" \
#         bash deploy/count-reactions.sh
#
# 注意：SQL 里 Prisma 生成的列名是 camelCase（"reactionId" / "patternId"），
#       PostgreSQL 必须加双引号；本文件用 <<'SQL' 原样传入，所以双引号不转义。
# ============================================================================
set -euo pipefail

URL="${DATABASE_URL:-}"
if [ -z "$URL" ] && [ -f /www/chemistry.env ]; then
  URL="$(grep -E '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL=' /www/chemistry.env \
        | tail -1 | cut -d= -f2- | tr -d '"'"'"' ')"
fi
: "${URL:?请设置 DATABASE_URL，或确保 /www/chemistry.env 存在}"

# psql(libpq) 不认 Prisma 的 ?schema=public，必须去掉
PGURL="${URL%%\?*}"
echo "库: $(printf '%s' "$URL" | sed -E 's#(://[^:/@]+:)[^@]+@#\1****@#g')"

psql "$PGURL" -X <<'SQL'
\echo ''
\echo '===== 1) 总览 ====='
SELECT
  (SELECT count(*) FROM reaction)                                         AS "反应词条总数",
  (SELECT count(*) FROM reaction WHERE status = 'APPROVED')               AS "其中已通过APPROVED",
  (SELECT count(*) FROM molecule_role WHERE role = '反应物')              AS "反应物SMARTS条数",
  (SELECT count(DISTINCT smarts) FROM molecule_role WHERE role = '反应物') AS "反应物SMARTS去重",
  (SELECT count(DISTINCT p."reactionId")
     FROM molecule_role m JOIN reaction_pattern p ON p.id = m."patternId"
     WHERE m.role = '反应物')                                             AS "含反应物的反应数",
  (SELECT count(*) FROM reaction r WHERE NOT EXISTS (
       SELECT 1 FROM reaction_pattern p JOIN molecule_role m ON m."patternId" = p.id
       WHERE p."reactionId" = r.id AND m.role = '反应物'))                AS "没有反应物的反应数";

\echo ''
\echo '===== 2) 三种角色分布 ====='
SELECT m.role                     AS "角色",
       count(*)                   AS "SMARTS条数",
       count(DISTINCT m.smarts)   AS "去重SMARTS",
       count(DISTINCT p."reactionId") AS "涉及反应数"
FROM molecule_role m
JOIN reaction_pattern p ON p.id = m."patternId"
GROUP BY m.role
ORDER BY 2 DESC;

\echo ''
\echo '===== 3) 出现最多的反应物 SMARTS ====='
SELECT smarts AS "SMARTS", count(*) AS "被几个反应用"
FROM molecule_role
WHERE role = '反应物'
GROUP BY smarts
ORDER BY 2 DESC
LIMIT 10;
SQL

#!/usr/bin/env bash
# ============================================================================
# 反应数据只读诊断（只 SELECT，绝不写库 / 不删数据）
#
# 在线上服务器上执行：
#   sudo bash deploy/diag-reactions.sh
#
# 或者指定要检查的库（默认自动读 /www/chemistry.env 里的 DATABASE_URL）：
#   DATABASE_URL="postgresql://chemapp:<密码>@localhost:5433/chemistry?schema=public" \
#     bash deploy/diag-reactions.sh
#
# 输出会告诉你 4 件事：
#   1) 表在不在、reaction 还有多少行
#   2) 数据是不是被换到了「另一个 PostgreSQL 实例 / 另一个库」
#   3) 后端接口现在到底返回什么
#   4) 服务器上有没有可用来恢复的备份
# ============================================================================
set -uo pipefail   # 故意不加 -e：诊断脚本必须一路跑到底

mask() { sed -E 's#(://[^:/@]+:)[^@]+@#\1****@#g'; }
hr() { printf '\n============================== %s ==============================\n' "$1"; }

# ---------- 0. 目标库 ----------
URL="${DATABASE_URL:-}"
if [ -z "$URL" ] && [ -f /www/chemistry.env ]; then
  URL="$(grep -E '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL=' /www/chemistry.env \
        | tail -1 | cut -d= -f2- | tr -d '"'"'"' ')"
fi
if [ -z "$URL" ]; then
  echo "[ERROR] 没读到 DATABASE_URL，请设置环境变量或检查 /www/chemistry.env" >&2
  exit 1
fi

# psql(libpq) 不认识 Prisma 的 ?schema=public 参数，去掉查询串再用
PGURL="${URL%%\?*}"
if [ "$PGURL" != "$URL" ]; then echo "(已自动去掉 psql 不认的 ?schema=... 参数)"; fi

hr "0. 目标数据库"
echo "DATABASE_URL = $(printf '%s' "$URL" | mask)"
if psql "$PGURL" -X -qAt -c 'select 1' >/dev/null 2>&1; then
  psql "$PGURL" -X -qAt -c "select 'db=' || current_database() || ' @ ' || coalesce(inet_server_addr()::text,'local') || ':' || inet_server_port()" 2>/dev/null \
    | sed 's/^/  已连通: /'
else
  echo "  ❌ 连不上！(凭据错 / 端口错 / 库不存在) —— 先确认这个 URL 是不是 App 真正在用的那个"
  psql "$PGURL" -X -qAt -c 'select 1' 2>&1 | head -3 | sed 's/^/     /'
fi

# ---------- 1. 表在不在 + 行数 ----------
hr "1. 反应相关表：存在性 + 行数"
psql "$PGURL" -X -q -c "select to_regclass('public.reaction') is not null as reaction_表存在;" 2>&1 | head -5
psql "$PGURL" -X -q -c "
SELECT c.relname AS 表名,
       (xpath('/row/c/text()',
              query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname),
                           false, true, '')))[1]::text::bigint AS 行数
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r' AND n.nspname = 'public'
  AND c.relname = ANY (ARRAY['reaction','reaction_pattern','reaction_section',
                             'section_reaction','section_description','reaction_tag',
                             'molecule_role','review','_ReactionToReactionTag','sync_word'])
ORDER BY 1;" 2>&1 | head -30

# ---------- 2. 审核状态分布 ----------
hr "2. reaction 按 status 分布（前端公开词典只显示 APPROVED！）"
psql "$PGURL" -X -q -c "SELECT status, count(*) AS 条数 FROM reaction GROUP BY status ORDER BY 2 DESC;" 2>&1 | head -12

# ---------- 3. 最近的数据 ----------
hr "3. 最近创建的 5 条反应"
psql "$PGURL" -X -q -c "SELECT id, left(name,24) AS 名称, status, \"createdAt\"::date AS 创建日 FROM reaction ORDER BY \"createdAt\" DESC LIMIT 5;" 2>&1 | head -12

# ---------- 4. 按作者 ----------
hr "4. 这些反应是谁的（authorId 对不上 user 表就会出现前端空列表）"
psql "$PGURL" -X -q -c "
SELECT COALESCE(u.email,'(作者不存在!)') AS 作者, r.status, count(*) AS 条数
FROM reaction r LEFT JOIN \"user\" u ON u.id = r.\"authorId\"
GROUP BY 1,2 ORDER BY 3 DESC LIMIT 15;" 2>&1 | head -22

# ---------- 5. 字段是否被 db push 改过 ----------
hr "5. reaction 表当前字段（和 prisma/schema/reactions.prisma 对比）"
psql "$PGURL" -X -q -c "SELECT ordinal_position AS 序, column_name AS 字段, data_type AS 类型, is_nullable AS 可空 FROM information_schema.columns WHERE table_schema='public' AND table_name='reaction' ORDER BY 1;" 2>&1 | head -20

# ---------- 6. 换库/换端口扫描：数据是不是在别的实例 ----------
hr "6. 扫描本机其它 PostgreSQL 端口/库，找出 reaction 数据到底在哪"
scan_creds() {
  local creds user pass
  creds="${URL#*://}"; creds="${creds%%@*}"
  user="${creds%%:*}"; pass="${creds#*:}"
  [ "$pass" = "$user" ] && pass=""
  for port in 5432 5433 5434 5435 5436 5437 5438 5439; do
    for db in chemistry chemistry_db chemapp postgres; do
      local reg
      reg="$(PGPASSWORD="$pass" psql -h 127.0.0.1 -p "$port" -U "$user" -d "$db" -X -qAt \
             -c "select to_regclass('public.reaction')" 2>/dev/null)" || continue
      case "$reg" in
        reaction)
          local n
          n="$(PGPASSWORD="$pass" psql -h 127.0.0.1 -p "$port" -U "$user" -d "$db" -X -qAt \
               -c 'select count(*) from reaction' 2>/dev/null)"
          echo "  ✅ $user@127.0.0.1:$port/$db  → reaction 有 ${n:-?} 行"
          ;;
        "")
          echo "  ·  $user@127.0.0.1:$port/$db  → 连上了，但没有 reaction 表"
          ;;
      esac
    done
  done
}
scan_creds

# root 时再用 peer 认证扫一遍 apt / 宝塔 的 PG 集群
if [ "$(id -u)" = "0" ] && command -v pg_lsclusters >/dev/null 2>&1; then
  pg_lsclusters -h 2>/dev/null | awk '{print $1" "$3}' | while read -r ver port; do
    for sock in /var/run/postgresql /tmp; do
      reg="$(sudo -u postgres psql -h "$sock" -p "$port" -d chemistry -X -qAt \
             -c "select to_regclass('public.reaction')" 2>/dev/null)" || continue
      [ "$reg" = "reaction" ] || continue
      n="$(sudo -u postgres psql -h "$sock" -p "$port" -d chemistry -X -qAt -c 'select count(*) from reaction' 2>/dev/null)"
      echo "  ✅ (peer) PG$ver $sock:$port/chemistry → reaction 有 ${n:-?} 行"
    done
  done
fi
# 宝塔面板 / docker 里的 PG 也顺手看一眼
command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}\t{{.Image}}' 2>/dev/null \
  | grep -i -E 'postgres|pg' | sed 's/^/  docker: /'

# ---------- 7. 后端接口现状 ----------
hr "7. 后端服务 + 前端真正调用的接口"
command -v systemctl >/dev/null 2>&1 && systemctl is-active chem-backend chem-python chem-frontend 2>&1 | sed 's/^/  /'
for ep in "http://127.0.0.1:8000/api/reactdic/search/keyword?term=&lang=zh" \
          "http://127.0.0.1:8000/api/reactdic/search/keyword?term=%E9%85%AE&lang=zh"; do
  code="$(curl -s -o /tmp/rd_diag.json -w '%{http_code}' --max-time 8 "$ep" 2>/dev/null)"
  echo "  HTTP $code  $ep"
  head -c 300 /tmp/rd_diag.json 2>/dev/null; echo
done
echo "  ---- backend 最近日志 ----"
command -v journalctl >/dev/null 2>&1 && journalctl -u chem-backend -n 25 --no-pager 2>/dev/null \
  | grep -iE 'error|does not exist|prisma|P20' | tail -10 | sed 's/^/  /'

# ---------- 8. 备份 ----------
hr "8. 服务器上可用于恢复的备份文件"
FIND_CMD=(find /www /tmp /root /home -maxdepth 3 -type f
          \( -name '*.dump' -o -name '*.dump.gz' -o -name '*.sql' -o -name '*.sql.gz' \) -size +100k)
if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1; then FIND_CMD=(sudo "${FIND_CMD[@]}"); fi
"${FIND_CMD[@]}" 2>/dev/null | head -20 | while read -r f; do
  printf '  %s  %s\n' "$(du -h "$f" | cut -f1)" "$f"
done
[ -f /www/chemistry.env ] && echo "  (DATABASE_URL 来源: /www/chemistry.env)"

echo
echo "============================== 结论怎么看 =============================="
echo "  reaction 行数 > 0，接口却 500/空  → 数据还在，是接口/审核状态/前端的问题"
echo "  reaction 行数 = 0，但别的端口/库有 → 数据没丢！App 连错库了，改 DATABASE_URL 指回去"
echo "  reaction 表不存在                    → 库被 db push 建成了空库，见第 8 节备份恢复"
echo "======================================================================="

#!/usr/bin/env bash
# 供升级、预检与备份脚本共用。宝塔的 Node 可能不在 sudo PATH 中。
chemistry_node() {
  local binary
  for binary in "${NODE_BIN:-}" "$(command -v node || true)" /www/server/nodejs/*/bin/node; do
    [[ -x "$binary" ]] || continue
    if "$binary" -e '
      const [major, minor] = process.versions.node.split(".").map(Number);
      process.exit((major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major >= 24 ? 0 : 1);
    '; then
      export PATH="$(dirname "$binary"):$PATH"
      return
    fi
  done
  echo "Prisma 7 需要 Node 20.19+、22.12+ 或 >=24，可设置 NODE_BIN 指定路径。" >&2
  return 1
}

chemistry_config() {
  local file="${CHEM_ENV_FILE:-/www/chemistry.env}"
  [[ -f "$file" ]] || { echo "找不到 $file" >&2; return 1; }
  # systemd EnvironmentFile 里的密码可能有 $、& 等字符，勿作为 shell 代码执行。
  local name value
  for name in DATABASE_URL BETTER_AUTH_URL NEXT_PUBLIC_BETTER_AUTH_URL; do
    value="$(env -u "$name" node --env-file="$file" -p 'process.env[process.argv[1]] || ""' "$name")"
    export "$name=$value"
  done
  : "${DATABASE_URL:?配置中缺少 DATABASE_URL}"
}

chemistry_database() {
  chemistry_node
  if [[ -z "${DATABASE_URL:-}" ]]; then chemistry_config; fi
  export DATABASE_URL
  # 移除仅 Prisma 识别的参数，保留 sslmode、host 等连接选项。
  local clean_url
  clean_url="$(node -e '
    const u = new URL(process.env.DATABASE_URL);
    if (!["postgres:", "postgresql:"].includes(u.protocol) || u.pathname.length < 2 ||
        (u.searchParams.get("schema") || "public") !== "public") {
      throw new Error("仅支持指定了库名的 PostgreSQL public 库");
    }
    for (const key of ["schema","connection_limit","pool_timeout","pgbouncer","statement_cache_size","socket_timeout"]) {
      u.searchParams.delete(key);
    }
    process.stdout.write(u.href);
  ')"
  DATABASE_URL="$clean_url"
  # 防止数据库密码出现在 psql 和 pg_dump 命令行中。
  PGPASSWORD="$(node -p 'decodeURIComponent(new URL(process.env.DATABASE_URL).password) || process.env.PGPASSWORD || ""')"
  PGURL="$(node -e 'const u = new URL(process.env.DATABASE_URL); u.password = ""; process.stdout.write(u.href)')"
  export PGPASSWORD
}

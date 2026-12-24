#!/usr/bin/env bash
# sudo bash deploy/upgrade.sh /www/wwwroot/chemistry-new [--check]
# 在独立目录中准备版本，停服后备份和迁移。任何失败都不会自动覆盖生产库。
set -euo pipefail
NEW_DIR="$(realpath -- "${1:?用法: sudo bash deploy/upgrade.sh <新目录> [--check]}")"
CURRENT=/www/wwwroot/current
SERVICES=(chem-frontend chem-backend chem-python)
[[ $# == 1 || ( $# == 2 && "$2" == --check ) ]] || { echo "仅支持可选参数 --check" >&2; exit 2; }
[[ "$EUID" == 0 ]] || { echo "请使用 sudo 运行" >&2; exit 1; }
[[ -L "$CURRENT" && -d "$CURRENT/backend" ]] || { echo "找不到旧版符号链接 $CURRENT，见 deploy/README.md" >&2; exit 1; }
PREVIOUS_DIR="$(realpath -- "$CURRENT")"
[[ "$PREVIOUS_DIR" != "$NEW_DIR" && "$NEW_DIR/" != "$PREVIOUS_DIR/"* ]] || {
  echo "请把新版本解压到旧目录之外的独立目录。" >&2; exit 1
}
[[ "${DB_PUSH:-0}" != 1 ]] || { echo "升级不再使用 DB_PUSH，请移除 DB_PUSH=1。" >&2; exit 1; }
for file in deploy/{runtime,backup-db,migrate-db,build-frontend}.sh deploy/systemd/{chem-frontend,chem-backend,chem-python}.service \
  backend/{package-lock.json,scripts/{apply-reaction-document.sql,apply-reaction-conditions.sql,migrate-deploy.ts,rag_pgvector.sql},data/subfields_filter.csv} \
  frontend/{pnpm-lock.yaml,vendor/kekule/package.json}; do
  [[ -s "$NEW_DIR/$file" ]] || { echo "新版本缺少 $file" >&2; exit 1; }
done
exec 9>/run/lock/chemistry-upgrade.lock
flock -n 9 || { echo "另一个升级正在进行。" >&2; exit 1; }
source "$NEW_DIR/deploy/runtime.sh"
chemistry_node
export CHEM_ENV_FILE=/www/chemistry.env NODE_ENV=production
chemistry_config
env -u BETTER_AUTH_SECRET -u NODE_ENV node --env-file="$CHEM_ENV_FILE" -e '
  if (!process.env.BETTER_AUTH_SECRET) throw new Error("缺少 BETTER_AUTH_SECRET，请保留旧密钥");
  if (process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
    throw new Error("请移除服务器配置中的非生产 NODE_ENV");
  }
'
export NEXT_PUBLIC_BETTER_AUTH_URL="${NEXT_PUBLIC_BETTER_AUTH_URL:-${BETTER_AUTH_URL:?缺少 BETTER_AUTH_URL}}"
for tool in psql pg_dump pg_restore curl npm systemctl; do command -v "$tool" >/dev/null; done
echo "当前 $PREVIOUS_DIR → 目标 $NEW_DIR"
echo "Node $(node -v)，前端 API $NEXT_PUBLIC_BETTER_AUTH_URL"

echo "==> [1/5] 安装后端依赖、生成 Prisma 客户端、只读预检"
cd "$NEW_DIR/backend"
npm ci --include=dev --no-audit --no-fund
node_modules/.bin/prisma generate
bash "$NEW_DIR/deploy/migrate-db.sh" --check
if [[ "${2:-}" == --check ]]; then exit 0; fi

echo "==> [2/5] 准备新版本独立的 Python 环境"
cd "$NEW_DIR/backend/python_service"
python="${PYTHON_BIN:-python3}"
if [[ -z "${PYTHON_BIN:-}" && -x /www/venvs/chem-python/bin/python ]]; then
  python=/www/venvs/chem-python/bin/python
fi
if ! "$python" -m venv .venv; then
  command -v virtualenv >/dev/null || { echo "请安装该 Python 版本对应的 python3-venv 或 virtualenv" >&2; exit 1; }
  virtualenv -p "$python" .venv
fi
.venv/bin/python -m pip install -r requirements.txt -i "${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"
.venv/bin/python -c 'import app, paper_fetcher, rdkit; print("RDKit", rdkit.__version__)'

echo "==> [3/5] 构建前端"
bash "$NEW_DIR/deploy/build-frontend.sh"

switch_release() {
  local staging
  staging="$(mktemp -d "$(dirname "$CURRENT")/.chemistry-current.XXXXXX")"
  ln -s -- "$1" "$staging/current"
  mv -Tf -- "$staging/current" "$CURRENT"
  rmdir -- "$staging"
}

wait_for_services() {
  local attempt service
  for ((attempt = 0; attempt < 45; attempt++)); do
    if curl -fs --max-time 3 -o /dev/null http://127.0.0.1:8000/api/health &&
       curl -fs --max-time 3 -o /dev/null http://127.0.0.1:5000/openapi.json &&
       curl -fs --max-time 3 -o /dev/null http://127.0.0.1:3000/; then
      for service in "${SERVICES[@]}"; do
        systemctl is-active --quiet "$service" || return 1
      done
      return 0
    fi
    sleep 1
  done
  return 1
}

# 保存原服务文件（包括符号链接），便于旧部署仍使用外置 Python 环境时恢复。
unit_dir=/etc/systemd/system
saved="$(mktemp -d /run/chemistry-units.XXXXXXXX)"
units=()
for service in "${SERVICES[@]}"; do
  units+=("$service.service")
  if [[ "$service" != chem-python ]]; then units+=("$service.service.d/node-path.conf"); fi
done
for file in "${units[@]}"; do
  if [[ -e "$unit_dir/$file" || -L "$unit_dir/$file" ]]; then
    mkdir -p "$saved/$(dirname "$file")"
    cp -a -- "$unit_dir/$file" "$saved/$file"
  fi
done
recover() {
  local status=$? file
  trap - EXIT INT TERM
  set +e
  echo "升级中断，恢复旧版 $PREVIOUS_DIR。已提交的数据库变更将保留。" >&2
  systemctl stop "${SERVICES[@]}"
  switch_release "$PREVIOUS_DIR" || echo "恢复 current 失败！" >&2
  for file in "${units[@]}"; do
    if [[ -e "$saved/$file" || -L "$saved/$file" ]]; then
      cp -aT --remove-destination -- "$saved/$file" "$unit_dir/$file"
    else
      rm -f -- "$unit_dir/$file"
    fi
  done
  systemctl daemon-reload
  systemctl start "${SERVICES[@]}" || echo "旧服务启动失败，请检查 journalctl。" >&2
  echo "旧服务文件保存在 $saved。请核对服务状态后再开放写入。" >&2
  exit "$status"
}

echo "==> [4/5] 暂停服务，保留上传文件，备份并迁移数据库"
trap recover EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
systemctl stop "${SERVICES[@]}"
if [[ -d "$PREVIOUS_DIR/backend/uploads" ]]; then
  if [[ -L "$NEW_DIR/backend/uploads" ]]; then
    [[ "$NEW_DIR/backend/uploads" -ef "$PREVIOUS_DIR/backend/uploads" ]] || {
      echo "新旧 uploads 链接指向不同位置，请核对。" >&2; exit 1
    }
  elif [[ -L "$PREVIOUS_DIR/backend/uploads" && ! -e "$NEW_DIR/backend/uploads" ]]; then
    ln -s -- "$(realpath -- "$PREVIOUS_DIR/backend/uploads")" "$NEW_DIR/backend/uploads"
  else
    mkdir -p "$NEW_DIR/backend/uploads"
    cp -a -- "$PREVIOUS_DIR/backend/uploads/." "$NEW_DIR/backend/uploads/"
  fi
fi
bash "$NEW_DIR/deploy/migrate-db.sh" --apply

echo "==> [5/5] 切换 current 并检查三个服务"
switch_release "$NEW_DIR"
node_dir="$(dirname "$(command -v node)")"
for service in "${SERVICES[@]}"; do
  unit="$unit_dir/$service.service"
  ln -sfnT -- "$CURRENT/deploy/systemd/$service.service" "$unit"
  if [[ "$service" != chem-python ]]; then
    install -d "$unit.d"
    printf '[Service]\nEnvironment="PATH=%s:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin"\n' "$node_dir" > "$unit.d/node-path.conf"
  fi
done
systemctl daemon-reload
for service in "${SERVICES[@]}"; do
  systemctl is-enabled --quiet "$service" || systemctl enable "$CURRENT/deploy/systemd/$service.service"
done
systemctl start "${SERVICES[@]}"
wait_for_services || { echo "新版本未通过服务检查。" >&2; exit 1; }
trap - EXIT INT TERM
rm -r -- "$saved"
echo "部署完成，当前版本 $NEW_DIR。请保留旧版 $PREVIOUS_DIR 和迁移备份，完成验收后再清理。"

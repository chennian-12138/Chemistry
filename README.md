# Chemistry

化学科研平台：反应词条库 + 论文检索 + AI 聊天（RAG 教材检索）+ 逆合成等。

## 项目结构

```
.
├── backend/            # Express 5 + Prisma 7 + better-auth（端口 8000）
│   ├── python_service/ # FastAPI + RDKit（端口 5000，被后端 HTTP 调用）
│   ├── prisma/         # 数据库模型（schema/*.prisma）
│   ├── scripts/        # 数据管道/工具脚本
│   └── lib/            # env / prisma / auth / rag 等核心模块
├── frontend/           # Next.js 16 + pnpm + Tailwind（端口 3000）
├── hcqr.js/            # 基于 Kekule.js 的 React 化学编辑器与 Viewer
├── deploy/             # 打包、升级、迁移、备份、恢复和 systemd 服务
├── deploy.sh           # 仅首次安装使用
└── docker-compose.yml  # 容器化部署参考（当前生产用原生 systemd 部署）
```

## 技术栈

| 组件 | 技术 |
|---|---|
| 前端 | Next.js 16, React 19, pnpm, TailwindCSS 4 |
| 后端 | Express 5, TypeScript, Prisma 7 (pg adapter) |
| 认证 | better-auth（邮箱 OTP 验证码 + GitHub OAuth） |
| 数据库 | PostgreSQL 16 + pgvector（RAG 向量检索） |
| 模型 | DeepSeek（对话，OpenAI 兼容）、SiliconFlow bge-m3（embedding） |
| 化学计算 | RDKit（python_service，分子/逆合成/论文抓取） |
| 化学编辑与预览 | [hcqr.js](hcqr.js/README.md) · [界面与兼容性验证](docs/hcqr.md) |

---

## 本地开发

### 1. 数据库

本机 PostgreSQL 16 + pgvector 扩展：

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

### 2. 后端

```bash
cd backend
npm ci --include=dev
cp .env.example .env.development   # 填入真实值
npx prisma generate        # 生成 Prisma Client（输出到 backend/generated）
npm run dev                # 同时启动 Node(8000) + Python(5000)
```

### 3. 前端

```bash
cd frontend
pnpm install               # 或使用 npm install
cp .env.example .env.development   # NEXT_PUBLIC_BETTER_AUTH_URL=http://localhost:8000
pnpm dev                   # http://localhost:3000
```

### 4. 本地编辑器依赖

仓库已包含 `hcqr.js` 源码以及前端依赖的本地编辑器包：

- `frontend/vendor/hcqr.js-1.0.0-beta.8.tgz`：当前前端使用的构建产物
- `frontend/vendor/kekule`：本地 Kekule 依赖

克隆仓库后无需预先构建编辑器，直接安装前端依赖即可。若修改了 `hcqr.js`，请按 [hcqr.js/README.md](hcqr.js/README.md) 构建并在 `hcqr.js` 目录执行 `npm pack`，将新生成的 tgz 放入 `frontend/vendor/`，同步更新 `frontend/package.json` 与 `frontend/pnpm-lock.yaml`，并更新 `.gitignore` 中放行的版本号。

### 环境变量加载规则

后端按 `NODE_ENV` 选择环境文件（见 `lib/env.ts`）：

- `NODE_ENV` 未设置 / `development` → `.env.development`
- `NODE_ENV=production` → `.env.production`
- `.env` 作为兜底（不覆盖上述文件）

> ⚠️ 所有命令（`prisma`、启动脚本）都要保证 `NODE_ENV` 正确，否则加载错环境文件会报 `Cannot resolve environment variable: DATABASE_URL`。

---

## 生产部署（原生 systemd，无 Docker / 无宝塔）

### 现有服务器升级

**本次版本必须先迁移旧库。** 请按 [更新、验收与回退指南](deploy/README.md) 操作。升级脚本读取服务器当前数据，不需要把 `chemistry_20261023_120207.sql.gz` 导回线上。

```bash
# 本地项目根目录，打包当前工作区（包括未提交的代码及编辑器安装包）
# 如果使用已生成的同名包，直接执行下一行 scp。代码更改后请换一个新版本名打包。
bash deploy/package.sh deploy/dist/chemistry-20261220-hcqr-beta8.tar.gz
scp deploy/dist/chemistry-20261220-hcqr-beta8.tar.gz{,.sha256} 用户名@服务器:/tmp/

# 服务器，使用新目录，保留旧版本
cd /tmp
sha256sum -c chemistry-20261220-hcqr-beta8.tar.gz.sha256 &&
  sudo mkdir /www/wwwroot/chemistry-20261220-hcqr-beta8 &&
  sudo tar -xzf chemistry-20261220-hcqr-beta8.tar.gz --no-same-owner -C /www/wwwroot/chemistry-20261220-hcqr-beta8
cd /www/wwwroot/chemistry-20261220-hcqr-beta8
sudo bash deploy/upgrade.sh "$PWD" --check
# 确认目标库、冲突报告和维护窗口，执行正式更新
sudo bash deploy/upgrade.sh "$PWD"
```

脚本先构建，再短暂停服，自动备份并在一个事务内完成正文 v3、条件 v4 和旧云草稿迁移。安装前保留 `/www/chemistry.env` 和 `/www/wwwroot/current` 指向的旧版。备份与报告在 `/www/backup/database/migrations/`。服务检查失败会尝试恢复旧版程序，已提交的数据库变更需要按指南另行回退。

### 全新机器一键安装

```bash
git clone "你的仓库地址" Chemistry && cd Chemistry
sudo bash deploy.sh
```

交互式提示输入域名，其余自动完成：Node/pnpm/PostgreSQL16+pgvector/Nginx 安装、建库授权、后端 + Python(RDKit) + 前端依赖与构建、3 个 systemd 服务、Nginx 反代。

常用变体：

```bash
# 从旧库迁移数据（先在旧机器导出，再传到服务器）
pg_dump -h localhost -U postgres -d chemistry -Fc -f chemistry_dump.dump && gzip chemistry_dump.dump
scp chemistry_dump.dump.gz root@服务器:/tmp/
sudo DUMP_FILE=/tmp/chemistry_dump.dump.gz bash deploy.sh

# 域名由学校网关/前置代理转发 HTTPS（无需本机证书）
sudo SKIP_HTTPS=1 bash deploy.sh

# 用宝塔/其他反代，跳过本机 Nginx
sudo SKIP_NGINX=1 bash deploy.sh

# 非交互（全部用环境变量传入）
sudo DOMAIN=chem.example.com DB_PASSWORD=xxx LLM_API_KEY=xxx SILICONFLOW_API_KEY=xxx SMTP_PASS=xxx bash deploy.sh
```

> 部署完成后仍需手动补充 `backend/.env.production` 里的 API Key（DeepSeek / SiliconFlow / SMTP 授权码），补完 `systemctl restart chem-backend`。

### 手动部署步骤

### 架构

```
浏览器 → 域名(HTTPS) → Nginx (80/443)
   ├── /api/*     → 后端 Express (127.0.0.1:8000)
   ├── /uploads/* → 后端静态文件 (127.0.0.1:8000)
   └── /          → 前端 Next.js (127.0.0.1:3000)
后端(8000) → PostgreSQL (127.0.0.1:5433) + python_service (127.0.0.1:5000)
```

### 1. 上传代码

在本地使用 `bash deploy/package.sh`，上传生成的压缩包和校验文件。按[更新指南](deploy/README.md)中的方式校验并解压。以下手动安装示例使用目录 `/www/wwwroot/chemistry`。

### 2. 服务器基础环境

```bash
# 安装 Node 22 和 Python 虚拟环境支持，前端构建脚本会选择项目锁定的 pnpm
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs python3-venv nginx certbot python3-certbot-nginx
```

### 3. 数据库（PostgreSQL 16 + pgvector）

```bash
sudo apt install -y postgresql-16 postgresql-16-pgvector
sudo systemctl enable --now postgresql
```

已有服务器请用上面的升级流程。手动新建实例时，先创建应用角色、由应用角色拥有的空库和 pgvector 扩展。按实际端口调整以下示例。

```bash
sudo -u postgres createuser -p 5433 -P chemapp
sudo -u postgres createdb -p 5433 -O chemapp chemistry
sudo -u postgres psql -p 5433 -d chemistry -c 'CREATE EXTENSION vector;'
```

> 多实例排查：`pg_lsclusters` 看 apt 集群；`ss -tlnp | grep 543[0-9]` 看所有 PG。宝塔自带的 PG 端口可能是 5432，apt 的是 5433，别连错。

### 4. 后端 + Python 服务

```bash
cd /www/wwwroot/chemistry/backend/python_service
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
```

`backend/.env.production` 中的关键项如下。

```ini
DATABASE_URL="postgresql://chemapp:强密码@localhost:5433/chemistry?schema=public"
BETTER_AUTH_SECRET=<openssl rand -base64 32>
BETTER_AUTH_URL=https://你的域名
FRONTEND_URL=https://你的域名
API_URL=https://你的域名            # avatar 图片 URL 依赖它
PYTHON_URL=http://127.0.0.1:5000
RDKIT_PYTHON_PATH=/www/wwwroot/chemistry/backend/python_service/.venv/bin/python
LLM_API_KEY=你的DeepSeekKey
SILICONFLOW_API_KEY=你的SiliconFlowKey   # RAG 必配
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_USER=你的QQ邮箱
SMTP_PASS=你的授权码
```

在上面配置的**新空库**中选择一种初始化方式。已有备份时由应用账号恢复，保证后续能更新表结构。

```bash
cd /www/wwwroot/chemistry
export NODE_ENV=production CHEM_ENV_FILE="$PWD/backend/.env.production"
source deploy/runtime.sh
chemistry_node
chemistry_config
(cd backend && npm ci --include=dev && node_modules/.bin/prisma generate)

# 二选一。导入旧备份，或仅在全新空库首次建表
bash deploy/restore-db.sh /tmp/chemistry_20261023_120207.sql.gz
# (cd backend && node_modules/.bin/prisma db push)

bash deploy/migrate-db.sh --apply
```

### 5. 前端

```bash
cd /www/wwwroot/chemistry/frontend
cat > .env.production << 'EOF'
NEXT_PUBLIC_BETTER_AUTH_URL=https://你的域名
FRONTEND_URL=https://你的域名
EOF
NEXT_PUBLIC_BETTER_AUTH_URL=https://你的域名 bash ../deploy/build-frontend.sh
```

> ⚠️ `NEXT_PUBLIC_` 变量**构建时打进 JS 包**，改了必须重新 `pnpm build`。

### 6. systemd 托管（3 个服务）

`/etc/systemd/system/chem-backend.service`：

```ini
[Unit]
Description=Chemistry Backend
After=network.target postgresql.service

[Service]
Type=simple
WorkingDirectory=/www/wwwroot/chemistry/backend
Environment=NODE_ENV=production
ExecStart=<node真实路径> /www/wwwroot/chemistry/backend/node_modules/.bin/tsx src/app.ts
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/chem-python.service`：

```ini
[Unit]
Description=Chemistry RDKit Python Service
After=network.target

[Service]
Type=simple
WorkingDirectory=/www/wwwroot/chemistry/backend/python_service
EnvironmentFile=/www/wwwroot/chemistry/backend/.env.production
ExecStart=/www/wwwroot/chemistry/backend/python_service/.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 5000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/chem-frontend.service`：

```ini
[Unit]
Description=Chemistry Frontend
After=network.target

[Service]
Type=simple
WorkingDirectory=/www/wwwroot/chemistry/frontend
# ⚠️ 不用 pnpm start（有兼容问题），直接 node 跑 next 二进制：
ExecStart=<node真实路径> /www/wwwroot/chemistry/frontend/node_modules/next/dist/bin/next start -p 3000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now chem-python chem-backend chem-frontend
```

> node 真实路径：`readlink -f $(which node)`（宝塔装的 Node 在 `/www/server/nodejs/vXX/bin/node`，不是 `/usr/local/bin/node`）。

### 7. Nginx 反代 + HTTPS

`/etc/nginx/sites-available/chemistry`（或宝塔站点配置文件）：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name 你的域名;
    client_max_body_size 6m;

    location /uploads/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
    }

    # API：SSE 流式必须关缓冲！
    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 300s;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/chemistry /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d 你的域名   # 自动 HTTPS + 续期
```

### 8. 验收

- `https://你的域名` 打开前端
- 注册/登录（验证 SMTP）
- AI 聊天（验证 DeepSeek + SSE 流式）
- 聊化学问题（验证 RAG 检索）
- 反应库/论文页（验证 python_service）

---

## 日常更新和备份

每次发布都使用新目录，执行[升级流程](deploy/README.md)。保留旧代码、环境配置和备份，验收后再清理。生产升级不要执行 `prisma db push` 或 `--accept-data-loss`，这会影响由 SQL 维护的 pgvector 索引。

```bash
# 手动备份，默认保留最近 14 份日常备份
sudo bash /www/wwwroot/current/deploy/backup-db.sh

# 每日凌晨 3 点自动备份
sudo crontab -e
# 0 3 * * * /bin/bash /www/wwwroot/current/deploy/backup-db.sh >> /var/log/chemistry-backup.log 2>&1
```

## 运维命令速查

```bash
systemctl status chem-backend chem-frontend chem-python   # 服务状态
journalctl -u chem-backend -f    # 实时日志（前端/后端/python 同理）
ss -tlnp | grep -E ':(3000|5000|8000|5433)'   # 端口监听检查
```

## 常见问题

| 现象 | 原因 | 解法 |
|---|---|---|
| npm 超时 | 国内网络 | `npm config set registry https://registry.npmmirror.com` |
| 500 / 循环重启 | 残留进程占端口 | `ss -tlnp | grep 端口` → `kill pid` |
| `permission denied for table` | 表 owner 是 postgres | 核对账号、库名和[表权限](deploy/README.md) |
| 前端 500 | `pnpm start` 兼容问题 | systemd 里直接 `node .../next start` |
| 改环境变量不生效 | `NEXT_PUBLIC_` 打进包 | 改完必须 `pnpm build` |
| 聊天不流式 | Nginx 缓冲 | `proxy_buffering off;` |
| `Cannot resolve env: DATABASE_URL` | NODE_ENV 不对 | `export NODE_ENV=production` 再跑 |

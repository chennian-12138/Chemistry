# Chemistry 服务器更新指南

本次升级适用于使用 `/www/chemistry.env`、`/www/wwwroot/current` 和三个 systemd 服务的现有服务器。**直接迁移服务器当前数据库**，保留 10 月 23 日之后的新数据。`chemistry_20261023_120207.sql.gz` 用于核对旧结构和本地演练，正常升级无需上传或导入它。

## 1. 准备发布包

在本地项目根目录执行。下面以 `chemistry-20261220-hcqr-beta8` 为版本名，再次发布请换一个新名字。

```bash
bash deploy/package.sh deploy/dist/chemistry-20261220-hcqr-beta8.tar.gz
scp deploy/dist/chemistry-20261220-hcqr-beta8.tar.gz{,.sha256} 用户名@服务器:/tmp/
```

如果已有同名包，可直接上传已有的包和校验文件，或换名重新打包。打包读取当前工作区，包括未提交的代码、两个锁文件、迁移 SQL、后端数据 CSV、`frontend/vendor/kekule` 和当前 `hcqr.js-1.0.0-beta.8.tgz`。数据库备份、环境文件、用户上传、开发依赖目录、编辑器源码仓库均不进包。服务器无需重新编译编辑器。

在服务器上校验并解压。新目录要与当前版本分开。

```bash
cd /tmp
sha256sum -c chemistry-20261220-hcqr-beta8.tar.gz.sha256 &&
  sudo mkdir /www/wwwroot/chemistry-20261220-hcqr-beta8 &&
  sudo tar -xzf chemistry-20261220-hcqr-beta8.tar.gz --no-same-owner -C /www/wwwroot/chemistry-20261220-hcqr-beta8
cd /www/wwwroot/chemistry-20261220-hcqr-beta8
readlink -f /www/wwwroot/current
```

## 2. 升级前检查

- 记下上一步的旧版路径，保留旧代码和 Python 环境。服务器需有 Bash、curl、flock、Node.js、npm、Python 3.10+ 和对应的 venv 或 virtualenv、PostgreSQL 16 客户端及已启用 pgvector 的数据库。建议使用 Node 22.12+ 的 22.x，或 Node 24。Prisma 7 也支持 20.19+ 的 20.x。
- 确认 `/www/chemistry.env` 中的 `DATABASE_URL` 是目标库，注意端口、库名和 `schema=public`。保留原来的 `BETTER_AUTH_SECRET`、`BYOK_SECRET`（若已配置）、域名和其他服务密钥。设置 `BETTER_AUTH_URL`、`FRONTEND_URL`、`API_URL`。前端构建优先取 `NEXT_PUBLIC_BETTER_AUTH_URL`，缺省使用 `BETTER_AUTH_URL`。不要把开发环境文件复制到新目录。
- PostgreSQL 应用账号需要对相关表有所有权、能在 public 建表，并能完整备份数据库。核对 `df -h /www`，为构建、独立虚拟环境和全库备份留出空间。备份目录默认是 `/www/backup/database`，可在 sudo 后加 `env BACKUP_DIR=/其他目录`。
- 建议在 Nginx 站点的 `server` 中设置 `client_max_body_size 6m;`，避免带反应式的正文被代理拒绝。后端 JSON 请求上限为 5 MB。更改后运行 `sudo nginx -t && sudo systemctl reload nginx`。
- 如果旧机器由根目录 `deploy.sh` 安装，只有固定路径和 `backend/.env.production`，先在**确认两个目标都不存在**时完成一次性准备。已有统一配置和链接的机器跳过这一步。

```bash
OLD=/www/wwwroot/chemistry  # 改成原项目目录
sudo test ! -e /www/chemistry.env && sudo install -m 600 "$OLD/backend/.env.production" /www/chemistry.env
sudo ln -sT "$OLD" /www/wwwroot/current
```

在**新目录**中预检。它会安装新目录的后端依赖、生成 Prisma Client，并在数据库只读快照中检查转换。旧服务继续运行。正式升级也会自动执行预检。

```bash
cd /www/wwwroot/chemistry-20261220-hcqr-beta8
sudo bash deploy/upgrade.sh "$PWD" --check
```

核对目标库、端口、账号、数量和输出的 `report.json`。其中 `conflicts` 记录反应 ID、字段、所有候选值和最终采用的值。若提示角色没有表所有权，请先看下方的权限处理。预检不执行 DDL，正式执行时数据库还会检查建表、索引和锁等权限。

## 3. 正式更新

选择维护窗口。建议先在入口临时限制外部写入，暂停其他导入任务，直到验收或回退完成。无需单独执行历史 v3 脚本、`DB_PUSH=1`、`prisma db push` 或导入旧备份。

```bash
cd /www/wwwroot/chemistry-20261220-hcqr-beta8
sudo bash deploy/upgrade.sh "$PWD"
```

1. 在新目录执行 `npm ci --include=dev`、Prisma 生成和只读预检。使用独立的 `backend/python_service/.venv` 安装 RDKit 2025.9.5，保留旧版外置环境。前端用锁定的 pnpm 版本安装并构建。此阶段失败，旧服务继续运行。
2. 暂停三个服务，复制旧版 `backend/uploads`（含头像），已有的共享目录链接可沿用。自动执行 `deploy/migrate-db.sh --apply`，先用 pg_dump 备份整个数据库并校验，失败即中止。备份和报告在 `/www/backup/database/migrations/<时间.随机串>/`，包含 `.dump`、`.dump.sha256` 和 `report.json`。独立迁移备份不参与日常轮转，请保留到验收完成并另存一份。
3. 在同一事务内执行增量 SQL、正文与条件回填、云草稿转换、索引和数量检查。发生错误时事务回滚，脚本尝试恢复旧服务。成功后切换 `current`，检查前端、后端数据库访问和 Python 三个服务。**服务检查失败会尝试切回旧目录和服务配置，已经提交的数据库变更仍保留。**
4. 保存终端输出中的旧版目录、备份路径和报告。构建失败可在未上线的新目录修复后重跑。升级成功后下一次发布应使用另一个目录。

## 4. 迁移结果与验收

| 项目         | 处理方式                                                                                                                     | 10 月 23 日备份演练                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 正文         | 补齐 `reaction` 的 11 列。按小节 ID 组装文档，转换 v2 小节容器，保留已有有效 v3 正文，生成 `contentText`。正文版本仍为 3 | 89 条反应，152 个小节，89 篇正文               |
| 反应式与出处 | 原样保留非空 Kekulé JSON，按原小节关联参考出处，没有图的出处留在小节末尾                                                    | 187 张有效图，8 个空画布留在旧表，2 条无图出处 |
| 条件         | v4 使用 `reaction_condition`。优先取旧反应固定列，再按小节 ID 取第一个非空且非 `-` 的值。保留已有条件，不覆盖自定义项    | 写入 106 条，9 条反应有 14 个字段冲突          |
| 云草稿       | 对只有旧小节的草稿追加正文、版本和条件数组，保留原始小节、审核信息和修改时间。浏览器本地草稿在打开时兼容转换                 | 874 份                                         |
| 其他数据     | 保留旧小节表、旧条件列、作者、审核状态、标签、SMARTS、账号、文献及向量。保留或补建 HNSW 索引                                 | 10 条通过、77 条待审、2 条拒绝，996 条向量     |

以上只是旧备份基线，生产数量以本次报告为准。`_chemistry_migrations` 记录首次条件回填，重跑不会重复添加，也不会给已经清空条件的 v3 正文重新填旧值。已有非法正文、图文转换校验失败或不支持的未来版本会中止升级，请按提示的记录 ID 定位。

```bash
readlink -f /www/wwwroot/current
sudo systemctl is-active chem-backend chem-python chem-frontend
curl -fsS http://127.0.0.1:8000/api/health
curl -fsS -o /dev/null http://127.0.0.1:5000/openapi.json
curl -fsS -o /dev/null http://127.0.0.1:3000/
sudo journalctl -u chem-backend -u chem-python -u chem-frontend -n 80 --no-pager
sudo bash /www/wwwroot/current/deploy/migrate-db.sh --check
```

最后一次预检应显示 `updated`、`conditionsAdded`、`draftsUpdated` 均为 0。登录网站，抽看有多张图和条件冲突的反应、审核详情、旧草稿及头像。确认正文能编辑、预览、搜索，反应式能打开。完成验收后再恢复外部写入。

## 5. 失败处理和回退

- **预检失败或构建失败**。按错误修复后重试。若 sudo 找不到合适的 Node，使用 `sudo env NODE_BIN=/www/server/nodejs/v22.18.0/bin/node bash deploy/upgrade.sh "$PWD"`，路径换成实际安装位置。Python 解释器可通过 `PYTHON_BIN` 指定。
- **表所有者为 postgres**。旧的 GRANT 授权无法让应用账号修改表结构。先运行 `sudo bash deploy/backup-db.sh`，然后由数据库管理员核对目标库与表所有者。下面仅适用于本机独立的 Chemistry 数据库，按实际端口、库名和应用角色修改。仅转交确属本应用且预检提示需要的表。

```bash
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -p 5433 -d chemistry <<'SQL'
BEGIN;
GRANT USAGE, CREATE ON SCHEMA public TO chemapp;
ALTER TABLE public.reaction OWNER TO chemapp;
ALTER TABLE public.reaction_tag OWNER TO chemapp;
ALTER TABLE public.reaction_pattern OWNER TO chemapp;
ALTER TABLE public.molecule_role OWNER TO chemapp;
ALTER TABLE public.section_description OWNER TO chemapp;
ALTER TABLE public.rag_chunk OWNER TO chemapp;
ALTER TABLE IF EXISTS public.reaction_condition OWNER TO chemapp;
COMMIT;
SQL
```

- **事务中失败**。核对 `current` 和三个服务的状态。迁移未提交时，旧数据和表结构仍在。修复问题后重新预检。
- **已提交后需回退**。保持维护状态，避免旧代码与新代码交替写入。旧版本依赖旧小节，无法看到新版本保存的全部内容。若已有新写入，请先单独备份现库并核对差异，再决定如何合并。要精确回到升级前，使用**本次停服后生成的备份**恢复到另一个新库，保留当前库。

下面示例假设 PostgreSQL 端口 5433、账号 chemapp。请替换路径、库名和端口。恢复工具要求显式指定空库地址，支持 `.sql.gz`（无 owner 的 pg_dump 纯文本）、`.dump` 和 `.dump.gz`，只使用可信备份。

```bash
sudo systemctl stop chem-frontend chem-backend chem-python
sudo -u postgres createdb -p 5433 -O chemapp chemistry_restore
sudo -u postgres psql -p 5433 -d chemistry_restore -c 'CREATE EXTENSION vector;'
cd /www/wwwroot/chemistry-20261220-hcqr-beta8
sudo env RESTORE_DB=chemistry_restore bash deploy/restore-db.sh /www/backup/database/migrations/替换为本次目录/替换为备份文件.dump
sudoedit /www/chemistry.env
```

恢复成功并核对数量后，把 `DATABASE_URL` 的库名改为 `chemistry_restore`，保留端口、密码和其他参数。使用原来带 `deploy/systemd` 和统一环境文件的旧版时，执行以下命令。如果脚本已自动切回旧版，跳过切链接。旧版直接使用 `backend/.env.production` 的机器也要相应更新该文件，并恢复原服务配置。

```bash
OLD=/www/wwwroot/替换为旧目录名
sudo ln -sfnT "$OLD" /www/wwwroot/current
sudo systemctl daemon-reload
sudo systemctl start chem-python chem-backend chem-frontend
sudo systemctl status chem-backend chem-python chem-frontend --no-pager
```

## 6. 独立工具和首次安装

- 仅预览迁移可在已安装依赖的新目录运行 `sudo bash deploy/migrate-db.sh`。单独执行 `--apply` 仍会备份，但不管理服务，请先停止所有写入。指定 `DATABASE_URL` 可针对独立测试库运行，否则从 `/www/chemistry.env` 读取。
- 日常备份使用 `sudo bash deploy/backup-db.sh`，默认保留 14 份。可通过 `sudo env KEEP=30 PLAIN=1 bash deploy/backup-db.sh` 额外输出纯文本压缩备份。
- 仅构建前端使用 `NEXT_PUBLIC_BETTER_AUTH_URL=https://chem.example.com bash deploy/build-frontend.sh`。Docker 构建可在源码仓库根目录运行 `NEXT_PUBLIC_BETTER_AUTH_URL=https://chem.example.com docker compose build frontend`。
- 全新 Ubuntu / Debian 机器在项目根目录执行 `sudo env DOMAIN=chem.example.com bash deploy.sh`。如需从旧库重建，在命令里追加环境变量 `DUMP_FILE=/绝对路径/chemistry_20261023_120207.sql.gz`，放在 `bash` 前面。仅首次空库建表使用 Prisma db push，导入备份后走同一套增量迁移。反向代理和密钥配置见[项目 README](../README.md)。

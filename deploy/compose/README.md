# Docker Compose 部署

## 服务

| 服务 | 说明 |
| --- | --- |
| `caddy` | 反向代理，对外 80/443（可改端口） |
| `api` | NestJS API + 静态前端 |
| `worker` | 定时队列 + 脚本执行 |
| `postgres` | PostgreSQL 16，持久化卷 |
| `yyb-go` | 可选，也可以连接外部 YYB |

## 快速启动

NAS 图形界面（推荐，无需 SSH 或 `.env`）：

1. 下载 [`docker-compose.nas.yml`](docker-compose.nas.yml)。
2. 在群晖 Container Manager、飞牛 Docker、威联通 Container Station 或 Portainer 中新建 Compose 项目并粘贴内容。
3. 可以直接启动；`AUTH_SESSION_SECRET` 会自动生成。需要时再设置 `POSTGRES_PASSWORD`、`APP_URL`、`YYB_DOCKER_NETWORK`；`APP_ENCRYPTION_KEY` 默认留空（不加密）。

NAS 开放 SSH 时，也可以运行一键脚本（可选）：

```bash
mkdir -p free-welfare && cd free-welfare
curl -fsSLO https://raw.githubusercontent.com/haikuotianko/free-welfare/main/deploy/compose/install.sh
bash install.sh
```

脚本会生成 `.env`、创建 `qinglong_default` 网络并启动服务。打开 `http://服务器IP:31888`。

需要源码构建时，仓库根目录已提供 `Dockerfile` 和 `docker-compose.yml`：

```bash
cp deploy/compose/.env.example deploy/compose/.env
# 编辑 deploy/compose/.env：加密密钥、数据库密码、YYB 地址/token、APP_URL
# Free Welfare 与 YYB 共用网络，默认 qinglong_default
docker network inspect qinglong_default >/dev/null 2>&1 || docker network create qinglong_default
docker compose up -d --build
```

根目录的 `docker-compose.yml` 通过 Compose `include` 引用本目录的 `docker-compose.yml`，需要 Docker Compose v2.20+；旧版本仍可使用：

```bash
docker compose -f deploy/compose/docker-compose.yml up -d --build
```

YYB-Go-Enhanced 需要单独部署，并与本项目的 `api`/`worker` 加入同一个 Docker 网络。默认网络名 `qinglong_default`，可在环境变量或 `.env` 中用 `YYB_DOCKER_NETWORK` 修改。部署说明：<https://github.com/525815266/YYB-Go-Enhanced>。

- 首次启动/升级会自动执行 `prisma migrate deploy`。
- 数据目录：仓库根目录 `data/`。
- 数据库卷：`pgdata`。
- 只暴露 Caddy 的 80/443 和 API 的 31888 端口；生产环境建议只保留 Caddy，或由自己的反向代理接管。

## 使用预构建镜像（NAS / 服务器）

镜像由 GitHub Actions 构建并推送到：

```text
ghcr.io/haikuotianko/free-welfare:latest
```

```bash
docker compose -f deploy/compose/docker-compose.yml pull
docker compose -f deploy/compose/docker-compose.yml up -d --no-build
```

NAS 请使用 [`docker-compose.nas.yml`](docker-compose.nas.yml)，它默认把数据绑定到 Compose 文件同目录的 `./data` 和 `./postgres`，也可以用 `FW_DATA_DIR` / `FW_PG_DIR` 指定绝对路径。具体步骤见 [26 部署方式](../../docs/26-deployment.md)。

## 端口

在 `.env` 中修改：

```ini
CADDY_HTTP_PORT=80
CADDY_HTTPS_PORT=443
API_HOST_PORT=31888
APP_PORT=3000
```

NAS 上 80/443 常被系统占用，可改成 `8080` / `8443`。`APP_PORT` 是容器内端口，一般不改；`API_HOST_PORT` 是宿主机端口。

## 数据与备份

- `./postgres`：PostgreSQL（NAS Compose 绑定目录）
- `./data`：脚本、日志、artifacts、uploads、`secrets.env`
- `.env`

旧版 NAS Compose 使用 `fw-pgdata` / `fw-data` 命名卷，升级时先把卷内容复制到 `./postgres` 和 `./data`，不要直接删除卷。

备份：

```bash
docker exec -t <postgres容器> pg_dump -U welfare welfare > backup.sql
```

升级（预构建镜像，推荐）：

```bash
cd deploy/compose
./update.sh
# NAS：
# COMPOSE_FILE=docker-compose.nas.yml ./update.sh
```

脚本会先确认 `YYB_DOCKER_NETWORK`（默认 `qinglong_default`）外部网络存在，再 `pull api worker` 并 `up -d --no-build`。`api` 先执行迁移，`worker` 等 `api` 健康后再启动。

升级（源码构建）：

```bash
git pull
docker compose -f deploy/compose/docker-compose.yml up -d --build
```

升级前先备份数据库和 `data/`；数据库迁移是向前执行的，回滚镜像不一定能回滚 schema。完整说明见 [26 部署方式](../../docs/26-deployment.md)。

更多方式见 [26 部署方式](../../docs/26-deployment.md)。

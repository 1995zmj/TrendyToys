# PostgreSQL 数据库初始化

本机和测试服都由 Node.js 通过 PostgreSQL 连接池直接访问各自的数据库。当前以 PostgreSQL 17 验证，建表文件支持 PostgreSQL 13 及以上版本。建表、种子和授权均可重跑，保留已有玩家、余额和流水。脚本不搬运原库数据，也不会修复已有的不同表结构。

## 本机开发

先准备本机 PostgreSQL、一个可连接 `postgres` 库且能建库和创建角色的管理员，以及 Node.js 20.6 或以上版本。在仓库根目录执行以下命令。若已有 `.env.local-db`，请对照示例更新，保留自己的密码。

```powershell
npm --prefix backend run init
Set-Location backend
if (-not (Test-Path .env.local-db)) { Copy-Item .env.local-db.example .env.local-db }
```

在 [本地建库配置](../.env.local-db.example) 的副本中设置 `LOCAL_DB_ROOT_USER`、`LOCAL_DB_ROOT_PASSWORD` 和独立的 `LOCAL_APP_PASSWORD`。默认连接本机 5432 端口，创建 `game_dev` 数据库，示例配置使用 `game_private` schema 和 `game_app` 角色。若同一实例上已存在同名角色，请使用该角色的正确密码或设置独立的 `LOCAL_APP_USER`。脚本不会修改现有角色的密码。

```powershell
npm run db:local
```

[初始化脚本](../scripts/db-local-setup.js) 限制为回环地址，拒绝在 `NODE_ENV=production` 下运行。建库单独执行，其余建表、应用授权和种子写入在同一事务内执行。默认装入三个种子。将 `LOCAL_SEEDS` 配为 `database/seeds/003_player_resources.sql` 可只安装物品目录。已存在的本地配置应切换到新示例中的 SQL 文件路径。

再修改 `backend/.env`，让开发服务使用业务角色。密码与 `LOCAL_APP_PASSWORD` 一致，数据库和 schema 与本地配置一致。不要把建库管理员的凭据放在服务环境里。需测试管理员删号时，在建库前为 `.env.local-db` 设置独立的 `LOCAL_GM_PASSWORD`，脚本将创建并授权专用角色。对应的服务端配置为 `GM_DB_USER=game_gm` 和相同的 `GM_DB_PASSWORD`。

```dotenv
DB_DRIVER=postgres
DB_HOST=127.0.0.1
DB_PORT=5432
DB_NAME=game_dev
DB_SCHEMA=game_private
DB_USER=game_app
DB_PASSWORD=<本地应用角色密码>
DB_SSL=false
DEV_LOGIN_ENABLED=true
SERVE_ADMIN_WEB=true
```

```powershell
node --env-file=.env scripts/check-setup.js
npm run dev
```

访问 [本地管理后台](http://127.0.0.1:9000/admin/) 验证开发登录与调分。其他项目可参考[四表示例](templates/README.md)。

### 项目专用实例

使用已有系统服务时，保持 `LOCAL_PG_MANAGED=false`。若在 `backend/.local/pgsql` 下安装了 PostgreSQL 二进制程序，并已用对应版本的 `initdb` 初始化 `backend/.local/data`，可以在 `.env` 设置 `LOCAL_PG_MANAGED=true`。同时设置 `NODE_ENV=development`、`DB_DRIVER=postgres`、`LISTEN_HOST=127.0.0.1` 和 `DB_HOST=127.0.0.1`。数据目录须使用独立密码认证，禁止提交 `.local` 与本机环境变量文件。

在 `backend` 目录运行 `node --env-file=.env scripts/start-local-pg.js` 可在首次建库前启动数据库。之后 `npm run dev` 自动复用或启动该实例，启动失败请检查 `.local/postgres.log`。脚本不会安装系统服务、重设密码或重新导入种子。停止 API 后数据库继续运行。Windows 下可执行 `.\.local\pgsql\bin\pg_ctl.exe -D .local/data -m smart -w stop` 正常停止项目实例。

## TCP 直连部署

服务器上使用 [initialize.sh](../../deploy/linux/initialize.sh) 准备运行环境，再使用 [deploy.sh](../../deploy/linux/deploy.sh) 发布应用。测试服使用独立库 `game_test`。不要从测试服执行 `db:local` 或导入开发管理员和测试玩家。

手工建库时，维护账号拥有目标 schema，`game_app` 和可选的 `game_gm` 使用独立随机密码，无建库、建角色、超级用户或绕过行级安全权限。先创建角色并授予连接权限。下例从 `backend/database` 目录用 `psql` 执行。

```sql
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA IF NOT EXISTS game_private;
SET LOCAL search_path TO game_private;
\i 001_init_postgres.sql
\i bootstrap/002_grant_app.sql
-- 如需 GM 删号，创建专用角色后取消下一行注释
-- \i bootstrap/003_grant_gm.sql
\i seeds/003_player_resources.sql
COMMIT;
```

设置 `DB_DRIVER=postgres` 和 `DB_SCHEMA=game_private`，由 `DB_HOST`、`DB_PORT`、`DB_NAME` 指定 PostgreSQL 服务器和库。需要 TLS 时设置 `DB_SSL=true`，私有 CA 证书使用 `DB_SSL_CA`。连接校验证书。需要后台登录时，在 `game_private` 下执行[管理员示例](bootstrap/001_admin_bootstrap.sql.example)。执行前填入 `ADMIN_LOGIN_USER` 对应的登录名，首位管理员须将示例的 `operator` 改为 `owner`。示例会更新同一登录名的现有权限，重跑前请核对。

### TCP 授权和通用种子

| 文件 | 用途 |
| --- | --- |
| [001_init_postgres.sql](001_init_postgres.sql) | 创建 11 张表、索引和更新时间触发器，启用行级安全，收回 `PUBLIC` 以及已存在的 `anon`、`authenticated` 的游戏表、相关序列和触发器函数权限 |
| [002_grant_app.sql](bootstrap/002_grant_app.sql) | 授予业务角色 schema 使用权、业务读写和对应行级安全策略。回执和两张流水表只允许查询及追加。禁止删表内记录 |
| [003_grant_gm.sql](bootstrap/003_grant_gm.sql) | 可选。只允许查询和删除 8 张玩家相关表的数据。管理员、物品和奖励规则不在授权范围内 |
| [003_player_resources.sql](seeds/003_player_resources.sql) | 各环境必需。由 [Resource.xlsx](../../config/tables/Resource.xlsx) 和 [WishSkin.xlsx](../../config/tables/WishSkin.xlsx) 导出。新增资源后重跑，仅补齐缺失物品，保留已有价格、状态和玩家库存 |
| [001_dev_admin.sql](seeds/001_dev_admin.sql) 与 [002_test_players.sql](seeds/002_test_players.sql) | 仅开发使用。建立开发管理员、只读管理员及测试玩家。重跑会恢复示例账号资料、状态和额度，保留玩家已有余额 |

PostgreSQL 的 `SELECT ... FOR UPDATE` 需要至少一列的更新权限。为此，业务角色在 `game_admins.created_at`、GM 角色在 `game_players.updated_at` 上具有单列更新权限。对应行级安全策略的 `WITH CHECK (false)` 拒绝实际更新。流水使用 `GENERATED ALWAYS AS IDENTITY`，普通插入不需直接操作序列。

## 只读检查和验收

[预检脚本](../scripts/check-setup.js) 使用当前进程环境变量。在 `backend` 运行 `npm run check:setup`。本机需要加载 `.env` 时执行 `node --env-file=.env scripts/check-setup.js`。附加 `--skip-db` 只执行离线检查。

使用业务角色检查目标 schema、必需列和读取权限、行级安全和部分授权、唯一键、流水索引、扣分约束、内部备注、物品目录和启用的 owner。配置了 `ADMIN_LOGIN_USER` 时还会确认该账号已启用。`/readyz` 执行连接探测。

本机已安装开发种子并启用专用 `game_gm` 时，可在 `backend` 执行 `npm run test:postgres`。仅限 `development`、回环地址和 `game_dev`，会创建并清理临时玩家。

发布后用新测试玩家验证建号、复登、后台加减分、玩家详情和祈愿。重放同一请求编号，检查库存、积分和订单没有重复变更。

- 业务 ID 使用字符串。钱包、库存、额度等使用 `bigint` 和 0 到 4294967295 的检查约束。流水号为正 `bigint`。玩家接口始终返回十进制字符串，后台详情延续原有行为，安全整数返回数字，超出安全整数范围时返回字符串。
- 时间列使用 `timestamptz(3)`，服务连接使用 UTC。每日额度按上海自然日的起止时间统计。
- `game_operations.reason` 为玩家可见原因，`internal_note` 为后台备注。新调整无备注时明确写空字符串。若该列为 `NULL`，玩家接口应隐藏原原因。不要把内部信息写入公开原因。
- 同一手机号或邮箱只能归属一个玩家。未填写联系方式使用 `NULL`。同一请求的回执、余额和流水应在同一事务内完成。

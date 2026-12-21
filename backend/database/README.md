# 数据库初始化流程

这份文档把数据库初始化拆成两条路径：

- **本地 MySQL**：用于日常开发、SQL 调试、事务/并发测试。
- **CloudBase MySQL**：用于部署到云开发环境，通过 VPC 云函数访问。

新项目可以直接复制 `database/templates/` 作为起点。

---

## 目录

```text
database/
  001_init_mysql.sql              # 合并版建表脚本，本地 mysql 客户端可直接执行
  migrations/                     # 存量库升级脚本
    001_admin_deduct.sql
    002_player_contacts.sql
    003_operation_internal_note.sql
  console_steps/                  # CloudBase SQL 编辑器用，一条语句一个文件
    01_game_players.sql
    ...
    10_game_point_ledger.sql
    11_game_asset_ledger.sql
    11_verify.sql
    执行顺序.txt
  bootstrap/
    001_admin_bootstrap.sql.example  # 生产管理员引导，占位符
    002_create_app_user.sql.example  # 后端数据库账号 + 授权示例
    003_create_gm_user.sql.example   # GM 删除账号的专用权限
  seeds/
    001_dev_admin.sql                # 开发管理员（dev-admin/dev-viewer）
    002_test_players.sql             # 管理后台联调测试玩家
    003_player_resources.sql         # 正式和开发环境通用的普通资源和皮肤目录
  local/
    grants.json                   # 本地 db:local 使用的表权限映射
  templates/                      # 新项目模板
    README.md
    001_schema.sql.example
    002_grants.json.example
    003_seed.sql.example
```

---

## 已有数据库支持扣除积分

本地和 CloudBase 的已有 MySQL 库都需要升级。新库使用本版建表脚本即可。

1. 在目标库执行 `SHOW CREATE TABLE game_operations`。如果 `kind` 枚举和 `chk_operation_kind` 都已包含 `admin_deduct`，跳过下一步。
2. 用有改表权限的账号执行一次 [001_admin_deduct.sql](migrations/001_admin_deduct.sql)。脚本在一条 `ALTER TABLE` 里更新枚举和检查约束，保留历史记录和玩家余额。无需新增业务账号权限。重新执行建表脚本不会升级已有表。
3. 继续核对下方的玩家联系方式迁移。完成所有适用的升级后再发布服务。

## 已有数据库增加玩家联系方式

新库的建表脚本已包含联系方式。已有的本地 MySQL 和 CloudBase 库按以下步骤升级。

1. 在目标库执行 `SHOW CREATE TABLE game_players`。核对 `contact_phone`、`contact_email`、`contact_version` 三列，以及手机号、邮箱各自的完整唯一键。五项均已存在时跳过下一步。
2. 若三列均不存在，用有改表权限的账号执行一次 [002_player_contacts.sql](migrations/002_player_contacts.sql)。这条 `ALTER TABLE` 保留原玩家资料、身份、积分和库存。已有玩家的手机号和邮箱默认为 `NULL`，版本号为 0。若只缺少部分列或索引，请对照脚本补齐缺项，避免重复添加。
3. 继续核对下方的积分内部备注迁移。

同一手机号或邮箱只能归属一个玩家。未填写的字段用 `NULL`，允许多名玩家留空。沿用现有 `game_players` 表权限，无需新增授权。

## 已有数据库增加积分内部备注

新库已包含 `game_operations.internal_note`。已有本地 MySQL 和 CloudBase 库在部署新版服务前按以下顺序升级。

1. 执行 `SHOW CREATE TABLE game_operations`。如果缺少 `internal_note`，用有改表权限的账号执行一次 [003_operation_internal_note.sql](migrations/003_operation_internal_note.sql)。脚本只增加一个允许为空、默认值为 `NULL` 的 `VARCHAR(500)` 列，保留原有 `reason`、余额和流水。已存在该列时核对定义，跳过加列操作。
2. 仓库中的 `game_app` 已按表授予 `SELECT, INSERT`，无需调整。若自行按列授权，请为 `game_operations.internal_note` 补齐 `SELECT` 和 `INSERT`。无需给业务账号授予更新历史记录或修改表结构的权限。
3. 在能访问目标库且已配置 MySQL 环境变量的 `backend` 目录运行 `npm run check:setup`。确认「后台积分调整」「玩家联系方式」「积分内部备注」均通过。检查只读，另行核对写入权限。
4. 切换时暂停积分调整，先升级全部 `game-api` 实例，再发布 `admin-web/`。只加列不会改变旧版接口的返回内容。
5. 提醒运营刷新旧标签页，确认发放和扣除表单分别标注「玩家可见」与「仅后台可见」。核对自动调分脚本，旧调用方只提交 `reason` 时，新服务会把它当作公开原因。将工单号等内容移至 `internal_note`。
6. 用测试账号验证发放和扣除。点开玩家明细的「详情」应能看到新记录的公开原因，玩家接口不应返回内部备注或未分类的历史原因。确认后恢复调分。

| 积分操作的 `internal_note` | 含义 | 玩家可见内容 |
| --- | --- | --- |
| `NULL` | 历史记录尚未区分公开原因和内部备注 | 保留金额和时间，隐藏原 `reason` |
| 空字符串 | 新操作没有内部备注 | 公开的 `reason` |
| 非空字符串 | 新操作填写了内部备注 | 公开的 `reason` |

**不要将历史记录的 `NULL` 批量回填为空字符串。** 这样会把原本仅供后台核查的原因标记为可公开。新服务写入积分调整时，即使不填备注也要明确写入空字符串。

## 一、本地 MySQL（推荐开发使用）

### 前置

- 本项目在 MySQL **8.0.30** 上验证，库存批量入库使用 `VALUES ... AS award` 语法。
- 本机 `3306` 可连接。
- 在仓库根目录运行 `npm --prefix backend run init` 安装依赖并准备 `backend/.env`。若只需 Creator 预览，可直接[启动内存服务](../README.md#本地跑起来不需要-mysql)。

### 1. 准备本地配置

```bash
cd backend
cp .env.local-db.example .env.local-db
```

编辑 `.env.local-db`：

```text
LOCAL_DB_ROOT_USER=root
LOCAL_DB_ROOT_PASSWORD=<你的 root 密码>
LOCAL_DB_NAME=game_dev
LOCAL_APP_USER=game_app
LOCAL_APP_PASSWORD=<给本地后端账号设一个密码>
```

`.env.local-db` 已在 `.gitignore` 里，不要提交。

### 2. 一键初始化

```bash
npm run db:local
```

脚本会按顺序做：

1. 创建数据库 `game_dev`（`utf8mb4_0900_ai_ci`）
2. 执行 `database/001_init_mysql.sql` 建表
3. 创建本地账号 `game_app@'%'`
4. 按 `database/local/grants.json` 授予最小权限
5. 默认执行 `001_dev_admin.sql`、`002_test_players.sql`、`003_player_resources.sql`。旧的 `.env.local-db` 若已设置 `LOCAL_SEEDS`，请在末尾追加 `,database/seeds/003_player_resources.sql`
6. 查询 `information_schema` 校验表是否齐全

脚本是幂等的，可以重复执行。它会重置 `game_app` 的密码为 `.env.local-db` 里的值。

> `db-local-setup.js` 在 `NODE_ENV=production` 下会直接拒绝执行，避免误连生产库。

### 3. 让后端连接本地 MySQL

修改 `.env`：

```text
DB_DRIVER=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=game_dev
DB_USER=game_app
DB_PASSWORD=<和 LOCAL_APP_PASSWORD 相同>
DEV_LOGIN_ENABLED=true
SERVE_ADMIN_WEB=true
```

然后：

```bash
npm run dev
```

打开：

```text
http://127.0.0.1:9000/admin/
```

本地页面会自动使用开发登录和同源 API。

### 4. 验证

```bash
curl http://127.0.0.1:9000/readyz
```

应返回：

```json
{"ok":true,"data":{"status":"ready","db":"ok"}}
```

---

## 二、CloudBase MySQL

### 已有 10 张表的环境升级

**先建表、补授权并验证，再部署新版游戏代码。** 每笔资产操作在 `game_asset_ledger` 追加一条流水，
`changes_json` 记录本次全部变动，按玩家和请求编号去重。已有玩家保持原库存，不补发资源，不回填历史流水。

1. 在目标库执行 [11_game_asset_ledger.sql](console_steps/11_game_asset_ledger.sql)，将客户端访问权限设为无访问。
2. 只执行 [game_app 授权示例](bootstrap/002_create_app_user.sql.example) 中该表的 `GRANT SELECT, INSERT`。使用 GM 删号的环境还需执行 [game_gm 授权示例](bootstrap/003_create_gm_user.sql.example) 中该表的 `GRANT SELECT, DELETE`。按实际库名和账号调整，无需重建用户。
3. 执行 [003_player_resources.sql](seeds/003_player_resources.sql) 补齐物品目录。该脚本可重复执行，不改变玩家库存。
4. 执行 [11_verify.sql](console_steps/11_verify.sql) 确认返回 11 张 InnoDB 表，在能访问目标库的环境用新版 `npm run check:setup` 检查列、索引和物品目录。检查脚本只读，需另行核对写权限。

### 1. 准备环境

- 在 CloudBase 控制台创建环境并开通 MySQL。
- 记录私网地址、VPC ID、子网 ID。
- 本机不能直连私网地址，后端必须部署成绑定该 VPC 的云函数。

### 2. 建表

CloudBase SQL 编辑器**不接受一次执行多个语句**，所以使用 `console_steps/`：

1. 打开 `console_steps/执行顺序.txt`
2. 从 `01_game_players.sql` 到 `11_game_asset_ledger.sql`，每个文件：
   - 清空编辑区
   - 只粘贴一个文件
   - 执行
   - 成功后再执行下一个
3. 最后执行 `11_verify.sql`
4. 预期返回 11 张表，`ENGINE` 为 `InnoDB`
5. 在目标库执行 [003_player_resources.sql](seeds/003_player_resources.sql)。[统一导表](../../client/README.md#oops-通用配表)根据 [Resource.xlsx](../../config/tables/Resource.xlsx) 和 [WishSkin.xlsx](../../config/tables/WishSkin.xlsx) 生成这份 SQL，为库存外键提供物品目录。新增物品后可重复执行，只向 `game_items` 补充缺失的编号，保留已有记录和玩家库存。修改 `PlayerInit.xlsx` 只影响建号赠送，无需重新导入目录。

不要一次性粘贴 `001_init_mysql.sql` 到 CloudBase SQL 编辑器。

### 3. 创建后端数据库账号

参考 `bootstrap/002_create_app_user.sql.example`：

1. 把 `<YOUR_PASSWORD>` 换成强随机密码
2. 在 CloudBase SQL 编辑器逐条执行：
   - `CREATE USER`
   - 每个 `GRANT` 单独执行
3. 不要给 `DELETE` 权限
4. `game_point_ledger` 和 `game_asset_ledger` 只给 `SELECT, INSERT`（只追加）
5. `game_admins` 的 `UPDATE` 权限用于 `SELECT ... FOR UPDATE` 行锁

### 4. 导入开发数据（仅开发环境）

```text
seeds/001_dev_admin.sql
seeds/002_test_players.sql
```

生产管理员用 `bootstrap/001_admin_bootstrap.sql.example`，替换真实 `auth_uid` 后执行。

### 5. 配置云函数

- HTTP 函数：`game-api`
- 绑定 MySQL 所在 VPC/子网
- 环境变量：

```text
DB_DRIVER=mysql
DB_HOST=<MySQL 私网地址>
DB_PORT=3306
DB_NAME=<环境数据库名>
DB_USER=game_app
DB_PASSWORD=<第 3 步密码>
GAME_JWT_SECRET=<强随机串>
DEV_LOGIN_ENABLED=false
NODE_ENV=production
```

### 6. 验证

```text
GET /healthz  -> 200
GET /readyz   -> 200，data.db = ok
```

如果 `/readyz` 返回 503，按顺序检查：

1. VPC/子网是否和 MySQL 一致
2. `DB_HOST` 是否是私网地址
3. `game_app` 密码是否一致
4. `game_app` 是否有对应表的权限
5. 云函数日志里的具体错误

---

## 三、新项目怎么用

### 方式 A：复制模板

```text
database/templates/
  001_schema.sql.example
  002_grants.json.example
  003_seed.sql.example
```

1. 复制到新项目的 `database/` 下，去掉 `.example`
2. 修改表结构、权限映射、种子数据
3. 本地执行：

```bash
LOCAL_SCHEMA_FILE=database/001_schema.sql \
LOCAL_GRANTS_FILE=database/002_grants.json \
LOCAL_SEEDS=database/003_seed.sql \
npm run db:local
```

Windows PowerShell 下可以改用 `.env.local-db` 配置，不需要行内变量。

### 方式 B：直接改现有文件

新项目如果沿用类似的积分/余额模型，可以直接复制本项目的：

- `database/001_init_mysql.sql`
- `database/local/grants.json`
- `database/seeds/`

然后按需删表、改名。

### 新项目检查清单

- [ ] 数据库使用 `utf8mb4` / `utf8mb4_0900_ai_ci`
- [ ] UUID 主键使用 `CHAR(36) CHARACTER SET ascii COLLATE ascii_bin`
- [ ] 时间统一用 `DATETIME(3)`，后端连接设置 UTC
- [ ] 所有建表使用 `CREATE TABLE IF NOT EXISTS`
- [ ] 金额/余额用整数，不用浮点数
- [ ] 余额变动有 append-only 流水
- [ ] 后端账号只给必要的 `SELECT/INSERT/UPDATE`，不给 `DELETE`
- [ ] 流水表只给 `SELECT, INSERT`
- [ ] CloudBase SQL 编辑器按单文件执行
- [ ] 客户端数据库权限设为无访问
- [ ] 有 `11_verify.sql` 或等价的表存在性检查
- [ ] 本地能跑通 `/readyz`
- [ ] CloudBase 云函数绑定正确 VPC

---

## 四、必须知道的坑

### 1. `ascii_bin` 和 `utf8mb4` 不能直接比较

本项目的 ID 列是 `ascii_bin`，连接参数是 `utf8mb4`。直接：

```sql
WHERE player_id = ?
```

会报：

```text
Illegal mix of collations (ascii_bin, IMPLICIT) and (utf8mb4_0900_ai_ci, COERCIBLE)
```

统一改成：

```sql
WHERE player_id = CONVERT(? USING ascii) COLLATE ascii_bin
```

新项目如果也用 `ascii_bin` 存 ID，所有参数比较都要这样处理。

### 2. CloudBase SQL 编辑器不支持多语句

一个文件一条语句。`console_steps/` 就是为此拆分的。

### 3. DDL 自动提交

MySQL 的 `CREATE TABLE` 会隐式提交，整个建表文件不是原子事务。
执行失败时先看已经建了哪些表，再继续；`IF NOT EXISTS` 只保证可重试，不修复已存在的不同结构。

### 4. 时区

- 数据库存 UTC
- 业务“每日”按 Asia/Shanghai 自然日计算
- 不要用 `DATE(created_at) = CURDATE()`，会受服务器时区影响

### 5. 权限最小化

- 业务账号不要有 DDL、DELETE
- `game_point_ledger` 和 `game_asset_ledger` 只追加
- 客户端表权限设为“无访问”
- 不要把数据库密码写进代码、README、聊天或 git

### 6. 不要用 `memory` 模式上生产

`config.js` 会在 `NODE_ENV=production` 时拒绝 `DB_DRIVER=memory` 和 `DEV_LOGIN_ENABLED=true`。

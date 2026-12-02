# 新项目数据库模板

复制这三个文件到新项目并去掉 `.example`：

```text
001_schema.sql.example   -> 001_schema.sql
002_grants.json.example  -> 002_grants.json
003_seed.sql.example     -> 003_seed.sql
```

## 本地初始化

在 `.env.local-db` 里指向模板文件：

```text
LOCAL_SCHEMA_FILE=database/001_schema.sql
LOCAL_GRANTS_FILE=database/002_grants.json
LOCAL_SEEDS=database/003_seed.sql
```

然后：

```bash
npm run db:local
```

脚本会建库、建表、建 `game_app` 账号、按 grants 授权、跑种子、校验表。

## CloudBase 初始化

CloudBase SQL 编辑器一次只能执行一条语句。把 `001_schema.sql` 按表拆成单独文件，例如：

```text
console_steps/
  01_app_users.sql
  02_app_wallets.sql
  03_app_operations.sql
  04_app_ledger.sql
  05_verify.sql
```

逐条执行，成功后再执行下一个。

## 约定

- MySQL 8.0+，`utf8mb4_0900_ai_ci`
- UUID 主键：`CHAR(36) CHARACTER SET ascii COLLATE ascii_bin`
- 时间：`DATETIME(3)`，存 UTC
- 金额/积分：整数
- 流水表只追加，不给 `UPDATE/DELETE`
- 后端账号只给 `SELECT/INSERT/UPDATE`
- 参数比较 `ascii_bin` 列时使用：

```sql
CONVERT(? USING ascii) COLLATE ascii_bin
```

- `CREATE TABLE IF NOT EXISTS` 只保证可重试，不会迁移已存在的不同结构
- 生产环境不要执行开发种子

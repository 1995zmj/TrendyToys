# PostgreSQL 四表示例

模板包含用户、钱包、操作回执、余额流水四张表。它用于新项目试验，不会替代游戏服务需要的 11 张表。

先按[本地开发步骤](../README.md) 准备独立开发数据库和角色。在 `backend/.env.local-db` 中指定以下路径后执行 `npm run db:local`。

```dotenv
LOCAL_DB_NAME=example_dev
LOCAL_APP_USER=example_app
LOCAL_SCHEMA_FILE=database/templates/001_schema.sql.example
LOCAL_GRANTS_FILE=database/templates/002_grants.sql.example
LOCAL_SEEDS=database/templates/003_seed.sql.example
```

授权 SQL 中的 `game_app` 会替换为选择的本机角色。脚本验证表数量、行级安全、查询权限和删除限制。重跑会保留已有余额。若手动运行，请先创建角色，再由 schema 所有者在同一事务内依次执行建表和授权文件。示例种子只用于开发。

扩展时请同步更新表名列表、外键、权限与策略。模板的 `updated_at` 在插入时初始化，后续由应用更新。游戏的安装预检专门检查游戏表结构，其他项目应按自身字段和约束调整。

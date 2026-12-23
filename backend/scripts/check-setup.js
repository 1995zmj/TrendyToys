#!/usr/bin/env node
// Read-only preflight; runs even when application dependencies are missing.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const contactKeys = ['contact_phone', 'contact_email'];
const schemaFile = 'database/001_init_postgres.sql';

function schemaTables(sql) {
  return [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\r?\n\);/g)]
    .map(([, name, body]) => ({
      name,
      columns: [...body.matchAll(/^    ([a-z][a-z0-9_]*)\s+(?:VARCHAR|BIGINT|TIMESTAMPTZ|BOOLEAN|JSONB)\b/gm)]
        .map(match => match[1]),
    }));
}

// Only full, valid, unconditional indexes count. INCLUDE columns don't participate in uniqueness.
const indexSql = `SELECT t.relname AS table_name, i.indisprimary, i.indisunique,
    ARRAY(SELECT a.attname::text
            FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
            JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
           WHERE k.position <= i.indnkeyatts ORDER BY k.position) AS columns
  FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid
  WHERE t.relnamespace = current_schema()::regnamespace AND t.relname = ANY($1::text[])
    AND i.indisvalid AND i.indisready AND i.indpred IS NULL AND i.indexprs IS NULL`;

function hasIndex(indexes, table, columns, kind = '索引') {
  return indexes.some(row => row.table_name === table &&
    (kind !== '主键' || row.indisprimary) && (kind !== '唯一键' || row.indisunique) &&
    row.columns.length === columns.length && row.columns.every((name, i) => name === columns[i]));
}

// Inspect effective grants without probing any player rows or changing data.
const metadataSql = `SELECT c.relname AS table_name, c.relrowsecurity,
    has_table_privilege(c.oid, 'INSERT') AS can_insert,
    has_table_privilege(c.oid, 'UPDATE') AS can_update_table,
    has_any_column_privilege(c.oid, 'UPDATE') AS can_update,
    has_table_privilege(c.oid, 'DELETE,TRUNCATE') AS can_delete,
    EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated')
      AND (has_table_privilege(r.oid, c.oid, 'DELETE,TRUNCATE')
        OR has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE'))) OR
    EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee = 0) AS client_access,
    EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polcmd = '*'
      AND p.polpermissive AND current_user::regrole::oid = ANY(p.polroles)) AS app_policy
  FROM pg_class c
  WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'
    AND c.relname = ANY($1::text[])`;

const insertTables = new Set(['game_players', 'game_player_identities', 'game_point_accounts',
  'game_inventory', 'game_sessions', 'game_operations', 'game_point_ledger', 'game_asset_ledger']);
const updateTables = new Set(['game_players', 'game_point_accounts', 'game_inventory', 'game_sessions', 'game_admins']);

async function checkSetup({
  skipDb = false,
  load = require,
  loadConfig = () => require('../src/config'),
  loadInventory = () => require('../src/lib/playerInit').loadInitialInventory(),
  loadCatalog = () => Object.keys(require('../src/lib/resourceCatalog').loadResourceCatalog()),
  loadWishItems = () => require('../src/modules/wish/service').wishItems,
  schema = () => fs.readFileSync(path.join(root, schemaFile), 'utf8'),
  nodeVersion = process.versions.node,
} = {}) {
  const results = [];
  const report = (status, name, detail) => results.push({ status, name, detail });
  const ok = (name, detail) => report('OK', name, detail);
  const fail = (name, detail) => report('FAIL', name, detail);
  const warn = (name, detail) => report('WARN', name, detail);
  const skip = (name, detail) => report('SKIP', name, detail);
  if (Number(nodeVersion.split('.')[0]) >= 18) ok('Node.js', nodeVersion);
  else fail('Node.js', '需要 Node.js >= 18');

  const dependencies = require('../package.json').dependencies;
  let pg;
  for (const name of Object.keys(dependencies)) {
    try {
      const module = load(name);
      if (name === 'pg') pg = module;
      ok(`依赖 ${name}`, '模块可加载');
    } catch {
      fail(`依赖 ${name}`, '缺失或加载失败，请在 backend 执行 npm ci --omit=dev');
    }
  }

  let cfg;
  try {
    cfg = loadConfig();
    ok('配置加载', '通过现有启动配置校验');
  } catch {
    fail('配置加载', '检查 PostgreSQL 直连参数、签名密钥和管理员登录配置，移除旧 DB_TRANSPORT。生产环境禁止 memory、开发登录和平台 mock');
  }
  let catalogIds;
  try {
    catalogIds = loadCatalog().map(id => 'resource.' + id);
    ok('资产配置', `普通资源和皮肤共 ${catalogIds.length} 项`);
  } catch {
    fail('资产配置', '请检查 Resource.xlsx 和 WishSkin.xlsx 并重新导出到 src/config/tables/');
  }
  let initialIds = [];
  try {
    initialIds = Object.keys(loadInventory()).map(id => 'resource.' + id);
    ok('初始资源', `新玩家将获得 ${initialIds.length} 种资源`);
  } catch {
    if (catalogIds) fail('初始资源', '请检查 PlayerInit.xlsx 并重新导出到 src/config/tables/PlayerInit.json');
    else skip('初始资源', '资产配置加载失败，无法核对新玩家发放清单');
  }
  let wishIds = [];
  try {
    wishIds = loadWishItems();
    ok('祈愿奖池', `消耗与奖励共涉及 ${wishIds.length} 项资源`);
  } catch {
    fail('祈愿奖池', '请检查奖池、奖品、皮肤和资源目录并运行 npm run table:wish');
  }
  let tables;
  try {
    const ddl = schema();
    tables = schemaTables(ddl);
    const playerColumns = tables.find(table => table.name === 'game_players')?.columns;
    const operationColumns = tables.find(table => table.name === 'game_operations')?.columns;
    if (tables.length !== 11 || !tables.some(table => table.name === 'game_asset_ledger') ||
        ![...contactKeys, 'contact_version'].every(column => playerColumns?.includes(column)) ||
        !operationColumns?.includes('internal_note') || !/internal_note VARCHAR\(500\) NULL DEFAULT NULL/i.test(ddl) ||
        tables.some(table => !table.columns.length)) {
      throw new Error('Unexpected schema');
    }
    ok('初始化 SQL', `${tables.length} 张表的定义可读取`);
  } catch {
    tables = null;
    fail('初始化 SQL', '缺少或无法解析 ' + schemaFile + '，请重新打包');
  }
  if (!cfg) {
    skip('数据库', '配置加载失败');
    return results;
  }
  if (!['memory', 'postgres'].includes(cfg.driver)) fail('DB_DRIVER', '仅支持 memory 或 postgres');
  if (cfg.driver === 'postgres' && cfg.db.schema !== undefined &&
      (!/^[a-z_][a-z0-9_]{0,62}$/.test(cfg.db.schema) || /^(pg_|information_schema$)/.test(cfg.db.schema))) {
    fail('DB_SCHEMA', '请使用单个非系统 schema 名称，只允许小写字母、数字和下划线');
  }
  for (const [name, value, max] of [
    ['PORT', cfg.port, 65535], ['TOKEN_TTL_SECONDS', cfg.tokenTtlSeconds, Number.MAX_SAFE_INTEGER],
    ['DB_PORT', cfg.db.port, 65535], ['DB_CONNECT_TIMEOUT_MS', cfg.db.connectTimeout, 60000],
    ['DB_POOL_SIZE', cfg.db.connectionLimit ?? 10, Number.MAX_SAFE_INTEGER],
  ]) {
    if (!Number.isSafeInteger(value) || value <= 0 || value > max) fail(name, `必须为 1–${max} 的整数`);
  }
  if (!cfg.jwtSecret || /^(replace-with|change-me|dev-only)/i.test(cfg.jwtSecret)) {
    (cfg.isProduction ? fail : warn)('GAME_JWT_SECRET', '未设置或仍是示例值，请配置独立随机值');
  }
  for (const provider of ['wechat', 'douyin']) {
    const settings = cfg[provider];
    if (!settings.mock && (!settings.appId || !settings.appSecret)) {
      warn(`${provider} 登录`, '平台凭证未配齐；不影响游客登录');
    }
  }
  if (!cfg.corsOrigin) {
    if (cfg.nodeEnv === 'development') ok('CORS_ORIGIN', '默认允许本机回环地址的 Creator 预览');
    else ok('CORS_ORIGIN', '浏览器使用同源接口，不允许跨域');
  }
  if (skipDb) {
    skip('数据库', '指定 --skip-db，未验证连接和初始化状态');
    return results;
  }
  if (cfg.driver === 'memory') {
    warn('数据库', '当前为 memory，数据重启即清空；云端测试应使用 postgres');
    return results;
  }
  if (cfg.driver !== 'postgres' || !pg || !tables) {
    skip('数据库', '驱动、依赖或初始化 SQL 检查未通过');
    return results;
  }
  let connection;
  try {
    // Use the same schema, TLS settings and connection timeout as the application.
    const { poolOptions } = require('../src/core/database');
    connection = new pg.Client({ ...poolOptions(cfg.db), statement_timeout: 5000, query_timeout: 6000 });
    await connection.connect();
    const query = async (sql, values = []) => (await connection.query(sql, values)).rows;
    const [context] = await query('SELECT current_schema() AS schema_name');
    if (!context.schema_name || context.schema_name !== (cfg.db.schema || 'public')) {
      fail('数据库连接', '当前 schema 与 DB_SCHEMA 不符，请核对 schema 名称和 USAGE 权限');
      return results;
    }
    ok('数据库连接', '连接成功，目标 schema 可用');
    const names = tables.map(t => t.name);
    const metadata = await query(metadataSql, [names]);
    const found = new Map(metadata.map(row => [row.table_name, row]));
    const indexes = await query(indexSql, [names]);
    for (const table of tables) {
      const row = found.get(table.name);
      if (!row) {
        fail(table.name, `缺少表，请检查 ${schemaFile} 和 DB_SCHEMA`);
        continue;
      }
      if (!row.relrowsecurity || row.client_access) {
        fail(table.name, '应开启 RLS，并收回 PUBLIC、anon、authenticated 的表权限');
      }
      if (!row.app_policy || row.can_delete || row.can_insert !== insertTables.has(table.name) ||
          row.can_update !== updateTables.has(table.name) ||
          row.can_update_table !== (updateTables.has(table.name) && table.name !== 'game_admins')) {
        fail(table.name, '业务账号权限或 RLS 策略异常，请对照 database/bootstrap/002_grant_app.sql');
      }
      try {
        // LIMIT 0 validates SELECT access to every required column without reading player data.
        await query(`SELECT ${table.columns.map(column => '"' + column + '"').join(', ')} FROM "${table.name}" LIMIT 0`);
        ok(table.name, '所需列和 SELECT 权限正常');
      } catch (error) {
        found.delete(table.name);
        if (table.name === 'game_players' && error.code === '42703') {
          fail('玩家联系方式', `game_players 缺少所需列，请对照 ${schemaFile}`);
        } else if (table.name === 'game_operations') {
          if (error.code === '42703') fail('积分内部备注', `game_operations 缺少所需列，请对照 ${schemaFile}`);
          else fail(table.name, '请检查所需列的 SELECT 权限，按列授权时需包含 internal_note');
        } else {
          fail(table.name, '所需列缺失或无 SELECT 权限，请检查表定义和授权');
        }
      }
    }
    if (found.has('game_players')) {
      const missing = contactKeys.filter(column => !hasIndex(indexes, 'game_players', [column], '唯一键'));
      if (missing.length) {
        fail('玩家联系方式', `缺少 ${missing.join('、')} 的独立完整唯一键，请对照 ${schemaFile}`);
      } else ok('玩家联系方式', '联系方式和版本列已就绪，手机号和邮箱均有独立唯一键');
    }
    if (found.has('game_items')) {
      const resources = await query("SELECT item_id FROM game_items WHERE item_id LIKE 'resource.%'");
      const ids = new Set(resources.map(row => row.item_id));
      for (const [name, needed] of [['初始资源目录', initialIds], ['祈愿物品目录', wishIds], ['完整资产目录', catalogIds]]) {
        if (!needed?.length) continue;
        const missing = needed.filter(id => !ids.has(id));
        if (missing.length) fail(name, '缺少 ' + missing.join(', ') + '，请执行 database/seeds/003_player_resources.sql');
        else ok(name, '所需的物品编号均存在');
      }
    }
    if (found.has('game_player_identities')) {
      if (hasIndex(indexes, 'game_player_identities', ['issuer', 'subject'], '唯一键')) {
        ok('身份唯一键', '(issuer, subject) 唯一约束存在');
      } else fail('身份唯一键', '缺少完整的 (issuer, subject) 唯一约束，无法保证账号复用');
    }
    for (const [table, name, required] of [
      ['game_asset_ledger', '资产流水索引', [
        ['主键', ['ledger_id']], ['唯一键', ['operation_id']],
        ['唯一键', ['player_id', 'request_key']], ['索引', ['player_id', 'ledger_id']],
      ]],
      ['game_point_ledger', '积分流水索引', [
        ['主键', ['ledger_id']], ['唯一键', ['operation_id']], ['索引', ['player_id', 'ledger_id']],
      ]],
      ['game_operations', '操作幂等索引', [
        ['唯一键', ['actor_type', 'actor_id', 'request_key']], ['唯一键', ['session_id']],
      ]],
    ]) {
      if (!found.has(table)) continue;
      const missing = required.filter(([kind, columns]) => !hasIndex(indexes, table, columns, kind));
      if (missing.length) fail(name, '缺少 ' + missing.map(([kind, columns]) => `${kind} (${columns.join(', ')})`).join('、'));
      else ok(name, '所需索引正常');
    }
    if (found.has('game_operations')) {
      const [note] = await query(`SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'game_operations' AND column_name = 'internal_note'
          AND data_type = 'character varying' AND character_maximum_length = 500 AND is_nullable = 'YES'
          AND (column_default IS NULL OR column_default LIKE 'NULL::%')`);
      if (note) ok('积分内部备注', 'internal_note 可存 500 字，允许并默认使用 NULL');
      else fail('积分内部备注', `请对照 ${schemaFile} 核对 internal_note，必须为 VARCHAR(500) NULL DEFAULT NULL`);
      const constraints = await query(`SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint
        WHERE conrelid = 'game_operations'::regclass AND contype = 'c' AND convalidated
          AND conname IN ('chk_operation_type', 'chk_operation_kind')`);
      if (constraints.length === 2 && constraints.every(c => c.definition.includes("'admin_deduct'"))) {
        ok('后台积分调整', '操作类型和检查约束已支持扣除积分');
      } else fail('后台积分调整', `请对照 ${schemaFile} 核对 game_operations 的操作类型与扣分约束`);
    }
    if (found.has('game_admins')) {
      const admins = await query("SELECT 1 FROM game_admins WHERE role = 'owner' AND enabled = TRUE LIMIT 1");
      if (admins.length) ok('管理员初始化', '存在启用的 owner');
      else warn('管理员初始化', '没有启用的 owner，请按 database/README.md 初始化管理员，不影响游客建号');
      if (cfg.adminLogin) {
        const login = await query('SELECT 1 FROM game_admins WHERE auth_uid = $1 AND enabled = TRUE LIMIT 1',
          [cfg.adminLogin.username]);
        if (login.length) ok('后台登录', '已配置的登录账号存在且已启用');
        else fail('后台登录', '请核对 ADMIN_LOGIN_USER 和 game_admins 中已启用的账号');
      }
    }
    warn('写权限与业务联调', '本检查只读，不能替代真实写入和事务验证，部署后仍需测试游客首次登录及账号复用');
  } catch (error) {
    // Never print connection details, SQL, passwords or raw driver messages.
    const code = /^[A-Z0-9_]{1,32}$/.test(error.code || '') ? error.code : 'DB_CHECK_FAILED';
    fail('数据库检查', `${code}，请检查网络、连接配置、数据库初始化及账号权限`);
  } finally {
    if (connection) await connection.end();
  }
  return results;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('node scripts/check-setup.js [--skip-db]\n只读检查；使用当前进程环境变量，不自动加载 .env，不安装依赖、不执行建表或写入种子。');
    return;
  }
  if (args.some(arg => arg !== '--skip-db')) {
    console.error('未知参数，请使用 --help');
    process.exitCode = 1;
    return;
  }
  const results = await checkSetup({ skipDb: args.includes('--skip-db') });
  for (const { status, name, detail } of results) console.log(`[${status}] ${name}: ${detail}`);
  const failures = results.filter(result => result.status === 'FAIL').length;
  console.log(`检查结束：${failures} 项失败。WARN/SKIP 不代表已通过该项验证。`);
  process.exitCode = failures ? 1 : 0;
}

if (require.main === module) main().catch(() => {
  console.error('[FAIL] 检查异常退出，请检查脚本和部署包完整性');
  process.exitCode = 1;
});
module.exports = { checkSetup, schemaTables };

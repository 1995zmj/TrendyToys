#!/usr/bin/env node
// Read-only preflight; runs even when application dependencies are missing.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function schemaTables(sql) {
  return [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\) ENGINE=/g)]
    .map(([, name, body]) => ({
      name,
      columns: [...body.matchAll(/^    ([a-z][a-z0-9_]*)\s+(?:CHAR|VARCHAR|ENUM|DATETIME|INT|BIGINT|BOOLEAN|JSON)\b/gm)]
        .map(match => match[1]),
    }));
}

async function checkSetup({
  skipDb = false,
  load = require,
  loadConfig = () => require('../src/config'),
  loadInventory = () => require('../src/lib/playerInit').loadInitialInventory(),
  schema = () => fs.readFileSync(path.join(root, 'database/001_init_mysql.sql'), 'utf8'),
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
  let mysql;
  for (const name of Object.keys(dependencies)) {
    try {
      const module = load(name === 'mysql2' ? 'mysql2/promise' : name);
      if (name === 'mysql2') mysql = module;
      ok(`依赖 ${name}`, '模块可加载');
    } catch {
      fail(`依赖 ${name}`, '缺失或加载失败；在 backend 执行 npm ci --omit=dev');
    }
  }

  let cfg;
  try {
    cfg = loadConfig();
    ok('配置加载', '通过现有启动配置校验');
  } catch {
    fail('配置加载', '检查 DB_DRIVER、DB_HOST、DB_NAME、DB_USER、GAME_JWT_SECRET；生产环境禁止 memory、开发登录和平台 mock');
  }
  let initialIds = [];
  try {
    initialIds = Object.keys(loadInventory()).map(id => 'resource.' + id);
    ok('初始资源', `新玩家将获得 ${initialIds.length} 种资源`);
  } catch {
    fail('初始资源', '请检查 PlayerInit.xlsx 并重新导出到 src/config/player-init.json');
  }
  let tables;
  try {
    tables = schemaTables(schema());
    if (tables.length !== 10 || tables.some(table => !table.columns.length)) {
      throw new Error('Unexpected schema');
    }
    ok('初始化 SQL', '10 张表的定义可读取');
  } catch {
    fail('初始化 SQL', '缺少或无法解析 database/001_init_mysql.sql，请重新打包');
  }
  if (!cfg) {
    skip('数据库', '配置加载失败');
    return results;
  }
  if (!['memory', 'mysql'].includes(cfg.driver)) fail('DB_DRIVER', '仅支持 memory 或 mysql');
  for (const [name, value, max] of [
    ['PORT', cfg.port, 65535], ['TOKEN_TTL_SECONDS', cfg.tokenTtlSeconds, Number.MAX_SAFE_INTEGER],
    ['DB_PORT', cfg.db.port, 65535], ['DB_CONNECT_TIMEOUT_MS', cfg.db.connectTimeout, 60000],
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
  if (!cfg.corsOrigin) warn('CORS_ORIGIN', '未配置；浏览器跨域联调需允许对应来源');
  if (skipDb) {
    skip('数据库', '指定 --skip-db，未验证连接和初始化状态');
    return results;
  }
  if (cfg.driver === 'memory') {
    warn('数据库', '当前为 memory，数据重启即清空；云端测试应使用 mysql');
    return results;
  }
  if (cfg.driver !== 'mysql' || !mysql || !tables) {
    skip('数据库', '驱动、依赖或初始化 SQL 检查未通过');
    return results;
  }
  let connection;
  try {
    connection = await mysql.createConnection({
      host: cfg.db.host, port: cfg.db.port, user: cfg.db.user,
      password: cfg.db.password, database: cfg.db.database,
      connectTimeout: 5000, timezone: 'Z', charset: 'utf8mb4', multipleStatements: false,
    });
    const query = (sql, values = []) => connection.query({ sql, timeout: 5000 }, values);
    await query('SELECT 1');
    ok('数据库连接', '连接成功');
    const [metadata] = await query(
      'SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?', [cfg.db.database]);
    const found = new Map(metadata.map(row => [row.TABLE_NAME, row.ENGINE]));
    for (const table of tables) {
      if (!found.has(table.name)) {
        fail(table.name, '缺少表或当前账号不可见；检查 database/console_steps 中对应建表 SQL 和授权');
        continue;
      }
      if (found.get(table.name) !== 'InnoDB') fail(table.name, '存储引擎必须为 InnoDB');
      try {
        // Selecting zero rows validates required columns and SELECT permission without reading player data.
        await query(`SELECT ${table.columns.map(column => '`' + column + '`').join(', ')} FROM \`${table.name}\` LIMIT 0`);
        ok(table.name, '表、所需列和 SELECT 权限正常');
      } catch {
        fail(table.name, '所需列缺失或无 SELECT 权限；检查表定义和授权');
      }
    }
    if (initialIds.length && found.has('game_items')) {
      const [resources] = await query("SELECT item_id FROM game_items WHERE item_id LIKE _ascii'resource.%'");
      const ids = new Set(resources.map(row => row.item_id));
      const missing = initialIds.filter(id => !ids.has(id));
      if (missing.length) fail('初始资源目录', '缺少 ' + missing.join(', ') + '，请执行 database/seeds/003_player_resources.sql');
      else ok('初始资源目录', '发放所需的物品编号均存在');
    }
    if (found.has('game_player_identities')) {
      const [indexes] = await query('SHOW INDEX FROM game_player_identities');
      const unique = new Map();
      for (const row of indexes) {
        if (Number(row.Non_unique) !== 0) continue;
        if (!unique.has(row.Key_name)) unique.set(row.Key_name, []);
        unique.get(row.Key_name).push(row);
      }
      const valid = [...unique.values()].some(rows => rows.length === 2 &&
        rows.every(row => row.Sub_part == null) &&
        rows.sort((a, b) => a.Seq_in_index - b.Seq_in_index).map(row => row.Column_name).join(',') === 'issuer,subject');
      if (valid) ok('身份唯一键', '(issuer, subject) 唯一约束存在');
      else fail('身份唯一键', '缺少完整的 (issuer, subject) 唯一约束，无法保证账号复用');
    }
    if (found.has('game_admins')) {
      try {
        const [admins] = await query("SELECT 1 FROM game_admins WHERE role = 'owner' AND enabled = TRUE LIMIT 1");
        if (admins.length) ok('管理员初始化', '存在启用的 owner');
        else warn('管理员初始化', '没有启用的 owner；按 database/README.md 初始化管理员，不影响游客建号');
      } catch {
        fail('管理员初始化', '无法查询管理员初始化状态');
      }
    }
    warn('写权限与业务联调', '本检查不写数据库，未验证 INSERT/UPDATE、全部约束或建号事务；部署后仍需测试游客首次登录及账号复用');
  } catch (error) {
    // Never print connection details, SQL, passwords or raw driver messages.
    const code = /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'DB_CHECK_FAILED';
    fail('数据库检查', `${code}；检查云函数 VPC、连接配置、数据库初始化及账号权限`);
  } finally {
    if (connection) connection.destroy();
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

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkSetup, schemaTables } = require('../scripts/check-setup');
const { localSettings } = require('../scripts/db-local-setup');
const read = name => fs.readFileSync(path.join(__dirname, '../database', name), 'utf8').replace(/\r\n/g, '\n').trim();
const sql = read('001_init_postgres.sql');
const tables = schemaTables(sql);
const config = () => ({
  driver: 'postgres', port: 9000, tokenTtlSeconds: 43200, isProduction: true,
  jwtSecret: 'test-configuration-value', db: { port: 5432, connectTimeout: 5000, schema: 'game_test',
    ssl: { rejectUnauthorized: true } },
  wechat: { mock: true }, douyin: { mock: true }, corsOrigin: 'https://example.test',
});
const grants = read('bootstrap/002_grant_app.sql');
const gmGrants = read('bootstrap/003_grant_gm.sql');
const resources = ['resource.gem', 'resource.char001001'];
const metadata = tables.map(({ name }) => {
  const line = grants.split('\n').find(line => line.endsWith(' ON ' + name + ' TO game_app;'));
  return { table_name: name, relrowsecurity: true, app_policy: true, client_access: false,
    can_insert: line.includes('INSERT'), can_update: line.includes('UPDATE'), can_update_table: line.includes('UPDATE ON'), can_delete: false };
});
const index = (table_name, columns, kind = 'unique') =>
  ({ table_name, columns, indisprimary: kind === 'pk', indisunique: kind !== 'index' });
const indexes = [
  index('game_players', ['contact_phone']),
  index('game_players', ['contact_email']),
  index('game_player_identities', ['issuer', 'subject'], 'pk'),
  index('game_operations', ['actor_type', 'actor_id', 'request_key']),
  index('game_operations', ['session_id']),
  index('game_asset_ledger', ['player_id', 'request_key']),
  ...['game_point_ledger', 'game_asset_ledger'].flatMap(name => [
    index(name, ['ledger_id'], 'pk'), index(name, ['operation_id']), index(name, ['player_id', 'ledger_id'], 'index'),
  ]),
];
function fixture({
  missing, unique = true, resources = [], badIndex, badPolicy, schema = 'game_test',
  missingContact, operationReadError, invalidNote, missingDeduct, loginMissing,
} = {}) {
  let closed = false;
  const queries = [];
  class Client {
    constructor(options) {
      assert.match(options.options, /search_path=game_test/);
      assert.deepEqual(options.ssl, { rejectUnauthorized: true });
    }
    async connect() {}
    async query(sql, params) {
      queries.push(sql);
      if (missingContact && sql.includes('FROM "game_players" LIMIT 0') && sql.includes(missingContact)) {
        throw Object.assign(new Error('Unknown column'), { code: '42703' });
      }
      if (operationReadError && sql.includes('FROM "game_operations" LIMIT 0') && sql.includes('"internal_note"')) {
        throw Object.assign(new Error('private database error'), { code: operationReadError });
      }
      if (sql.startsWith('SELECT current_schema()')) return { rows: [{ schema_name: schema }] };
      if (sql.includes('FROM game_admins WHERE auth_uid = $1')) {
        assert.match(sql, /enabled = TRUE/);
        assert.deepEqual(params, ['test-operator']);
        return { rows: loginMissing ? [] : [{}] };
      }
      if (sql.includes('FROM pg_class c')) {
        assert.deepEqual(params, [tables.map(t => t.name)]);
        return { rows: metadata.filter(t => t.table_name !== missing)
          .map(t => t.table_name === 'game_operations' ? { ...t, ...badPolicy } : t) };
      }
      if (sql.includes('FROM pg_index')) {
        assert.match(sql, /indisvalid.*indisready.*indpred IS NULL.*indexprs IS NULL/);
        assert.match(sql, /k.position <= i.indnkeyatts/);
        return { rows: indexes.filter(row => unique || row.table_name !== 'game_player_identities')
          .map(row => badIndex ? badIndex(row) : row).filter(Boolean) };
      }
      if (sql.includes('FROM information_schema.columns')) {
        assert.match(sql, /character_maximum_length = 500.*is_nullable = 'YES'/);
        assert.match(sql, /column_default IS NULL/);
        return { rows: invalidNote ? [] : [{}] };
      }
      if (sql.includes('FROM pg_constraint')) return { rows: ['chk_operation_type', 'chk_operation_kind']
        .map(conname => ({ conname, definition: conname === missingDeduct ? '' : "CHECK (kind = 'admin_deduct')" })) };
      if (sql.startsWith('SELECT item_id FROM game_items')) return { rows: resources.map(item_id => ({ item_id })) };
      return { rows: [{ value: 1 }] };
    }
    async end() { closed = true; }
  }
  return {
    loadInventory: () => ({}),
    loadCatalog: () => ['gem', 'char001001'],
    loadWishItems: () => ['resource.gem', 'resource.char001001'],
    load: name => name === 'pg' ? { Client } : {},
    loadConfig: config,
    queries,
    isClosed: () => closed,
  };
}

test('player initialization preflight catches missing catalog IDs before signup', async () => {
  const loadInventory = () => ({ gem: 5, char001004: 1 });
  const missing = await checkSetup({ ...fixture({ resources: ['resource.gem'] }), loadInventory });
  assert.ok(missing.some(r => r.status === 'FAIL' && r.detail.includes('resource.char001004')));
  const ready = await checkSetup({ ...fixture({ resources: ['resource.gem', 'resource.char001004'] }), loadInventory });
  assert.ok(ready.some(r => r.status === 'OK' && r.name === '初始资源目录'));
});

test('schema covers eleven tables and required guest and asset ledger columns', () => {
  assert.equal(tables.length, 11);
  assert.deepEqual(tables.find(t => t.name === 'game_player_identities').columns,
    ['issuer', 'subject', 'player_id', 'created_at']);
  assert.deepEqual(tables.find(t => t.name === 'game_asset_ledger').columns,
    ['ledger_id', 'operation_id', 'player_id', 'request_key', 'request_hash', 'reason', 'changes_json', 'created_at']);
});
test('PostgreSQL schema preserves integer bounds, independent ledgers and idempotency', () => {
  assert.deepEqual((sql.match(/BIGINT GENERATED ALWAYS AS IDENTITY/g) || []).length, 2);
  assert.match(sql, /balance BIGINT NOT NULL DEFAULT 0 CHECK \(balance BETWEEN 0 AND 4294967295\)/);
  assert.match(sql, /balance_after - balance_before = delta/);
  assert.match(sql, /changes_json JSONB NOT NULL/);
  assert.match(sql, /TIMESTAMPTZ\(3\)/);
  assert.match(sql, /enabled BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(sql, /uq_operation_request UNIQUE \(actor_type, actor_id, request_key\)/);
  const ledger = sql.split('CREATE TABLE IF NOT EXISTS game_asset_ledger')[1];
  assert.match(ledger, /UNIQUE \(operation_id\)/);
  assert.match(ledger, /UNIQUE \(player_id, request_key\)/);
  assert.match(ledger, /INDEX IF NOT EXISTS \w+ ON game_asset_ledger \(player_id, ledger_id\)/);
  assert.match(ledger, /REFERENCES game_players \(player_id\)/);
  assert.doesNotMatch(ledger, /REFERENCES game_operations/);
  assert.match(read('seeds/002_test_players.sql'), /ON CONFLICT \(player_id\) DO NOTHING/);
  assert.match(read('seeds/003_player_resources.sql'), /ON CONFLICT \(item_id\) DO NOTHING/);
});

test('schema and grants isolate all eleven tables and separate the GM deletion role', () => {
  assert.match(sql, /recipients text := 'PUBLIC'/);
  assert.match(sql, /'anon', 'authenticated'/);
  assert.match(sql, /REVOKE ALL ON TABLE/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  for (const { name } of tables) {
    assert.ok(sql.split('DO $setup$')[1].includes("'" + name + "'"));
    assert.ok(grants.includes("'" + name + "'"));
    assert.equal(gmGrants.includes("'" + name + "'"), !['game_items', 'game_reward_rules', 'game_admins'].includes(name));
  }
  assert.match(grants, /GRANT SELECT, UPDATE \(created_at\) ON game_admins TO game_app/);
  for (const table of ['game_operations', 'game_point_ledger', 'game_asset_ledger']) {
    assert.ok(grants.includes('GRANT SELECT, INSERT ON ' + table + ' TO game_app;'));
  }
  assert.doesNotMatch(grants, /\b(?:DELETE|TRUNCATE|PASSWORD)\b/);
  assert.match(gmGrants, /GRANT SELECT, DELETE ON TABLE/);
  assert.match(gmGrants, /WITH CHECK \(false\)/);
  assert.match(gmGrants, /GRANT UPDATE \(updated_at\) ON game_players/);
  assert.doesNotMatch(gmGrants, /\b(?:INSERT|TRUNCATE|PASSWORD)\b/);
});

test('local setup uses a dedicated login, rejects unsafe inputs, and supports a dedicated schema', () => {
  const env = { LOCAL_APP_PASSWORD: 'test-only' };
  const defaults = localSettings(env);
  assert.equal(defaults.schema, 'public');
  assert.equal(defaults.admin.port, 5432);
  assert.equal(defaults.admin.user, 'postgres');
  assert.equal(defaults.gmPassword, '');
  assert.equal(localSettings({ ...env, LOCAL_GM_PASSWORD: 'separate' }).gmPassword, 'separate');
  assert.equal(defaults.seeds.length, 3);
  assert.equal(localSettings({ ...env, LOCAL_DB_SCHEMA: 'trendy' }).schema, 'trendy');
  assert.deepEqual(localSettings({ ...env, LOCAL_SEEDS: '' }).seeds, []);
  for (const overrides of [
    { NODE_ENV: 'production' }, { LOCAL_DB_HOST: 'db.example.test' }, { LOCAL_DB_PORT: '0' },
    { LOCAL_DB_NAME: 'template1' }, { LOCAL_APP_PASSWORD: '' }, { LOCAL_APP_USER: 'postgres' },
    { LOCAL_APP_USER: 'game_gm' }, { LOCAL_GM_PASSWORD: env.LOCAL_APP_PASSWORD },
    { LOCAL_GM_PASSWORD: 'root', LOCAL_DB_ROOT_PASSWORD: 'root' },
    { LOCAL_GM_PASSWORD: 'separate', LOCAL_DB_ROOT_USER: 'game_gm' },
    { LOCAL_APP_USER: 'authenticated' }, { LOCAL_APP_USER: 'bad;sql' }, { LOCAL_DB_SCHEMA: 'pg_catalog' },
    { LOCAL_DB_SCHEMA: 'private,public' }, { LOCAL_DB_SCHEMA: 'a'.repeat(64) },
  ]) assert.throws(() => localSettings({ ...env, ...overrides }));
});

test('preflight verifies both operation type checks support admin deductions', async () => {
  assert.match(sql, /chk_operation_type CHECK .*'admin_deduct'/);
  assert.match(sql, /chk_operation_kind CHECK [\s\S]*?kind = 'admin_deduct'[\s\S]*?points_delta < 0/);
  for (const missingDeduct of ['chk_operation_type', 'chk_operation_kind']) {
    const result = await checkSetup(fixture({ missingDeduct, resources }));
    assert.ok(result.some(r => r.name === '后台积分调整' && r.status === 'FAIL'));
  }
});

test('internal note only belongs to operations and requires a nullable 500-character column and SELECT', async () => {
  const definition = 'internal_note VARCHAR(500) NULL DEFAULT NULL';
  assert.ok(sql.includes(definition));
  assert.deepEqual(tables.filter(t => t.columns.includes('internal_note')).map(t => t.name), ['game_operations']);
  for (const options of [{ operationReadError: '42703' }, { invalidNote: true }]) {
    const input = fixture({ ...options, resources });
    const failures = (await checkSetup(input)).filter(row => row.status === 'FAIL');
    assert.deepEqual(failures.map(row => row.name), ['积分内部备注']);
    assert.match(failures[0].detail, /database\/001_init_postgres\.sql/);
    assert.ok(input.queries.every(q => q.startsWith('SELECT ')));
  }
  const denied = await checkSetup(fixture({ resources, operationReadError: '42501' }));
  assert.ok(denied.some(row => row.status === 'FAIL' && /SELECT.*internal_note/.test(row.detail)));
  assert.doesNotMatch(JSON.stringify(denied), /private database error/);
  for (const invalid of ['', 'internal_note VARCHAR(50) NULL DEFAULT NULL', "internal_note VARCHAR(500) DEFAULT ''",
    'internal_note VARCHAR(500) NOT NULL DEFAULT NULL']) {
    const stale = fixture();
    const result = await checkSetup({ ...stale, schema: () => sql.replace(definition, invalid) });
    assert.ok(result.some(row => row.name === '初始化 SQL' && row.status === 'FAIL'));
    assert.equal(stale.queries.length, 0);
  }
});

test('contact preflight requires all fields and independent unique keys', async () => {
  for (const field of ['contact_phone', 'contact_email']) {
    assert.ok(sql.includes('UNIQUE (' + field + ')'));
    for (const replacement of [null, index('game_players', [field], 'index'),
      index('game_players', [field, 'contact_version'])]) {
      const result = await checkSetup(fixture({ resources,
        badIndex: row => row.columns[0] === field ? replacement : row }));
      assert.deepEqual(result.filter(row => row.status === 'FAIL').map(row => row.name), ['玩家联系方式']);
    }
  }
  for (const missingContact of ['contact_phone', 'contact_email', 'contact_version']) {
    const result = await checkSetup(fixture({ missingContact, resources }));
    assert.deepEqual(result.filter(row => row.status === 'FAIL').map(row => row.name), ['玩家联系方式']);
  }
  const outdated = fixture();
  const result = await checkSetup({ ...outdated, schema: () => sql.replace('contact_version', 'old_version') });
  assert.ok(result.some(row => row.name === '初始化 SQL' && row.status === 'FAIL'));
  assert.equal(outdated.queries.length, 0);
});

test('offline preflight catches invalid schema and pool size without connecting', async () => {
  const input = fixture();
  const cfg = config();
  cfg.db.schema = 'private, public';
  cfg.db.connectionLimit = 0;
  const results = await checkSetup({ ...input, skipDb: true, loadConfig: () => cfg });
  assert.deepEqual(results.filter(r => r.status === 'FAIL').map(r => r.name), ['DB_SCHEMA', 'DB_POOL_SIZE']);
  assert.equal(input.queries.length, 0);
});

test('preflight fails on an unexpected schema, client access, missing RLS or excessive permissions', async () => {
  const wrong = fixture({ schema: 'public' });
  const result = await checkSetup(wrong);
  assert.ok(result.some(r => r.status === 'FAIL' && r.detail.includes('DB_SCHEMA')));
  assert.equal(wrong.queries.length, 1);
  assert.ok(wrong.isClosed());
  for (const badPolicy of [{ relrowsecurity: false }, { client_access: true }, { app_policy: false },
    { can_insert: false }, { can_update: true }, { can_update_table: true }, { can_delete: true }]) {
    const result = await checkSetup(fixture({ resources, badPolicy }));
    assert.ok(result.some(r => r.status === 'FAIL' && r.name === 'game_operations'));
  }
});

test('successful database check is read-only and releases connection', async () => {
  const input = fixture({ resources });
  const result = await checkSetup(input);
  assert.deepEqual(result.filter(r => r.status === 'FAIL'), []);
  for (const name of ['玩家联系方式', '资产流水索引', '积分流水索引', '操作幂等索引', '积分内部备注']) {
    assert.ok(result.some(r => r.name === name && r.status === 'OK'));
  }
  assert.ok(input.queries.every(q => q.startsWith('SELECT ')));
  assert.ok(input.isClosed());
  assert.ok(result.some(r => r.name === '写权限与业务联调' && r.status === 'WARN'));
});

test('configured operator must have an enabled admin record even if another owner exists', async () => {
  for (const loginMissing of [false, true]) {
    const loadConfig = () => ({ ...config(), adminLogin: { username: 'test-operator' } });
    const checks = await checkSetup({ ...fixture({ resources, loginMissing }), loadConfig });
    assert.equal(checks.find(row => row.name === '后台登录').status, loginMissing ? 'FAIL' : 'OK');
    assert.doesNotMatch(JSON.stringify(checks), /test-operator/);
  }
});

test('missing tables and incomplete ledger or receipt indexes fail preflight', async () => {
  const oldPackage = fixture();
  const invalidSchema = await checkSetup({ ...oldPackage, schema: () => sql.split('CREATE TABLE IF NOT EXISTS game_asset_ledger')[0] });
  assert.ok(invalidSchema.some(r => r.name === '初始化 SQL' && r.status === 'FAIL'));
  assert.equal(oldPackage.queries.length, 0);
  const old = await checkSetup(fixture({ missing: 'game_asset_ledger' }));
  assert.ok(old.some(r => r.name === 'game_asset_ledger' && r.status === 'FAIL'));
  for (const row of indexes.filter(row => ['game_asset_ledger', 'game_point_ledger', 'game_operations'].includes(row.table_name))) {
    const badIndex = r => r !== row ? r : !r.indisunique ? null : { ...r, indisprimary: false, indisunique: false };
    const result = await checkSetup(fixture({ badIndex, resources }));
    assert.ok(result.some(r => r.status === 'FAIL' && r.detail.includes('(' + row.columns.join(', ') + ')')));
  }
});
test('preflight requires all drawable skins even when none are initially granted', async () => {
  const results = await checkSetup(fixture({ resources: ['resource.gem'] }));
  assert.ok(results.some(r => r.name === '祈愿物品目录' && r.status === 'FAIL' && r.detail.includes('resource.char001001')));
});
test('empty starter grants still require non-wish inventory items in game_items', async () => {
  const result = await checkSetup({
    ...fixture({ resources: ['resource.gem', 'resource.char001001'] }),
    loadInventory: () => ({}),
    loadCatalog: () => ['gem', 'char001001', 'toys'],
  });
  assert.ok(result.some(r => r.name === '初始资源' && r.status === 'OK' && r.detail.includes('0 种')));
  const failures = result.filter(r => r.status === 'FAIL');
  assert.deepEqual(failures.map(r => r.name), ['完整资产目录']);
  assert.match(failures[0].detail, /resource\.toys/);
});
test('default catalog preflight includes every ordinary resource and skin', async () => {
  const result = await checkSetup({ ...fixture(), loadCatalog: undefined, loadWishItems: () => [] });
  const missing = result.find(r => r.name === '完整资产目录' && r.status === 'FAIL');
  assert.ok(missing);
  for (const table of ['Resource', 'WishSkin']) {
    for (const id of Object.keys(require('../src/config/tables/' + table + '.json'))) {
      assert.ok(missing.detail.includes('resource.' + id), id);
    }
  }
});
test('preflight distinguishes catalog loading failures from invalid starter grants', async () => {
  const broken = () => { throw new Error('private path'); };
  const input = { ...fixture(), skipDb: true };
  const catalog = await checkSetup({ ...input, loadCatalog: broken });
  assert.deepEqual(catalog.filter(r => r.status === 'FAIL').map(r => r.name), ['资产配置']);
  assert.ok(catalog.some(r => r.name === '初始资源' && r.status === 'OK'));
  const dependent = await checkSetup({ ...input, loadCatalog: broken, loadInventory: broken });
  assert.ok(dependent.some(r => r.name === '初始资源' && r.status === 'SKIP'));
  const initial = await checkSetup({ ...input, loadInventory: broken });
  assert.deepEqual(initial.filter(r => r.status === 'FAIL').map(r => r.name), ['初始资源']);
  assert.ok(initial.some(r => r.name === '资产配置' && r.status === 'OK'));
  assert.ok(!JSON.stringify([catalog, dependent, initial]).includes('private path'));
});
test('missing dependencies and invalid configuration remain diagnosable without secret output', async () => {
  const result = await checkSetup({
    load: () => { throw new Error('private dependency path'); },
    loadConfig: () => { throw new Error('private password'); },
  });
  assert.equal(result.filter(r => r.status === 'FAIL').length, 3);
  assert.ok(!JSON.stringify(result).includes('private'));
});
test('missing tables and missing identity uniqueness fail the check', async () => {
  const result = await checkSetup(fixture({ missing: 'game_players', unique: false }));
  assert.ok(result.some(r => r.name === 'game_players' && r.status === 'FAIL'));
  assert.ok(result.some(r => r.name === '身份唯一键' && r.status === 'FAIL'));
});
test('skip-db never connects', async () => {
  const input = fixture();
  const result = await checkSetup({ ...input, skipDb: true });
  assert.equal(input.queries.length, 0);
  assert.ok(result.some(r => r.name === '数据库' && r.status === 'SKIP'));
});
test('database errors are redacted and return a failed check', async () => {
  const result = await checkSetup({
    loadConfig: config,
    load: () => ({ Client: class { async connect() { throw Object.assign(new Error('secret password and host'), { code: 'ECONNREFUSED' }); } async end() {} } }),
  });
  assert.ok(result.some(r => r.status === 'FAIL' && r.detail.includes('ECONNREFUSED')));
  assert.ok(!JSON.stringify(result).includes('secret password'));
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkSetup, schemaTables } = require('../scripts/check-setup');
const sql = fs.readFileSync(path.join(__dirname, '../database/001_init_mysql.sql'), 'utf8');
const tables = schemaTables(sql);
const config = () => ({
  driver: 'mysql', port: 9000, tokenTtlSeconds: 43200, isProduction: true,
  jwtSecret: 'test-configuration-value', db: { port: 3306, connectTimeout: 5000 },
  wechat: { mock: true }, douyin: { mock: true }, corsOrigin: 'https://example.test',
});
const assetIndexes = [
  { Non_unique: 0, Key_name: 'PRIMARY', Seq_in_index: 1, Column_name: 'ledger_id' },
  { Non_unique: 0, Key_name: 'operation', Seq_in_index: 1, Column_name: 'operation_id' },
  { Non_unique: 0, Key_name: 'request', Seq_in_index: 2, Column_name: 'request_key' },
  { Non_unique: 0, Key_name: 'request', Seq_in_index: 1, Column_name: 'player_id' },
  { Non_unique: 1, Key_name: 'history', Seq_in_index: 1, Column_name: 'player_id' },
  { Non_unique: 1, Key_name: 'history', Seq_in_index: 2, Column_name: 'ledger_id' },
];
function fixture({ missing, unique = true, resources = [], indexes = assetIndexes } = {}) {
  let closed = false;
  const queries = [];
  const connection = {
    async query({ sql }) {
      queries.push(sql);
      if (sql.startsWith('SELECT item_id FROM game_items')) return [resources.map(item_id => ({ item_id }))];
      if (sql.includes('information_schema.TABLES')) return [tables.filter(t => t.name !== missing)
        .map(t => ({ TABLE_NAME: t.name, ENGINE: 'InnoDB' }))];
      if (sql === 'SHOW INDEX FROM game_asset_ledger') return [indexes];
      if (sql === 'SHOW INDEX FROM game_player_identities') return [unique ? [
        { Non_unique: 0, Key_name: 'PRIMARY', Seq_in_index: 1, Column_name: 'issuer', Sub_part: null },
        { Non_unique: 0, Key_name: 'PRIMARY', Seq_in_index: 2, Column_name: 'subject', Sub_part: null },
      ] : []];
      return [[{ value: 1 }]];
    },
    destroy() { closed = true; },
  };
  return {
    loadInventory: () => ({}),
    loadCatalog: () => ['gem', 'char001001'],
    loadWishItems: () => ['resource.gem', 'resource.char001001'],
    load: name => name === 'mysql2/promise' ? { createConnection: async () => connection } : {},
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
test('console asset table matches the combined schema and grants least privilege', () => {
  const read = name => fs.readFileSync(path.join(__dirname, '../database', name), 'utf8').replace(/\r\n/g, '\n').trim();
  const ledger = read('console_steps/11_game_asset_ledger.sql');
  assert.ok(read('001_init_mysql.sql').includes(ledger));
  assert.match(ledger, /UNIQUE KEY \w+ \(operation_id\)/);
  assert.match(ledger, /UNIQUE KEY \w+ \(player_id, request_key\)/);
  assert.match(ledger, /KEY \w+ \(player_id, ledger_id\)/);
  assert.match(ledger, /REFERENCES game_players \(player_id\)/);
  assert.doesNotMatch(ledger, /REFERENCES game_operations/);
  assert.match(read('console_steps/11_verify.sql'), /'game_asset_ledger'/);
  assert.equal(JSON.parse(read('local/grants.json')).game_asset_ledger, 'SELECT, INSERT');
  assert.match(read('bootstrap/002_create_app_user.sql.example'), /^GRANT SELECT, INSERT +ON .*game_asset_ledger.* TO 'game_app'/m);
  assert.match(read('bootstrap/003_create_gm_user.sql.example'), /^GRANT SELECT, DELETE ON .*game_asset_ledger.* TO 'game_gm'/m);
});
test('successful database check is read-only and releases connection', async () => {
  const input = fixture({ resources: ['resource.gem', 'resource.char001001'] });
  const result = await checkSetup(input);
  assert.equal(result.filter(r => r.status === 'FAIL').length, 0);
  assert.ok(result.some(r => r.name === '资产流水索引' && r.status === 'OK'));
  assert.ok(input.queries.every(q => /^(SELECT|SHOW) /.test(q)));
  assert.ok(input.isClosed());
  assert.ok(result.some(r => r.name === '写权限与业务联调' && r.status === 'WARN'));
});
test('old databases and incomplete asset ledger indexes fail preflight', async () => {
  const oldPackage = fixture();
  const invalidSchema = await checkSetup({ ...oldPackage, schema: () => sql.split('CREATE TABLE IF NOT EXISTS game_asset_ledger')[0] });
  assert.ok(invalidSchema.some(r => r.name === '初始化 SQL' && r.status === 'FAIL'));
  assert.equal(oldPackage.queries.length, 0);
  const old = await checkSetup(fixture({ missing: 'game_asset_ledger' }));
  assert.ok(old.some(r => r.name === 'game_asset_ledger' && r.status === 'FAIL'));
  for (const [indexes, detail] of [
    [assetIndexes.filter(r => r.Key_name !== 'PRIMARY'), '主键 (ledger_id)'],
    [assetIndexes.map(r => r.Key_name === 'operation' ? { ...r, Non_unique: 1 } : r), '唯一键 (operation_id)'],
    [assetIndexes.map(r => r.Column_name === 'request_key' ? { ...r, Sub_part: 16 } : r), '唯一键 (player_id, request_key)'],
    [assetIndexes.filter(r => r.Key_name !== 'history'), '索引 (player_id, ledger_id)'],
  ]) {
    const results = await checkSetup(fixture({ indexes }));
    assert.ok(results.some(r => r.status === 'FAIL' && r.name === '资产流水索引' && r.detail.includes(detail)));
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
    load: () => ({ createConnection: async () => { throw Object.assign(new Error('secret password and host'), { code: 'ECONNREFUSED' }); } }),
  });
  assert.ok(result.some(r => r.status === 'FAIL' && r.detail.includes('ECONNREFUSED')));
  assert.ok(!JSON.stringify(result).includes('secret password'));
});

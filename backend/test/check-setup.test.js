const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkSetup, schemaTables } = require('../scripts/check-setup');
const read = name => fs.readFileSync(path.join(__dirname, '../database', name), 'utf8').replace(/\r\n/g, '\n').trim();
const sql = read('001_init_mysql.sql');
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
const contactIndexes = [
  { Non_unique: 0, Key_name: 'uq_player_contact_phone', Seq_in_index: 1, Column_name: 'contact_phone' },
  { Non_unique: 0, Key_name: 'uq_player_contact_email', Seq_in_index: 1, Column_name: 'contact_email' },
];
function fixture({
  missing, unique = true, resources = [], indexes = assetIndexes, operations = sql,
  playerIndexes = contactIndexes, missingContact, operationReadError,
} = {}) {
  let closed = false;
  const queries = [];
  const connection = {
    async query({ sql }) {
      queries.push(sql);
      if (missingContact && sql.includes('FROM `game_players` LIMIT 0') && sql.includes(missingContact)) {
        throw Object.assign(new Error('Unknown column'), { code: 'ER_BAD_FIELD_ERROR' });
      }
      if (operationReadError && sql.includes('FROM `game_operations` LIMIT 0') && sql.includes('`internal_note`')) {
        throw Object.assign(new Error('private database error'), { code: operationReadError });
      }
      if (sql === 'SHOW INDEX FROM game_players') return [playerIndexes];
      if (sql === 'SHOW CREATE TABLE game_operations') return [[{ 'Create Table': operations }]];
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
  const ledger = read('console_steps/11_game_asset_ledger.sql');
  assert.ok(sql.includes(ledger));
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
test('admin deduction migration matches both schemas and preflight detects old databases', async () => {
  const operations = read('console_steps/09_game_operations.sql');
  const migration = read('migrations/001_admin_deduct.sql');
  assert.ok(sql.includes(operations));
  assert.ok(migration.includes(operations.match(/kind ENUM\(.*?\) NOT NULL/)[0]));
  assert.ok(migration.includes(operations.match(/CONSTRAINT chk_operation_kind CHECK [\s\S]*?\n    \)/)[0]));
  assert.match(migration, /kind = 'admin_deduct'[\s\S]*?points_delta < 0/);
  for (const old of [operations.replace(", 'admin_deduct'", ''), operations.replace("kind = 'admin_deduct'", "kind = 'old'")]) {
    const results = await checkSetup(fixture({ operations: old }));
    assert.ok(results.some(r => r.name === '后台积分调整' && r.status === 'FAIL'));
  }
});
test('internal notes are added only to operations without changing historical reasons or grants', () => {
  const operations = read('console_steps/09_game_operations.sql');
  const definition = 'internal_note VARCHAR(500) NULL DEFAULT NULL';
  assert.ok(sql.includes(operations));
  assert.ok(operations.includes("reason VARCHAR(500) NOT NULL DEFAULT '',\n    " + definition + ','));
  assert.deepEqual(tables.filter(t => t.columns.includes('internal_note')).map(t => t.name), ['game_operations']);
  const migration = read('migrations/003_operation_internal_note.sql').replace(/^--.*$/gm, '').trim();
  assert.equal(migration.replace(/\s+/g, ' '), 'ALTER TABLE game_operations ADD COLUMN ' + definition + ' AFTER reason;');
  assert.equal(JSON.parse(read('local/grants.json')).game_operations, 'SELECT, INSERT');
  assert.match(read('bootstrap/002_create_app_user.sql.example'), /^GRANT SELECT, INSERT +ON .*game_operations +TO 'game_app'/m);
});
test('internal note preflight checks legacy schema, NULL default and column access without writing', async () => {
  const operations = read('console_steps/09_game_operations.sql');
  const definition = 'internal_note VARCHAR(500) NULL DEFAULT NULL';
  const resources = ['resource.gem', 'resource.char001001'];
  const old = operations.replace(definition + ',', '');
  for (const options of [
    { operations: old, operationReadError: 'ER_BAD_FIELD_ERROR' },
    { operations: old },
    { operations: operations.replace(definition, "internal_note VARCHAR(500) DEFAULT ''") },
    { operations: operations.replace(definition, 'internal_note VARCHAR(500) NOT NULL DEFAULT NULL') },
    { operations: operations.replace(definition, 'internal_note VARCHAR(50) DEFAULT NULL') },
  ]) {
    const input = fixture({ ...options, resources });
    const failures = (await checkSetup(input)).filter(row => row.status === 'FAIL');
    assert.deepEqual(failures.map(row => row.name), ['积分内部备注']);
    assert.match(failures[0].detail, /database\/migrations\/003_operation_internal_note\.sql/);
    assert.ok(input.queries.every(q => /^(SELECT|SHOW) /.test(q)));
  }
  const denied = await checkSetup(fixture({ resources, operationReadError: 'ER_COLUMNACCESS_DENIED_ERROR' }));
  assert.ok(denied.some(row => row.status === 'FAIL' && /SELECT.*internal_note/.test(row.detail)));
  assert.doesNotMatch(JSON.stringify(denied), /private database error/);
  const mysql = fixture({ resources, operations: operations.replace(definition, '`internal_note` varchar(500) DEFAULT NULL') });
  assert.ok((await checkSetup(mysql)).some(row => row.name === '积分内部备注' && row.status === 'OK'));
  const stale = fixture();
  const result = await checkSetup({ ...stale, schema: () => sql.replace(operations, old) });
  assert.ok(result.some(row => row.name === '初始化 SQL' && row.status === 'FAIL'));
  assert.equal(stale.queries.length, 0);
});
test('contact migration adds only the columns and unique keys from both player schemas', () => {
  const players = read('console_steps/01_game_players.sql');
  assert.ok(sql.includes(players));
  const definitions = [
    'contact_phone VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL',
    'contact_email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NULL',
    'contact_version INT UNSIGNED NOT NULL DEFAULT 0',
    'UNIQUE KEY uq_player_contact_phone (contact_phone)',
    'UNIQUE KEY uq_player_contact_email (contact_email)',
  ];
  for (const definition of definitions) assert.ok(players.includes(definition));
  const migration = read('migrations/002_player_contacts.sql').replace(/^--.*$/gm, '').trim();
  assert.match(migration, /^ALTER TABLE game_players\s+[^;]+;$/);
  assert.deepEqual(migration.replace(/^ALTER TABLE game_players\s+|;$/g, '').split(/,\s*/)
    .map(part => part.replace(/^ADD (?:COLUMN )?/, '')), definitions);
});
test('contact preflight requires all fields and full independent unique keys', async () => {
  const [phone, email] = contactIndexes;
  for (const input of [
    ...['contact_phone', 'contact_email', 'contact_version'].map(missingContact => ({ missingContact })),
    { playerIndexes: [email] },
    { playerIndexes: [phone, { ...email, Non_unique: 1 }] },
    { playerIndexes: [{ ...phone, Sub_part: 8 }, email] },
    { playerIndexes: [phone, { ...email, Key_name: phone.Key_name, Seq_in_index: 2 }] },
  ]) {
    const result = await checkSetup(fixture({ ...input, resources: ['resource.gem', 'resource.char001001'] }));
    const failures = result.filter(row => row.status === 'FAIL');
    assert.deepEqual(failures.map(row => row.name), ['玩家联系方式']);
    assert.match(failures[0].detail, /database\/migrations\/002_player_contacts\.sql/);
  }
  const outdated = fixture();
  const result = await checkSetup({ ...outdated, schema: () => sql.replace('contact_version', 'old_version') });
  assert.ok(result.some(row => row.name === '初始化 SQL' && row.status === 'FAIL'));
  assert.equal(outdated.queries.length, 0);
});
test('successful database check is read-only and releases connection', async () => {
  const input = fixture({ resources: ['resource.gem', 'resource.char001001'] });
  const result = await checkSetup(input);
  assert.equal(result.filter(r => r.status === 'FAIL').length, 0);
  assert.ok(result.some(r => r.name === '玩家联系方式' && r.status === 'OK'));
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

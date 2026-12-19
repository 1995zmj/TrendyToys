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
function fixture({ missing, unique = true, resources = [] } = {}) {
  let closed = false;
  const queries = [];
  const connection = {
    async query({ sql }) {
      queries.push(sql);
      if (sql.startsWith('SELECT item_id FROM game_items')) return [resources.map(item_id => ({ item_id }))];
      if (sql.includes('information_schema.TABLES')) return [tables.filter(t => t.name !== missing)
        .map(t => ({ TABLE_NAME: t.name, ENGINE: 'InnoDB' }))];
      if (sql.startsWith('SHOW INDEX')) return [unique ? [
        { Non_unique: 0, Key_name: 'PRIMARY', Seq_in_index: 1, Column_name: 'issuer', Sub_part: null },
        { Non_unique: 0, Key_name: 'PRIMARY', Seq_in_index: 2, Column_name: 'subject', Sub_part: null },
      ] : []];
      return [[{ value: 1 }]];
    },
    destroy() { closed = true; },
  };
  return {
    loadInventory: () => ({}),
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

test('schema covers ten tables and required guest columns', () => {
  assert.equal(tables.length, 10);
  assert.deepEqual(tables.find(t => t.name === 'game_player_identities').columns,
    ['issuer', 'subject', 'player_id', 'created_at']);
});
test('successful database check is read-only and releases connection', async () => {
  const input = fixture();
  const result = await checkSetup(input);
  assert.equal(result.filter(r => r.status === 'FAIL').length, 0);
  assert.ok(input.queries.every(q => /^(SELECT|SHOW) /.test(q)));
  assert.ok(input.isClosed());
  assert.ok(result.some(r => r.name === '写权限与业务联调' && r.status === 'WARN'));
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

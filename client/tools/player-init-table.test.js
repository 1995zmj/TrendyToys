'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildTable, buildSeed, readTable, target, seed } = require('./player-init-table');
const { baseIds, loadInitialInventory } = require('../../backend/src/lib/playerInit');

const roster = [{ id: 'char0010', skins: [{ id: '01', name: '霜蓝剑阵', weight: 0 }] }];
function fixture() {
    return [
        [],
        ['id', 'name', 'quantity', 'trialReference'],
        ['string', 'string', 'int', 'int'],
        ['server', 'server', 'server', 'server_no'],
        ['client_no', 'client_no', 'client_no', 'client_no'],
        ...baseIds.map(id => [id, id, id === 'coin' ? 10000 : 0, 999]),
        ['char001001', '旧名', 1, 0],
    ];
}

test('PlayerInit 与服务端配置、物品目录一致，导表不依赖客户端试玩数值', async () => {
    const table = await readTable();
    assert.deepEqual(table, JSON.parse(fs.readFileSync(target, 'utf8')));
    assert.equal(buildSeed(table), fs.readFileSync(seed, 'utf8').replace(/\r\n/g, '\n'));
    assert.deepEqual(loadInitialInventory(table), loadInitialInventory());
});

test('只发正数，皮肤名来自图鉴，允许赠送已启用但不入池的皮肤', () => {
    const rows = fixture();
    rows[5][1] = "Player's energy";
    const table = buildTable(rows, roster);
    assert.deepEqual(loadInitialInventory(table), { coin: 10000, char001001: 1 });
    assert.deepEqual(table.char001001, { name: '霜蓝剑阵', quantity: 1 });
    assert.deepEqual(table.energy, { name: "Player's energy", quantity: 0 });
    const sql = buildSeed(table);
    assert.match(sql, /'Player''s energy', 1, FALSE/);
    assert.doesNotMatch(sql, /game_inventory|10000|999/);
    assert.throws(() => buildTable(rows, []), /Wish\.xlsx/);
    rows.at(-1)[2] = 0;
    assert.deepEqual(loadInitialInventory(buildTable(rows, [])), { coin: 10000 });
});

test('拒绝字段、编号和数量错误，避免错发或少发', () => {
    for (const invalid of [null, undefined, '', '80', -1, 1.5, 4294967296, NaN, true]) {
        const rows = fixture();
        rows[5][2] = invalid;
        assert.throws(() => buildTable(rows, roster), /energy.*整数/);
    }
    const rows = fixture();
    rows[5][2] = 4294967295;
    assert.equal(loadInitialInventory(buildTable(rows, roster)).energy, 4294967295);
    assert.throws(() => buildTable([...rows, rows[5]], roster), /重复/);
    assert.throws(() => buildTable([...rows, ['points', '积分', 1]], roster), /无效/);
    assert.throws(() => buildTable(rows, [{ id: 'char0010', skins: [{ id: '01', name: 'a\\b' }] }]), /名称无效/);
    rows.splice(5, 1);
    assert.throws(() => buildTable(rows, roster), /缺少 energy/);
    rows[3][2] = 'server_no';
    assert.throws(() => buildTable(rows, roster), /quantity/);
});

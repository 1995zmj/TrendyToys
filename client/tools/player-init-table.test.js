'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildTable } = require('./player-init-table');
const { prepareResources, seed } = require('./resource-table');
const { loadInitialInventory } = require('../../backend/src/lib/playerInit');
const { loadResourceCatalog } = require('../../backend/src/lib/resourceCatalog');

const resources = { coin: { name: '金币' }, event_ticket: { name: "Player's ticket" } };
const skins = { char001001: { name: '霜蓝剑阵', enabled: 1 }, char001002: { name: '已下架', enabled: 0 } };

test('物品目录由普通资源与皮肤表决定，服务端和 SQL 包含相同的编号', () => {
    const { catalog, sql } = prepareResources(require('../../backend/src/config/tables/Resource.json'),
        require('../assets/bundle/game/config/game/WishSkin.json'));
    assert.deepEqual(Object.keys(catalog), Object.keys(loadResourceCatalog()));
    assert.equal(sql, fs.readFileSync(seed, 'utf8').replace(/\r\n/g, '\n'));
    assert.deepEqual([...sql.matchAll(/\('resource\.([^']+)'/g)].map(m => m[1]), Object.keys(catalog));
    assert.match(sql, /ON CONFLICT \(item_id\) DO NOTHING;\n$/);
    assert.doesNotMatch(sql, /game_inventory|PlayerInit|quantity/);
});

test('未发放资源、未入池皮肤仍有目录项，发放清单可以为空，资源名称来自各自的表', () => {
    const { catalog, sql } = prepareResources(resources, skins);
    assert.match(sql, /'resource.event_ticket', 'Player''s ticket', 1, FALSE/);
    assert.match(sql, /'resource.char001002'/);
    assert.deepEqual(loadInitialInventory({}, catalog), {});
    const table = buildTable({ coin: { name: '旧名', quantity: 0 }, char001001: { quantity: 1 } }, catalog);
    assert.deepEqual(table, { coin: { name: '金币', quantity: 0 }, char001001: { name: '霜蓝剑阵', quantity: 1 } });
    assert.deepEqual(loadInitialInventory(table, catalog), { char001001: 1 });
    assert.deepEqual(loadInitialInventory({ event_ticket: { quantity: 10 } }, catalog), { event_ticket: 10 });
    assert.throws(() => buildTable({ char001002: { quantity: 1 } }, catalog), /WishSkin/);
});

test('拒绝非法、保留或冒充皮肤的普通资源编号及不安全名称', () => {
    for (const id of ['points', 'constructor', '__proto__', 'toString', 'char001001', 'char999999',
        "bad'id", 'resource.gem', 'a'.repeat(56)]) {
        assert.throws(() => prepareResources({ [id]: { name: '金币' } }, skins), /编号/);
    }
    for (const name of ['', ' ', 'a\\b', 'a\nb', 'a'.repeat(101), null]) {
        assert.throws(() => prepareResources({ coin: { name } }, skins), /名称无效/);
    }
    assert.throws(() => prepareResources(resources, { char001001: { enabled: 1 } }), /缺少名称/);
});

test('初始资源拒绝未知编号和非法数量，未列出的资源无需补零', () => {
    const { catalog } = prepareResources(resources, skins);
    for (const quantity of [null, undefined, '', '80', -1, 1.5, 4294967296, NaN, true]) {
        assert.throws(() => buildTable({ coin: { quantity } }, catalog), /coin.*整数/);
    }
    assert.deepEqual(loadInitialInventory({ coin: { quantity: 4294967295 } }, catalog), { coin: 4294967295 });
    for (const id of ['points', 'unknown', 'char999999', 'constructor']) {
        assert.throws(() => buildTable({ [id]: { quantity: 1 } }, catalog), /未知.*编号/);
    }
});

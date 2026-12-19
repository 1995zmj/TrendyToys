'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readExcel = require('read-excel-file/node');
const { baseIds, loadInitialInventory } = require('../../backend/src/lib/playerInit');
const { readSheets, buildRoster } = require('./wish-table');

const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'config/tables/PlayerInit.xlsx');
const target = path.join(root, 'backend/src/config/player-init.json');
const seed = path.join(root, 'backend/database/seeds/003_player_resources.sql');

function buildTable(rows, roster) {
    const keys = rows[1] || [];
    for (const [key, type] of [['id', 'string'], ['name', 'string'], ['quantity', 'int']]) {
        const column = keys.indexOf(key);
        if (column < 0 || column !== keys.lastIndexOf(key)) throw Error('字段缺失或重复 ' + key);
        if (rows[2]?.[column] !== type || rows[3]?.[column] !== 'server' || rows[4]?.[column] !== 'client_no') {
            throw Error(key + ' 的类型或导出标记不正确');
        }
    }
    const skins = new Map(roster.flatMap(role => role.skins.map(skin => [role.id + skin.id, skin.name])));
    const table = Object.create(null);
    rows.slice(5).forEach((cells, i) => {
        if (cells.every(value => value == null || value === '')) return;
        const line = '第 ' + (i + 6) + ' 行';
        const id = cells[keys.indexOf('id')];
        const name = cells[keys.indexOf('name')];
        const quantity = cells[keys.indexOf('quantity')];
        if (typeof id !== 'string' || (!baseIds.includes(id) && !/^char\d{6}$/.test(id))) {
            throw Error(line + '资源编号无效 ' + id);
        }
        if (Object.hasOwn(table, id)) throw Error(line + '资源编号重复 ' + id);
        const exportName = skins.get(id) ?? name;
        if (typeof name !== 'string' || !name.trim() || typeof exportName !== 'string' ||
            !exportName.trim() || exportName.length > 100 || /[\\\x00-\x1f]/.test(exportName)) {
            throw Error(line + '资源名称无效 ' + id);
        }
        // 数量为零的旧皮肤允许继续留作参考，启用发放时必须能在当前图鉴中找到。
        if (!baseIds.includes(id) && quantity > 0 && !skins.has(id)) {
            throw Error(line + '皮肤未启用或不存在于 Wish.xlsx ' + id);
        }
        table[id] = { name: exportName.trim(), quantity };
    });
    loadInitialInventory(table);
    return { ...table };
}

function buildSeed(table) {
    // game_inventory 以 game_items 为外键。只补新目录项，重复执行不改商品及玩家库存。
    const items = Object.entries(table).map(([id, { name }]) =>
        "    ('resource." + id + "', '" + name.replaceAll("'", "''") + "', 1, FALSE)");
    return '-- Generated from PlayerInit.xlsx. Catalog only, no player grants.\n' +
        'INSERT INTO game_items (item_id, name, point_price, enabled) VALUES\n' +
        items.join(',\n') + '\nON DUPLICATE KEY UPDATE item_id = item_id;\n';
}

async function readTable(file = source) {
    const [rows, sheets] = await Promise.all([readExcel(file, { sheet: 'PlayerInit' }), readSheets()]);
    return buildTable(rows, buildRoster(sheets));
}

function writeIfChanged(file, contents) {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === contents) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

async function sync() {
    const table = await readTable();
    const initial = loadInitialInventory(table);
    writeIfChanged(seed, buildSeed(table));
    writeIfChanged(target, JSON.stringify(table, null, 2) + '\n');
    console.log('已导出新玩家资源', Object.keys(table).length, '项，实际发放', Object.keys(initial).length, '项');
    console.log('首次使用或增加编号时，先执行 backend/database/seeds/003_player_resources.sql，再部署 game-api。');
}

if (require.main === module) sync().catch(error => {
    console.error('[PlayerInit.xlsx]', error.message);
    process.exitCode = 1;
});
module.exports = { buildTable, buildSeed, readTable, target, seed };

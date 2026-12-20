'use strict';

const { loadInitialInventory } = require('../../backend/src/lib/playerInit');

// 初始表只决定发什么和发多少。名称跟随资源目录，未配置的物品不补零行。
function buildTable(rows, catalog) {
    loadInitialInventory(rows, catalog);
    return Object.fromEntries(Object.entries(rows).map(([id, { quantity }]) =>
        [id, { name: catalog[id].name, quantity }]));
}

module.exports = { buildTable };

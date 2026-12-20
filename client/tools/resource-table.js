'use strict';

const path = require('node:path');
const { loadResourceCatalog } = require('../../backend/src/lib/resourceCatalog');

const seed = path.resolve(__dirname, '../../backend/database/seeds/003_player_resources.sql');

// 包含未投放的资源和皮肤。只补 game_items 缺失项，不更改商品设置或玩家库存。
function prepareResources(resources, skins) {
    const catalog = loadResourceCatalog(resources, skins);
    const items = Object.entries(catalog).map(([id, { name }]) => {
        if (!name) throw Error('物品目录缺少名称 ' + id);
        return "    ('resource." + id + "', '" + name.replaceAll("'", "''") + "', 1, FALSE)";
    });
    if (!items.length) throw Error('物品目录为空');
    const sql = '-- Generated from Resource.xlsx and WishSkin.xlsx. Catalog only, no player grants.\n' +
        'INSERT INTO game_items (item_id, name, point_price, enabled) VALUES\n' +
        items.join(',\n') + '\nON DUPLICATE KEY UPDATE item_id = item_id;\n';
    return { catalog, sql };
}

module.exports = { prepareResources, seed };

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { plugin, tablePaths } = require('./table-paths');
const { readTable, readWishTables, validateRoster } = require('./wish-roster');
const player = require('./player-init-table');
const { prepareResources, seed } = require('./resource-table');
const { buildPointsExchange } = require('../assets/script/game/PointsExchange.ts');
const { buildWishPools } = require('../../backend/src/lib/wishPool');
const { write, json, wishCatalog, wishCatalogPath } = require('../../ui-design/tools/theme.cjs');

const root = path.resolve(__dirname, '..');
const entry = path.join(root, 'extensions', plugin, 'dist/main.js');

// 只让插件读 Excel。用空目录隔离每次导出，缺表或校验失败时不会混入上一次的结果。
async function withTables(use) {
    if (!fs.existsSync(entry)) throw Error('请先在 client 运行 npm run init 安装 Oops 导表插件');
    const { profile, outputs } = tablePaths();
    const build = path.join(root, 'build');
    fs.mkdirSync(build, { recursive: true });
    const temp = fs.mkdtempSync(path.join(build, 'tables-'));
    const previous = global.Editor;
    try {
        const config = { ...profile };
        const dirs = {};
        for (const key of Object.keys(outputs)) {
            dirs[key] = path.join(temp, key);
            fs.mkdirSync(dirs[key]);
            config[key] = 'project://' + path.relative(root, dirs[key]).split(path.sep).join('/');
        }
        global.Editor = { Profile: { getProject: async () => config } };
        await require(entry).methods.excelToJson();
        return await use(dirs, outputs);
    } finally {
        if (previous === undefined) delete global.Editor;
        else global.Editor = previous;
        fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
    }
}

function prepareTables(dirs) {
    for (const name of ['Resource', 'PlayerInit']) {
        if (fs.existsSync(path.join(dirs.PathJsonClient, name + '.json'))) {
            throw Error(name + '.xlsx 只能导出到服务端，请检查第 5 行');
        }
    }
    const data = readWishTables(dirs.PathJsonClient);
    const server = name => readTable(name, dirs.PathJsonServer);
    const assets = validateRoster(data.roster);
    const resources = server('Resource');
    const { catalog, sql } = prepareResources(resources, data.skins);
    const inventory = player.buildTable(server('PlayerInit'), catalog);
    if (fs.existsSync(path.join(dirs.PathJsonServer, 'PointsExchange.json'))) {
        throw Error('PointsExchange.xlsx 仅供客户端展示，请检查第 4 行');
    }
    const exchange = buildPointsExchange(readTable('PointsExchange', dirs.PathJsonClient), catalog);
    // 服务端只需要皮肤编号、启用状态和星级。防止表头误改造成两端抽取规则不一致。
    const skins = Object.fromEntries(Object.entries(data.skins).map(([id, { enabled, stars }]) => [id, { enabled, stars }]));
    for (const [name, expected] of [['WishPool', data.pools], ['WishReward', data.rewards], ['WishSkin', skins]]) {
        if (!isDeepStrictEqual(server(name), expected)) throw Error(name + ' 双端配置不一致，请检查第 4、5 行');
    }
    buildWishPools(data.pools, data.rewards, resources, skins);
    // 生成预览也会运行客户端的奖池校验。两端全部通过后才覆盖已发布的文件。
    const preview = wishCatalog(data);
    // 在临时目录同步赠送物品的名称，发布时保留工作簿文件名。
    write(path.join(dirs.PathJsonServer, 'PlayerInit.json'), json(inventory));
    return { ...data, assets, inventory, exchange, sql, preview };
}

function publish(dirs, outputs) {
    const { roster, assets, inventory, exchange, sql, pools, rewards, preview } = prepareTables(dirs);
    for (const [key, folder] of Object.entries(dirs)) {
        for (const file of fs.readdirSync(folder)) {
            write(path.join(outputs[key], file), fs.readFileSync(path.join(folder, file)));
        }
    }
    write(seed, sql);
    write(wishCatalogPath, preview);
    require('./rebuild-moontide-wish')(roster, assets);
    console.log('已同步', roster.length, '位角色，', roster.flatMap(c => c.skins).length, '套皮肤，',
        Object.keys(pools).length, '个奖池，', Object.values(rewards).reduce((n, rows) => n + Object.keys(rows).length, 0),
        '项奖品，', Object.values(inventory).filter(row => row.quantity > 0).length, '项新玩家资源，', exchange.length, '项积分兑换展示');
}

if (require.main === module) withTables(publish).catch(error => {
    console.error('[table:sync]', error.message);
    process.exitCode = 1;
});

module.exports = { withTables, prepareTables };

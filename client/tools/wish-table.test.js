'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withTables, prepareTables } = require('./run-excel-to-json');
const { buildPointsExchange } = require('../assets/script/game/PointsExchange.ts');
const { buildRoster } = require('../assets/script/game/wish/WishRoster.ts');
const { WishState } = require('../assets/script/game/WishState.ts');
const { readWishRoster, readWishTables, readTable } = require('./wish-roster');
const { buildWishPools } = require('../../backend/src/lib/wishPool');
const serverDir = path.resolve(__dirname, '../../backend/src/config/tables');

test('每个奖池的消耗、奖品顺序、星级、保底范围与服务端和离线预览一致', () => {
    const data = readWishTables();
    const pools = WishState.previewPools(data);
    const server = buildWishPools(readTable('WishPool', serverDir), readTable('WishReward', serverDir),
        readTable('Resource', serverDir), readTable('WishSkin', serverDir));
    assert.deepEqual(pools.map(p => p.id), server.map(p => p.info.pool_id));
    for (const [index, pool] of pools.entries()) {
        const { info } = server[index];
        assert.equal(pool.unitCost, info.unit_cost);
        assert.equal(pool.costId, info.cost_id);
        assert.equal(pool.pityCount, info.pity_count);
        assert.equal(pool.pityStars ?? null, info.pity_stars);
        assert.deepEqual(pool.rates.map(({ character, skin, weight }) => [character.id + skin.id, skin.stars, weight]),
            info.rewards.map(r => [r.id, r.stars, r.weight]));
        assert.deepEqual(pool.guaranteed.map(r => r.character.id + r.skin.id),
            info.rewards.filter(r => r.pity_probability > 0).map(r => r.id));
    }
    const { wishCatalogPath, wishCatalog } = require('../../ui-design/tools/theme.cjs');
    assert.equal(fs.readFileSync(wishCatalogPath, 'utf8').replace(/\r\n/g, '\n'), wishCatalog(data));
    assert.equal(wishCatalog(), wishCatalog(data));
    data.roster[0].name = '临时导表角色';
    assert.match(wishCatalog(data), /临时导表角色/);
});

test('Oops 真实工作簿重新导出后逐表一致，不把新玩家资源发往客户端', {
    skip: !fs.existsSync(path.resolve(__dirname, '../extensions/oops-plugin-excel-to-json/dist/main.js')) && '需先运行 npm run init',
}, async () => {
    const originalEditor = global.Editor;
    const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    let temp;
    await withTables((dirs, outputs) => {
        assert.equal(outputs.PathJsonServer, serverDir);
        temp = dirs.PathJsonClient;
        const { roster, inventory, skins, sql, exchange } = prepareTables(dirs);
        assert.deepEqual(roster, readWishRoster());
        assert.deepEqual(inventory, readTable('PlayerInit', dirs.PathJsonServer));
        assert.deepEqual(exchange, buildPointsExchange(readTable('PointsExchange')));
        assert.ok(!fs.existsSync(path.join(dirs.PathJsonServer, 'PointsExchange.json')));
        for (const name of ['Resource', 'PlayerInit', 'WishSkin', 'WishPool', 'WishReward']) {
            assert.deepEqual(readTable(name, dirs.PathJsonServer), readTable(name, serverDir));
        }
        for (const name of ['WishRole', 'WishSkin', 'WishScene', 'WishPool', 'WishReward', 'PointsExchange']) {
            assert.deepEqual(JSON.parse(read(path.join(temp, name + '.json'))),
                require('../assets/bundle/game/config/game/' + name + '.json'));
            const script = 'Table' + name + '.ts';
            assert.equal(read(path.join(dirs.PathTsClient, script)), read(path.join(__dirname, '../assets/script/config', script)));
        }
        for (const name of ['PlayerInit', 'Resource']) {
            assert.ok(!fs.existsSync(path.join(dirs.PathTsClient, 'Table' + name + '.ts')));
            assert.ok(!fs.existsSync(path.join(temp, name + '.json')));
        }
        // 完全不送与只送一件皮肤都不影响全量目录和祈愿校验。
        const init = path.join(dirs.PathJsonServer, 'PlayerInit.json');
        fs.writeFileSync(init, '{}');
        const empty = prepareTables(dirs);
        assert.deepEqual(empty.inventory, {});
        assert.equal(empty.sql, sql);
        const skinId = Object.keys(skins).find(id => skins[id].enabled);
        assert.ok(skinId);
        fs.writeFileSync(init, JSON.stringify({ [skinId]: { name: '临时旧名', quantity: 1 } }));
        assert.equal(prepareTables(dirs).sql, sql);
        assert.deepEqual(readTable('PlayerInit', dirs.PathJsonServer), {
            [skinId]: { name: skins[skinId].name, quantity: 1 },
        });
        const exchangeFile = path.join(temp, 'PointsExchange.json');
        fs.writeFileSync(exchangeFile, JSON.stringify({
            1: { itemId: 'points', name: '错误物品', quantity: 1, points: 5, enabled: 1 },
        }));
        assert.throws(() => prepareTables(dirs), /PointsExchange.*物品不存在/);
        fs.writeFileSync(exchangeFile, '{}');
        assert.deepEqual(prepareTables(dirs).exchange, []);
        fs.writeFileSync(path.join(dirs.PathJsonServer, 'WishReward.json'), '{}');
        assert.throws(() => prepareTables(dirs), /WishReward 双端配置不一致/);
        fs.writeFileSync(path.join(temp, 'PlayerInit.json'), '{}');
        assert.throws(() => prepareTables(dirs), /只能导出到服务端/);
    });
    assert.equal(global.Editor, originalEditor);
    assert.ok(!fs.existsSync(temp));
});

test('积分兑换按顺序编号显示，保留独立展示名称、数量和定价，过滤隐藏项', () => {
    const catalog = { coin: { name: '金币' } };
    const row = { itemId: 'coin', name: '金币福袋', quantity: 500, points: 50, enabled: 1 };
    const rows = {
        5000000001: { ...row, name: '大袋', quantity: 1000, points: 90, description: ' 金色星币 ' },
        5000000000: row,
        1: { ...row, enabled: 0 },
    };
    assert.deepEqual(buildPointsExchange(rows, catalog), [
        { itemId: 'coin', name: '金币福袋', quantity: 500, points: 50, description: '' },
        { itemId: 'coin', name: '大袋', quantity: 1000, points: 90, description: '金色星币' },
    ]);
    assert.deepEqual(buildPointsExchange({ 1: rows[1] }), []);
});

test('兑换表拒绝非法编号、未启用物品、空名称及错误价格、数量和开关', () => {
    const row = { itemId: 'coin', name: '金币', quantity: 500, points: 50, enabled: 1 };
    for (const id of ['0', '-1', '1.5', '01', '9007199254740992']) {
        assert.throws(() => buildPointsExchange({ [id]: row }), /编号/);
    }
    for (const key of ['points', 'quantity']) {
        for (const value of [0, -1, 1.5, undefined, '5', 0x100000000]) {
            assert.throws(() => buildPointsExchange({ 10: { ...row, [key]: value } }), /正整数/);
        }
    }
    for (const invalid of [{ itemId: '' }, { name: '  ' }, { enabled: 2 }, { enabled: undefined }, { description: 3 }]) {
        assert.throws(() => buildPointsExchange({ 10: { ...row, ...invalid } }), /PointsExchange 10/);
    }
    const skin = { ...row, itemId: 'char001001' };
    assert.throws(() => buildPointsExchange({ 10: skin }, { char001001: { enabled: 0 } }), /未启用/);
});

const role = name => ({ name, title: '称号', story: '简介' });
const skin = (enabled, stars) => ({ name: '装扮', enabled, stars, color: '#ffaaff', skin: 'default', idle: 'rest',
    faceX: 0, faceY: 0, width: 160, height: 290, centerX: 0, centerY: -5 });

function fixture() {
    return [
        { char0002: role('甲'), char0001: role('乙') },
        { char000109: skin(1, 3), char000201: skin(0, 1), char000207: skin(1, 5), char000202: skin(1, 4) },
        { char000202: { enabled: 0 }, char000207: { enabled: 1, clip: 'loop_2', background: 'bg.png', cx: 0, cy: -5, height: 42, zoom: 1.1 } },
    ];
}

test('单抽接十连按同一星级门槛逐次结算，客户端与服务端进度一致', () => {
    const [roles, skins, scenes] = fixture();
    const pools = { event: { name: '测试池', enabled: 1, costId: 'coin', unitCost: 5, pityCount: 10, pityStars: 4 } };
    const rewards = { event: { char000109: { weight: 8 }, char000202: { weight: 1 }, char000207: { weight: 1 } } };
    const [server] = buildWishPools(pools, rewards, { coin: {}, ...skins }, skins);
    let roll = 0;
    const state = new WishState({ roster: buildRoster(roles, skins, scenes), pools, rewards });
    state.setAccountPools([server.info]);
    let misses = 0;
    function draw(count) {
        const result = server.draw(count, misses, total => Math.floor(roll * total));
        const client = result.rewards.map(id => state.rewardById(id));
        state.setAccountPity(server.info.pool_id, result.pity_after);
        assert.deepEqual(client.map(r => r.character.id + r.skin.id), result.rewards);
        assert.equal(state.pity, result.pity_after);
        misses = result.pity_after;
        return result;
    }
    for (let i = 0; i < 9; i++) draw(1);
    const batch = draw(10);
    assert.deepEqual(batch.pity_draws, [1]);
    assert.equal(batch.rewards[0], 'char000202');
    assert.equal(misses, 9);
    roll = 0.95;
    assert.deepEqual(draw(1).rewards, ['char000207']);
    assert.equal(misses, 0);
});

test('按表格行顺序选择角色和皮肤，保留前导零，单独控制互动、场景与抽取', () => {
    const tables = fixture();
    const original = structuredClone(tables);
    const roster = buildRoster(...tables);
    assert.deepEqual(tables, original, '不得改写 JsonUtil 缓存');
    const data = {
        roster,
        pools: { demo: { name: '测试池', enabled: 1, costId: 'coin', unitCost: 2, pityCount: 10, pityStars: 4 } },
        rewards: { demo: { char000202: { weight: 1 }, char000109: { weight: 2 } } },
    };
    const state = new WishState(data);
    assert.deepEqual(roster.map(c => c.id), ['char0002', 'char0001']);
    assert.deepEqual(roster[0].skins.map(s => s.id), ['07', '02']);
    assert.equal(roster[0].avatar, 'char000207/avatar.png');
    const focused = state.skinFor('char0002');
    assert.equal(focused.scene, 'cutscene_char000207');
    assert.equal(focused.preview.clip, 'loop_2');
    assert.equal(focused.motion, undefined);
    assert.equal(roster[0].skins[1].scene, undefined);
    assert.equal(state.pool, undefined);
    const [pool] = buildWishPools(data.pools, data.rewards, { coin: {} }, tables[1]);
    state.setAccountPools([pool.info]);
    assert.deepEqual(state.rates.map(r => r.skin.id), ['02', '09']);
    tables[1].char000207.enabled = 0;
    assert.equal(buildRoster(...tables)[0].avatar, 'char000202/avatar.png');
    tables[1].char000202.enabled = 0;
    assert.deepEqual(buildRoster(...tables).map(c => c.id), ['char0001']);
});

test('舰队与白蔷誓约使用各自的时间轴，无需填写循环场景取景', () => {
    for (const id of ['char001004', 'char000708']) {
        const roster = buildRoster({ [id.slice(0, -2)]: role(id) }, { [id]: skin(1, 1) },
            { [id]: { enabled: 1, clip: 'timeline' } });
        assert.equal(roster[0].skins[0].scene, 'cutscene_' + id);
        assert.equal(roster[0].skins[0].preview, undefined);
    }
});

test('拒绝无效取景、错误星级、错误编号和没有资源归属的场景', () => {
    function rejects(change, error) {
        const tables = fixture();
        change(...tables);
        assert.throws(() => buildRoster(...tables), error);
    }
    rejects(roles => roles.bad = role('甲'), /角色编号无效/);
    rejects((_, skins, scenes) => scenes.char000399 = { enabled: 1 }, /场景未关联皮肤/);
    rejects((_, skins, scenes) => scenes.char000207.clip = 'timeline', /尚未配置时间轴 char000207/);
    rejects((_, skins) => skins.char000399 = skin(1, 1), /皮肤未关联角色/);
    rejects((_, skins) => skins.char000109.enabled = 2, /启用值/);
    rejects((_, skins) => delete skins.char000109.stars, /星级无效/);
    rejects((_, skins) => skins.char000109.stars = 6, /星级无效/);
    rejects((_, skins, scenes) => scenes.char000207.background = '../bg.png', /背景文件名/);
    rejects((_, skins, scenes) => scenes.char000207.height = 0, /取景无效/);
    rejects((_, skins, scenes) => scenes.char000207.zoom = 0.5, /背景倍率/);
});

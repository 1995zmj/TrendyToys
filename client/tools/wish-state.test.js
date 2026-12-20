'use strict';

// 使用 Node.js 22.18+ 内置的 TypeScript 支持，无需启动 Creator。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { WishState, costNames } = require('../assets/script/game/WishState.ts');
const { readWishTables, validateRoster } = require('./wish-roster');
const { skin, character, tables } = require('./wish-fixture.cjs');
const real = readWishTables();
const { roster } = real;
const charRoot = path.resolve(__dirname, '../assets/bundle/Char');

test('配表中有可抽奖池也须等待服务端，不会因本地预览改变收藏或打开奖池', () => {
    const data = tables([character('char0001', [skin('01')])]);
    const state = new WishState(data);
    assert.equal(state.skinFor('char0001').id, '01');
    assert.deepEqual(state.openPools, []);
    assert.equal(state.selectPool('moon'), false);
    assert.equal(state.pool, undefined);
    const [preview] = WishState.previewPools(data);
    assert.equal(preview.rates[0].percent, '100%');
    assert.equal(state.pool, undefined);
    assert.equal(state.draw, undefined);
});

test('跨角色同名皮肤按完整编号匹配，浏览分别记忆，不改变可抽列表', () => {
    const a = character('a', [skin('default'), skin('night'), skin('preview')]);
    const b = character('b', [skin('default')]);
    const c = character('c', [skin('default')]);
    const data = tables([c, a, b], { adefault: .5, anight: 1.5, bdefault: 2 });
    const state = new WishState(data);
    assert.deepEqual(state.characters, [c, a, b]);
    const [pool] = WishState.previewPools(data);
    assert.deepEqual(pool.rates, [
        { character: a, skin: a.skins[0], weight: .5, percent: '12.5%' },
        { character: a, skin: a.skins[1], weight: 1.5, percent: '37.5%' },
        { character: b, skin: b.skins[0], weight: 2, percent: '50%' },
    ]);
    state.setAccountPools([serverPool('online', { rewards: [
        { id: 'adefault', stars: 3, weight: 1, probability: .5, pity_probability: 0 },
        { id: 'bdefault', stars: 5, weight: 1, probability: .5, pity_probability: 1 },
    ] })]);
    state.selectSkin('a', 'preview');
    assert.equal(state.skinFor('a').id, 'preview');
    assert.equal(state.skinFor('b').id, 'default');
    assert.equal(state.rewardById('bdefault').skin, state.skinFor('b'));
    assert.equal(state.rewardById('adefault').skin.stars, 3);
    assert.equal(state.rewardById('bdefault').skin.stars, 5);
    assert.deepEqual(state.rates.map(r => r.character.id + r.skin.id), ['adefault', 'bdefault']);
});

test('导表检查小数权重和放大后超限的权重', () => {
    const [pool] = WishState.previewPools(tables(undefined, { a01: .1, a02: .2, a03: .7 }));
    assert.deepEqual(pool.rates.map(r => Math.round(r.weight * pool.weightScale)), [1, 2, 7]);
    assert.throws(() => WishState.previewPools(tables(undefined, { a01: 2 ** 48 })), /权重超限/);
});

test('构造时校验人物、头像、皮肤、权重与显示范围', () => {
    const create = roles => new WishState(tables(roles));
    assert.throws(() => create([]), /配置为空/);
    for (const field of ['id','name','avatar','title','story']) {
        assert.throws(() => create([{...character('x'),[field]:' '}]), /角色信息/);
    }
    assert.throws(() => create([character('x'),character('x')]), /角色 ID 重复/);
    assert.throws(() => create([character('x',[])]), /缺少皮肤/);
    assert.throws(() => create([character('x',[skin('a'),skin('a')])]), /皮肤 ID 重复/);
    for (const stars of [0, 6, 1.1, NaN, '3', undefined]) {
        assert.throws(() => create([character('x',[{...skin('a'),stars}])]), /星级/);
    }
    for (const weight of [0, -1, NaN, Infinity, '1', undefined]) {
        assert.throws(() => WishState.previewPools(tables(undefined, { a01: weight })), /奖品权重/);
    }
    for (const field of ['id','name','skin','avatar','skeleton','idle','motion']) {
        const role = character('x');
        role.skins[0][field] = ' ';
        assert.throws(() => create([role]), /皮肤信息/);
    }
    for (const color of [undefined, null, 0, '#abc', '00aabb', '#12345g', '#0088aaff']) {
        assert.throws(() => create([character('x',[{...skin('a'),color}])]), /皮肤颜色/);
    }
    for (const face of [undefined, null, {}, {x:0}, {x:NaN,y:0}, {x:0,y:Infinity}, {x:'2',y:0}]) {
        assert.throws(() => create([character('x',[{...skin('a'),face}])]), /面部坐标/);
    }
    for (const invalid of [{width:0},{height:-5},{centerX:NaN},{centerY:Infinity}]) {
        const role = character('x');
        Object.assign(role.skins[0].bounds,invalid);
        assert.throws(() => create([role]), /显示范围/);
    }
});

test('每套启用皮肤都对应主立绘，逐套切换保留头像、颜色与面部坐标', () => {
    validateRoster(roster, charRoot);
    const state = new WishState(real);
    for (const role of state.characters) {
        assert.equal(state.skinFor(role.id), role.skins[0]);
        for (const item of role.skins) {
            const key = role.id + item.id;
            assert.equal(item.skeleton, `${key}/${key}.skel`);
            state.selectSkin(role.id, item.id);
            assert.equal(state.skinFor(role.id), item);
        }
    }
});

test('导出检查角色和皮肤编号、主立绘归属、重复登记与遗漏', () => {
    const role = roster[0];
    const item = role.skins[0];
    const check = (change, match) => {
        const copy = structuredClone(roster);
        change(copy[0], copy[0].skins[0]);
        assert.throws(() => validateRoster(copy, charRoot), match);
    };
    check(c => { c.id = role.id.slice(4); }, /角色 ID/);
    for (const id of ['1','001',42]) check((c,s) => { s.id = id; }, /皮肤 ID/);
    check((c,s) => { s.skeleton = 'cutscene_' + s.skeleton; }, /应使用/);
    check((c,s) => { s.color = '#fff'; }, /皮肤颜色/);
    check((c,s) => { delete s.avatar; }, /皮肤缺少头像/);
    check((c,s) => { delete s.face; }, /面部坐标/);
    check((c,s) => { c.skins.push(s); }, /皮肤 ID 重复/);
    assert.throws(() => validateRoster([...roster,role], charRoot), /角色 ID 重复/);
    assert.throws(() => validateRoster(roster.slice(1), charRoot, { requireAll: true }),
        err => err.message.includes('未登记') && err.message.includes(item.skeleton));
});

test('不能选其他人物的皮肤', () => {
    const state = new WishState(tables([character('a'), character('b', [skin('b-only')])]));
    assert.throws(() => state.skinFor('none'), /未知角色/);
    assert.throws(() => state.selectSkin('a','b-only'), /未知角色皮肤/);
    assert.equal(state.skinFor('a').id, 'default');
});

function pityTables() {
    return tables(undefined, { a01: 4, a02: 1, a03: 3 }, { unitCost: 1, pityCount: 10, pityStars: 4 });
}

function serverPool(id, fields) {
    return {
        pool_id: id, pool_version: 'a'.repeat(64), name: '线上祈愿', counts: [1, 10],
        cost_id: 'coin', unit_cost: 17, start_at: '2027-04-02 08:00:00', end_at: '2027-05-02 08:00:00',
        pity_count: 20, pity_stars: 5,
        rewards: [
            { id: 'a02', weight: 3, stars: 5, probability: .375, pity_probability: .75 },
            { id: 'a03', weight: 4, stars: 3, probability: .5, pity_probability: 0 },
            { id: 'a01', weight: 1, stars: 5, probability: .125, pity_probability: .25 },
        ],
        ...fields,
    };
}

test('正式账号按服务端顺序、版本、消耗、档期和星级概率展示，不按本地时钟开关或抽奖', () => {
    const data = pityTables();
    const state = new WishState(data);
    state.setAccountPools([]);
    assert.equal(state.pool, undefined);
    assert.equal(state.accountPoolsUnavailable, false);
    const preview = state.rewardById('a02');
    const rows = [serverPool('online'), serverPool('moon', { start_at: null, end_at: null })];
    const before = structuredClone(rows);
    state.setAccountPools(rows);
    assert.deepEqual(state.openPools.map(pool => pool.id), ['online', 'moon']);
    const pool = state.pool;
    assert.equal(pool.id, 'online');
    assert.equal(pool.version, rows[0].pool_version);
    assert.equal(pool.name, '线上祈愿');
    assert.equal(pool.costId, 'coin');
    assert.equal(pool.costName, '金币');
    assert.equal(pool.unitCost, 17);
    assert.equal(pool.startAt, rows[0].start_at);
    assert.equal(pool.endAt, rows[0].end_at);
    assert.equal(pool.pityCount, 20);
    assert.equal(pool.pityStars, 5);
    assert.deepEqual(pool.rates.map(r => [r.skin.id, r.percent, r.pityPercent]), [
        ['02', '37.5%', '75%'], ['03', '50%', undefined], ['01', '12.5%', '25%'],
    ]);
    assert.deepEqual(pool.starRates, [{ stars: 5, percent: '50%', pityPercent: '100%' }, { stars: 3, percent: '50%' }]);
    assert.equal(preview, state.rewardById('a02'));
    assert.equal(preview.character, state.characters[0]);
    assert.equal(preview.skin, pool.rates[0].skin);
    assert.equal(preview.skin.stars, 5);
    assert.equal(data.roster[0].skins[1].stars, 4);
    assert.deepEqual(rows, before);
});

test('服务端十套等权同星皮肤汇总为 100%，关闭保底后不显示保底概率', () => {
    const skins = Array.from({ length: 10 }, (_, i) => skin(String(i)));
    const state = new WishState(tables([character('a', skins)]));
    const rewards = skins.map(s => ({ id: 'a' + s.id, weight: 1, stars: 5, probability: .1, pity_probability: .1 }));
    state.setAccountPools([serverPool('all', { rewards })]);
    assert.deepEqual(state.pool.starRates, [{ stars: 5, percent: '100%', pityPercent: '100%' }]);
    state.setAccountPools([serverPool('all', {
        pity_count: 0, pity_stars: null, rewards: rewards.map(row => ({ ...row, pity_probability: 0 })),
    })]);
    assert.deepEqual(state.pool.starRates, [{ stars: 5, percent: '100%' }]);
    assert.deepEqual(state.pool.guaranteed, []);
});

test('正式账号刷新保留当前池和各自的保底进度，失效后改选首池，无开放池仍可回放已知皮肤', () => {
    const state = new WishState(pityTables());
    state.setAccountPools([serverPool('a'), serverPool('b')]);
    state.setAccountPity('a', 3);
    state.setAccountPity('b', 15);
    assert.equal(state.pity, 3);
    assert.equal(state.selectPool('b'), true);
    assert.equal(state.pity, 15);
    const newVersion = 'b'.repeat(64);
    state.setAccountPools([serverPool('c'), serverPool('b', { pool_version: newVersion }), serverPool('a')]);
    assert.equal(state.pool.id, 'b');
    assert.equal(state.pool.version, newVersion);
    assert.equal(state.pity, 15);
    state.setAccountPools([serverPool('a')]);
    assert.equal(state.pool.id, 'a');
    assert.equal(state.pity, 3);
    state.setAccountPools([]);
    assert.deepEqual(state.rates, []);
    assert.equal(state.pity, 0);
    assert.equal(state.rewardById('a01').skin, state.skinFor('a'));
    assert.equal(state.rewardById('missing'), undefined);
});

test('缺少皮肤、消耗资源或跨池星级冲突时整池不可抽，其余池仍沿用服务端概率', () => {
    const state = new WishState(pityTables());
    const good = serverPool('good');
    const bad = serverPool('bad');
    bad.rewards[2].id = 'missing';
    const conflict = serverPool('conflict');
    conflict.rewards[1].stars = 2;
    const unknownCost = serverPool('unsupported', { cost_id: 'missing' });
    state.setAccountPools([bad, good, conflict, unknownCost]);
    assert.equal(state.accountPoolsUnavailable, true);
    assert.deepEqual(state.openPools.map(p => p.id), ['good']);
    assert.equal(state.selectPool('bad'), false);
    assert.equal(state.rewardById('a03').skin.stars, 3);
    assert.equal(state.rates[1].percent, '50%');
    state.setAccountPools([bad]);
    assert.equal(state.accountPoolsUnavailable, true);
    assert.equal(state.pool, undefined);
    state.setAccountPools([good]);
    assert.equal(state.accountPoolsUnavailable, false);
    assert.equal(state.pool.id, 'good');
});

test('导表时星级汇总与明细区分基础和保底权重，不改动原始表格', () => {
    const data = pityTables();
    const before = structuredClone(data);
    const [pool] = WishState.previewPools(data);
    assert.deepEqual(pool.starRates, [
        { stars: 5, percent: '37.5%', pityPercent: '75%' },
        { stars: 4, percent: '12.5%', pityPercent: '25%' },
        { stars: 3, percent: '50%' },
    ]);
    assert.deepEqual(pool.rates.map(item => item.pityPercent), [undefined, '25%', '75%']);
    assert.deepEqual(data, before);
});

test('服务端提供的每种消耗资源都映射到对应名称及单价', () => {
    const resources = require('../../backend/src/config/tables/Resource.json');
    const state = new WishState(pityTables());
    for (const costId of Object.keys(costNames)) {
        assert.ok(Object.hasOwn(resources, costId));
        state.setAccountPools([serverPool('online', { cost_id: costId, unit_cost: 2 })]);
        assert.equal(state.pool.costId, costId);
        assert.equal(state.pool.costName, costNames[costId]);
        assert.equal(state.pool.unitCost, 2);
    }
});

test('禁用池同样校验时间、消耗、保底和奖品，允许全池停用', () => {
    const config = pityTables();
    config.pools.moon.enabled = 0;
    assert.equal(WishState.previewPools(config)[0].enabled, 0);
    for (const change of [{ name: '' }, { enabled: 2 }, { costId: 'points' }, { unitCost: 0 }, { unitCost: 1.5 },
        { unitCost: 429496730 }, { startAt: '2026-02-29 12:00:00' }, { endAt: '2026-04-01' },
        { startAt: '2026-01-01 00:00:00', endAt: '2026-01-01 00:00:00' }, { pityCount: -1 },
        { pityCount: 1000001 }, { pityStars: 6 }, { pityStars: undefined }]) {
        const data = structuredClone(config);
        Object.assign(data.pools.moon, change);
        assert.throws(() => WishState.previewPools(data), /奖池|保底/);
    }
    for (const rewards of [{}, { moon: { a01: { weight: 1 } } }, { moon: { missing: { weight: 1 } } },
        { ...config.rewards, orphan: {} }]) {
        assert.throws(() => WishState.previewPools({ ...config, rewards }), /奖池|奖品/);
    }
});

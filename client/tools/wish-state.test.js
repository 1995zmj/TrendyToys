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

test('只有一套皮肤时默认仅预览，单套概率 100%，重复抽到仍只解锁一套', () => {
    const wallet = {gem:1760};
    const outfit = skin('01');
    const role = character('char0001',[outfit]);
    const state = new WishState(wallet, tables([role]), () => 0.9999);
    assert.equal(state.skinFor(role.id), outfit);
    assert.equal(state.owned(role.id, '01'), 0);
    assert.equal(state.collectedFor(role.id), 0);
    assert.equal(state.collected, 0);
    assert.equal(state.total, 0);
    const reward = {character:role,skin:outfit};
    assert.deepEqual(state.rates, [{...reward,weight:1,percent:'100%'}]);
    assert.deepEqual(state.draw(10), Array(10).fill(reward));
    assert.equal(wallet.gem, 160);
    assert.deepEqual(state.draw(1), [reward]);
    assert.equal(wallet.gem, 0);
    assert.equal(state.owned(role.id,'01'), 11);
    assert.equal(state.collectedFor(role.id), 1);
    assert.equal(state.collected, 1);
    assert.equal(state.total, 11);
    assert.equal(new WishState(wallet, tables([role])).collected, 0);
});

test('所有角色的皮肤直接按权重抽取，跨角色同名皮肤分别计数，未入池的只预览', () => {
    const a = character('a',[skin('default'),skin('night'),skin('preview')]);
    const b = character('b',[skin('default')]);
    const c = character('c',[skin('default')]);
    const rolls = [0,0.1249,0.125,0.4999,0.50,0.9999];
    const state = new WishState({gem:960}, tables([c,a,b], { adefault: .5, anight: 1.5, bdefault: 2 }), () => rolls.shift());
    assert.deepEqual(state.characters, [c,a,b]);
    assert.deepEqual(state.rates, [
        {character:a,skin:a.skins[0],weight:.5,percent:'12.5%'},
        {character:a,skin:a.skins[1],weight:1.5,percent:'37.5%'},
        {character:b,skin:b.skins[0],weight:2,percent:'50%'},
    ]);
    const draws = Array.from({length:6}, () => state.draw(1)[0]);
    assert.deepEqual(draws.map(({character,skin}) => [character.id,skin.id]), [
        ['a','default'],['a','default'],['a','night'],['a','night'],['b','default'],['b','default'],
    ]);
    assert.equal(state.owned('a','default'), 2);
    assert.equal(state.owned('a','night'), 2);
    assert.equal(state.owned('a','preview'), 0);
    assert.equal(state.owned('b','default'), 2);
    assert.equal(state.owned('c','default'), 0);
    assert.equal(state.collectedFor('a'), 2);
    assert.equal(state.collectedFor('b'), 1);
    assert.equal(state.collectedFor('c'), 0);
    assert.equal(state.collected, 3);
    assert.equal(state.total, 6);
});

test('小数权重的区间边界与服务端一致，拒绝放大后超限的权重', () => {
    const data = tables(undefined, { a01: .1, a02: .2, a03: .7 });
    const state = new WishState({ gem: 160 }, data, () => .3);
    assert.equal(state.draw(1)[0].skin.id, '03');
    assert.throws(() => new WishState({}, tables(undefined, { a01: 2 ** 48 })), /权重超限/);
});

test('每人独立记忆预览，切换不扣费、不解锁、不改变抽取概率', () => {
    const wallet = {gem:1600};
    const a = character('a',[skin('default'),skin('dawn')]);
    const b = character('b',[skin('default'),skin('dusk')]);
    const state = new WishState(wallet, tables([a,b], { adefault: 1, adawn: 2 }), () => 0.1);
    const rates = state.rates;
    assert.deepEqual(rates.map(r=>r.percent), ['33.33%','66.67%']);
    assert.equal(state.skinFor('a').id, 'default');
    state.selectSkin('a','dawn');
    state.selectSkin('b','dusk');
    assert.equal(state.skinFor('a').id, 'dawn');
    assert.equal(state.skinFor('b').id, 'dusk');
    assert.equal(state.collected, 0);
    assert.equal(state.total, 0);
    assert.equal(wallet.gem, 1600);
    assert.deepEqual(state.draw(10), Array(10).fill({character:a,skin:a.skins[0]}));
    assert.equal(state.skinFor('a').id, 'dawn');
    state.selectSkin('a','default');
    assert.equal(state.owned('a','default'), 10);
    assert.equal(state.owned('a','dawn'), 0);
    assert.equal(state.collected, 1);
    assert.equal(state.total, 10);
    assert.equal(state.skinFor('b').id, 'dusk');
    assert.deepEqual(state.rates, rates);
});

test('余额不足保留预览、余额和持有记录，不消耗随机数', () => {
    const wallet = {gem:319};
    let calls = 0;
    const state = new WishState(wallet, tables([character('a',[skin('day'),skin('night')])]), () => ++calls / 10);
    state.draw(1);
    state.selectSkin('a','night');
    assert.equal(state.draw(1), null);
    assert.equal(state.draw(10), null);
    assert.equal(calls, 1);
    assert.equal(wallet.gem, 159);
    assert.equal(state.owned('a','day'), 1);
    assert.equal(state.owned('a','night'), 0);
    assert.equal(state.total, 1);
    assert.equal(state.skinFor('a').id, 'night');
    wallet.gem += 1;
    assert.equal(state.draw(1)[0].skin.id, 'day');
    assert.equal(wallet.gem, 0);
});

test('构造时校验人物、头像、皮肤、权重与显示范围', () => {
    const create = roles => new WishState({gem:1600}, tables(roles));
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
        assert.throws(() => new WishState({}, tables(undefined, { a01: weight })), /奖品权重/);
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
    const state = new WishState({gem:0}, real);
    for (const role of roster) {
        assert.equal(state.skinFor(role.id), role.skins[0]);
        for (const item of role.skins) {
            const key = role.id + item.id;
            assert.equal(item.skeleton, `${key}/${key}.skel`);
            state.selectSkin(role.id, item.id);
            assert.equal(state.skinFor(role.id), item);
        }
    }
    assert.equal(state.collected, 0);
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

test('不能选其他人物的皮肤，抽取中断不扣费也不留下部分奖励', () => {
    const wallet = {gem:1600};
    let calls = 0;
    const state = new WishState(wallet, tables([character('a'),character('b',[skin('b-only')])]),
        () => ++calls === 7 ? 1 : 0);
    assert.throws(() => state.skinFor('none'), /未知角色/);
    assert.throws(() => state.selectSkin('a','b-only'), /未知角色皮肤/);
    assert.equal(state.skinFor('a').id,'default');
    assert.throws(() => state.draw(2), RangeError);
    assert.throws(() => state.draw(10), /随机数/);
    assert.equal(wallet.gem, 1600);
    assert.equal(state.collected, 0);
    assert.equal(state.total, 0);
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
    const data = pityTables(), wallet = { coin: 1000, gem: 1000 };
    const forbidden = () => assert.fail('正式账号禁止本地时钟、随机和发奖');
    const state = new WishState(wallet, data, forbidden, forbidden, forbidden);
    state.setAccountPools([]);
    assert.equal(state.pool, undefined);
    assert.equal(state.accountPoolsUnavailable, false);
    assert.equal(state.draw(1), null);
    const preview = state.rewardById('a02');
    const rows = [serverPool('online'), serverPool('trial', { start_at: null, end_at: null })];
    const before = structuredClone(rows);
    state.setAccountPools(rows);
    assert.deepEqual(state.openPools.map(pool => pool.id), ['online', 'trial']);
    assert.equal(state.nextPool, undefined);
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
    assert.equal(state.draw(1, 'online'), null);
    assert.equal(state.draw(10), null);
    assert.equal(state.total, 0);
    assert.equal(state.collected, 0);
    assert.deepEqual(wallet, { coin: 1000, gem: 1000 });
    assert.deepEqual(rows, before);
});

test('服务端十套等权同星皮肤汇总为 100%，关闭保底后不显示保底概率', () => {
    const skins = Array.from({ length: 10 }, (_, i) => skin(String(i)));
    const state = new WishState({}, tables([character('a', skins)]));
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
    const state = new WishState({}, pityTables());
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
    const state = new WishState({ gem: 1000 }, pityTables());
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
    assert.equal(state.draw(1), null);
    state.setAccountPools([good]);
    assert.equal(state.accountPoolsUnavailable, false);
    assert.equal(state.pool.id, 'good');
});

test('星级汇总与明细区分基础和保底权重，第十抽只在达标皮肤中按原权重抽取', () => {
    for (const [roll, expected] of [[0, 4], [.24999, 4], [.25, 5], [.99999, 5]]) {
        const data = pityTables();
        const before = structuredClone(data);
        const rolls = [...Array(9).fill(0), roll];
        const state = new WishState({ gem: 10 }, data, () => rolls.shift());
        assert.deepEqual(state.pool.starRates, [
            { stars: 5, percent: '37.5%', pityPercent: '75%' },
            { stars: 4, percent: '12.5%', pityPercent: '25%' },
            { stars: 3, percent: '50%' },
        ]);
        assert.deepEqual(state.rates.map(item => item.pityPercent), [undefined, '25%', '75%']);
        assert.deepEqual(state.draw(10).map(r => r.skin.stars), [...Array(9).fill(3), expected]);
        assert.equal(state.pity, 0);
        assert.deepEqual(data, before);
    }
});

test('单抽与十连共用进度，提前获得四星或五星后重新累计，保底次数可关闭或设为一', () => {
    for (const [roll, expected] of [[.5, 4], [.95, 5]]) {
        const rolls = [0, 0, roll];
        const state = new WishState({ gem: 100 }, pityTables(), () => rolls.shift() ?? 0);
        state.draw(1);
        state.draw(1);
        assert.equal(state.pity, 2);
        assert.equal(state.draw(1)[0].skin.stars, expected);
        assert.equal(state.pity, 0);
        state.draw(1);
        for (let i = 0; i < 2; i++) {
            assert.deepEqual(state.draw(10).map(r => r.skin.stars), [...Array(8).fill(3), 4, 3]);
            assert.equal(state.pity, 1);
        }
    }
    for (const pityCount of [0, 1]) {
        const config = tables(undefined, undefined, { unitCost: 1, pityCount, pityStars: 5 });
        const state = new WishState({ gem: 10 }, config, () => 0);
        assert.deepEqual(state.draw(10).map(r => r.skin.stars), Array(10).fill(pityCount ? 5 : 3));
        assert.equal(state.pity, 0);
    }
});

test('北京时间按秒左闭右开，未开放可预览，旧池的点击不会按新池价格扣费', () => {
    const start = Date.UTC(2028, 1, 28, 16);
    let now = start - 1;
    const data = pityTables();
    const pool = data.pools.trial;
    data.pools = {
        hidden: { ...pool, enabled: 0 },
        first: { ...pool, startAt: '2028-02-29 00:00:00', endAt: '2028-02-29 00:00:01' },
        second: { ...pool, costId: 'coin', startAt: '2028-02-29 00:00:01' },
    };
    const { trial } = data.rewards;
    data.rewards = { hidden: trial, first: trial, second: trial };
    const wallet = { gem: 1, coin: 1 };
    const state = new WishState(wallet, data, () => 0, undefined, () => now);
    assert.equal(state.pool, undefined);
    assert.equal(state.nextPool.id, 'first');
    assert.deepEqual(state.rates, []);
    assert.equal(state.draw(1), null);
    state.selectSkin('a', '02');
    assert.equal(state.skinFor('a').id, '02');
    now = start;
    assert.equal(state.pool.id, 'first');
    assert.equal(state.selectPool('hidden'), false);
    assert.equal(state.selectPool('second'), false);
    now += 999;
    assert.ok(state.draw(1, 'first'));
    now++;
    assert.equal(state.pool.id, 'second');
    assert.equal(state.draw(1, 'first'), null);
    assert.deepEqual(wallet, { gem: 0, coin: 1 });
    assert.equal(state.pity, 0);
    assert.ok(state.draw(1));
    assert.equal(wallet.coin, 0);
});

test('六种消耗只扣对应余额，不足不随机、不改变保底，随机失败后整单回滚', () => {
    const resources = require('../../backend/src/config/tables/Resource.json');
    for (const costId of Object.keys(costNames)) {
        assert.ok(Object.hasOwn(resources, costId));
        const wallet = Object.fromEntries(Object.keys(costNames).map(key => [key, 20]));
        const data = pityTables();
        Object.assign(data.pools.trial, { costId, unitCost: 2 });
        let rolls = 0, commits = 0;
        const state = new WishState(wallet, data, () => ++rolls === 11 ? NaN : 0, () => commits++);
        state.draw(1);
        assert.equal(state.draw(10), null);
        assert.equal(rolls, 1);
        assert.equal(wallet[costId], 18);
        wallet[costId] += 2;
        assert.throws(() => state.draw(10), /随机数/);
        assert.equal(state.pity, 1);
        assert.equal(state.total, 1);
        assert.equal(state.collected, 1);
        assert.equal(state.owned('a', '01'), 1);
        assert.equal(commits, 1);
        assert.ok(Object.values(wallet).every(n => n === 20));
        assert.equal(state.draw(10)[8].skin.stars, 4);
        assert.equal(wallet[costId], 0);
    }
});

test('禁用池同样校验时间、消耗、保底和奖品，允许全池停用', () => {
    const config = pityTables();
    config.pools.trial.enabled = 0;
    assert.equal(new WishState({}, config).pool, undefined);
    for (const change of [{ name: '' }, { enabled: 2 }, { costId: 'points' }, { unitCost: 0 }, { unitCost: 1.5 },
        { unitCost: 429496730 }, { startAt: '2026-02-29 12:00:00' }, { endAt: '2026-04-01' },
        { startAt: '2026-01-01 00:00:00', endAt: '2026-01-01 00:00:00' }, { pityCount: -1 },
        { pityCount: 1000001 }, { pityStars: 6 }, { pityStars: undefined }]) {
        const data = structuredClone(config);
        Object.assign(data.pools.trial, change);
        assert.throws(() => new WishState({}, data), /奖池|保底/);
    }
    for (const rewards of [{}, { trial: { a01: { weight: 1 } } }, { trial: { missing: { weight: 1 } } },
        { ...config.rewards, orphan: {} }]) {
        assert.throws(() => new WishState({}, { ...config, rewards }), /奖池|奖品/);
    }
});

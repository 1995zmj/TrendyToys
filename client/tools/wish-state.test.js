'use strict';

// 使用 Node.js 22.18+ 内置的 TypeScript 支持，无需启动 Creator。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { WishState, wishCost } = require('../assets/script/game/WishState.ts');
const { validateRoster } = require('./wish-roster');
const roster = require('../../config/wish-characters.json');
const charRoot = path.resolve(__dirname, '../assets/bundle/Char');

function skin(id, weight = 1) {
    return { id, name:id, weight, skeleton:'test/actor', skin:'default', idle:'idle',
        color:'#5cB6FF', avatar:'avatars/' + id + '.png', face:{x:-10,y:260},
        bounds:{width:670, height:1166, centerX:-63, centerY:153} };
}

function character(id, skins = [skin('default')]) {
    return { id, name:'角色' + id, avatar:'avatars/' + id, title:'旅人', story:'乘夜车去看海。', skins };
}

test('只有一套皮肤时默认仅预览，单套概率 100%，重复抽到仍只解锁一套', () => {
    const wallet = {gem:1760};
    const outfit = skin('01');
    const role = character('char0001',[outfit]);
    const state = new WishState(wallet, [role], () => 0.9999);
    assert.equal(wishCost, 160);
    assert.equal(state.skinFor(role.id), outfit);
    assert.equal(state.owned(role.id, '01'), 0);
    assert.equal(state.collectedFor(role.id), 0);
    assert.equal(state.collected, 0);
    assert.equal(state.total, 0);
    const reward = {character:role,skin:outfit};
    assert.deepEqual(state.rates, [{...reward,percent:'100%'}]);
    assert.deepEqual(state.draw(10), Array(10).fill(reward));
    assert.equal(wallet.gem, 160);
    assert.deepEqual(state.draw(1), [reward]);
    assert.equal(wallet.gem, 0);
    assert.equal(state.owned(role.id,'01'), 11);
    assert.equal(state.collectedFor(role.id), 1);
    assert.equal(state.collected, 1);
    assert.equal(state.total, 11);
    assert.equal(new WishState(wallet, [role]).collected, 0);
});

test('所有角色的皮肤直接按权重抽取，跨角色同名皮肤分别计数，权重为零的只预览', () => {
    const a = character('a',[skin('default',0.5),skin('night',1.5),skin('preview',0)]);
    const b = character('b',[skin('default',2)]);
    const c = character('c',[skin('default',0)]);
    const rolls = [0,0.1249,0.125,0.4999,0.50,0.9999];
    const state = new WishState({gem:960}, [c,a,b], () => rolls.shift());
    assert.deepEqual(state.characters, [c,a,b]);
    assert.deepEqual(state.rates, [
        {character:a,skin:a.skins[0],percent:'12.5%'},
        {character:a,skin:a.skins[1],percent:'37.5%'},
        {character:b,skin:b.skins[0],percent:'50%'},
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

test('每人独立记忆预览，切换不扣费、不解锁、不改变抽取概率', () => {
    const wallet = {gem:1600};
    const a = character('a',[skin('default'),skin('dawn',2)]);
    const b = character('b',[skin('default',0),skin('dusk',0)]);
    const state = new WishState(wallet, [a,b], () => 0.1);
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
    const state = new WishState(wallet, [character('a',[skin('day'),skin('night')])], () => ++calls / 10);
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
    const create = roles => new WishState({gem:1600},roles);
    assert.throws(() => create([]), /配置为空/);
    for (const field of ['id','name','avatar','title','story']) {
        assert.throws(() => create([{...character('x'),[field]:' '}]), /角色信息/);
    }
    assert.throws(() => create([character('x'),character('x')]), /角色 ID 重复/);
    assert.throws(() => create([character('x',[])]), /缺少皮肤/);
    assert.throws(() => create([character('x',[skin('a'),skin('a')])]), /皮肤 ID 重复/);
    assert.throws(() => create([character('x',[skin('a',0)])]), /总权重/);
    for (const weight of [-1,NaN,Infinity,'1',undefined]) {
        assert.throws(() => create([character('x',[{...skin('a'),weight}])]), /皮肤权重/);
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
    const state = new WishState({gem:0}, roster);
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
    const state = new WishState(wallet, [character('a'),character('b',[skin('b-only')])],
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

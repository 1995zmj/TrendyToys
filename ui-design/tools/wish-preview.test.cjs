'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { readWishTables, wishCatalog } = require('./theme.cjs');
const { createWishPreview, drawPreview } = require('../themes/moontide/shared/wish/pool.js');
const layout = require('../themes/moontide/shared/wish/layout.js');
const { costNames } = require('../../client/assets/script/game/WishState.ts');
const { buildWishPools } = require('../../backend/src/lib/wishPool');

const sample = readWishTables().roster[0];
const skins = [3, 4, 5].map(stars => ({ ...sample.skins[0], id: '0'+stars, stars }));
const roster = [{ ...sample, skins }];
const moon = { name: '月下星愿', enabled: 1, costId: 'gem', unitCost: 160, pityCount: 10, pityStars: 4 };
const prizes = Object.fromEntries(skins.map(({ id }, i) => [sample.id+id, { weight: [6, 3, 1][i] }]));
const preview = (pools, rewards = { moon: prizes }) =>
    createWishPreview(vm.runInNewContext(wishCatalog({ roster, pools, rewards })+'\nofflineWishData'));
const text = (view, page, layer, portrait = false) =>
    layout.wishLayout(page, portrait, view).layers.find(item => item.id === layer).text;

test('首个开放奖池使用北京时间，包含开始时刻且不含结束时刻，全关闭时仍有完整图鉴', () => {
    const timed = { ...moon, startAt: '2030-01-01 08:00:00', endAt: '2030-01-01 09:00:00' };
    const other = { ...timed, startAt: '2030-01-01 08:30:00' };
    const view = preview({ off: { ...moon, enabled: 0 }, timed, other },
        { off: prizes, timed: { [sample.id+'04']: { weight: 1 } }, other: prizes });
    const start = Date.UTC(2030, 0, 1);
    assert.equal(view.at(start-1).next, start);
    assert.equal(view.at(start-1).pool, undefined);
    assert.equal(view.at(start).pool.id, 'timed');
    assert.equal(text(view.at(start), 'book', 'profile.count'), '仅展示');
    assert.equal(view.at(start+1800000).pool.id, 'timed');
    assert.equal(text(view.at(start+1800000), 'book', 'profile.count'), '未获得');
    const closed = view.at(start+3600000);
    assert.equal(drawPreview(closed.pool, 10), undefined);
    assert.equal(text(closed, 'book', 'progress'), '皮肤 0 / 3');
    assert.equal(text(closed, 'gacha', 'title'), '暂无开放奖池');
});

test('图鉴保留展示皮肤，进度只计启用奖池中不重复的皮肤', () => {
    const limited = { [sample.id+'04']: { weight: 1 } };
    const view = preview({ a: moon, b: moon, off: { ...moon, enabled: 0 } },
        { a: limited, b: limited, off: prizes }).at();
    assert.equal(view.all.length, 3);
    assert.equal(text(view, 'book', 'progress'), '皮肤 0 / 1');
});

test('小数权重的区间边界与客户端一致', () => {
    const rows = Object.fromEntries(Object.keys(prizes).map((id, i) => [id, { weight: [0.1, 0.2, 0.7][i] }]));
    const { pool } = preview({ moon }, { moon: rows }).at();
    assert.equal(drawPreview(pool, 1, () => 0.3).get(pool.rates[2]), 1);
});

test('单抽、十连与服务端结果及保底进度一致，四星和五星提前命中都清零', () => {
    const { pool } = preview({ moon }).at();
    const enabled = Object.fromEntries(skins.map(skin => [sample.id + skin.id, { ...skin, enabled: 1 }]));
    const [server] = buildWishPools({ moon }, { moon: prizes }, costNames, enabled);
    let pity = 0;
    assert.equal(pool.rates[1].pityPercent, '75%');
    assert.equal(pool.rates[2].pityPercent, '25%');
    for (const [count, value, misses] of [[10, 0, 0], [1, 0, 1], [1, .65, 0], [1, 0, 1], [1, .95, 0]]) {
        const result = server.draw(count, pity, total => Math.floor(value * total));
        pity = result.pity_after;
        const actual = drawPreview(pool, count, () => value);
        const stars = Array.from(actual, ([item, n]) => Array(n).fill(item.skin.stars)).flat();
        assert.deepEqual(stars, result.rewards.map(id => enabled[id].stars));
        assert.equal(pool.misses, pity);
        assert.equal(pool.misses, misses);
    }
    for (let i = 0; i < 9; i++) drawPreview(pool, 1, () => 0);
    assert.equal(drawPreview(pool, 1, () => .75).get(pool.rates[2]), 1);
    assert.equal(pool.misses, 0);
});

test('消耗名称和金额来自奖池，关闭保底时允许十次全为三星', () => {
    for (const [costId, name] of Object.entries(costNames)) {
        const view = preview({ moon: { ...moon, pityCount: 0, costId, unitCost: 12 } }).at();
        assert.equal(text(view, 'gacha', 'single.cost'), '12 '+name);
        assert.equal(text(view, 'gacha', 'ten.cost', true), '120 '+name);
        assert.equal(drawPreview(view.pool, 10, () => 0).get(view.pool.rates[0]), 10);
        assert.equal(view.pool.misses, 0);
    }
});

test('祈愿和图鉴旋屏复用按钮和头像，保留选中皮肤与抽取结果', () => {
    const script = fs.readFileSync(require.resolve('../themes/moontide/shared/wish/preview.js'), 'utf8');
    class Element {
        children = [];
        dataset = {};
        style = { setProperty() {}, set cssText(value) { this.display = value; } };
        append(el) { this.children.push(el); }
        appendChild(el) { this.firstElementChild = el; return el; }
        setAttribute(key, value) { this[key] = String(value); }
        getAttribute(key) { return this[key]; }
    }
    for (const page of ['book', 'gacha']) {
        const main = new Element(), content = new Element(), events = {};
        const dialog = { querySelector: key => key === 'p' ? content : {}, showModal() { this.open = true; } };
        const context = vm.createContext({
            ...layout, createWishPreview, drawPreview,
            Image: Element, location: { search: '' }, URLSearchParams, clearTimeout, innerWidth: 750, innerHeight: 1334,
            window: { addEventListener(key, fn) { events[key] = fn; } },
            document: { body: { dataset: { page } }, addEventListener() {}, createElement: () => new Element(),
                querySelector: key => key === 'main' ? main : dialog },
        });
        vm.runInContext(wishCatalog({ roster, pools: { moon }, rewards: { moon: prizes } }) + '\n' + script, context);
        const second = main.children.filter(el => el.className === 'outfit')[1];
        const { onclick, firstElementChild } = second;
        onclick({ detail: 1 });
        if (page === 'gacha') main.children.find(el => el['aria-label'] === '祈愿一次').onclick({ detail: 1 });
        const result = content.children[0];
        for (const [width, height] of [[1280, 720], [960, 540], [750, 1334]]) {
            Object.assign(context, { innerWidth: width, innerHeight: height });
            events.resize();
            assert.equal(second.style.width, width > height ? '76px' : '100px');
            assert.equal(second['aria-pressed'], 'true');
            assert.equal(second.onclick, onclick);
            assert.equal(second.firstElementChild, firstElementChild);
            assert.equal(main.children.filter(el => el.className === 'outfit').length, 3);
            if (page === 'gacha') {
                assert.ok(dialog.open);
                assert.equal(content.children.length, 1);
                assert.equal(content.children[0], result);
            }
        }
    }
});

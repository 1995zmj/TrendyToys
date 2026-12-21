const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const { mockBinding } = require('./binding-test-helper.cjs');
const { ExchangeBinding } = require('./bindings/pages.cjs');

const source = readFileSync(join(__dirname, '../assets/script/game/view/ExchangeView.ts'), 'utf8')
    .replace(/^(?:import |const \{ ccclass|@ccclass).*$/gm, '').replace(/^export /gm, '');
const code = stripTypeScriptTypes(source, { mode: 'transform' }) + '\nnew ExchangeView()';
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(offers, refreshBalance, balance) {
    const ui = mockBinding(ExchangeBinding, path => ({
        path, active: true, getComponent() { return this; },
        scrollToTop() { this.offset = 0; },
        getMaxScrollOffset() { return { y: this.maxOffset ?? 0 }; },
    }), (kind, node) => kind === 'Label' ? { node, updateRenderData() {} }
        : kind === 'Sprite' ? { node, spriteFrame: node.path.split('/').pop() } : node);
    const closed = [];
    const view = vm.runInNewContext(code, {
        ExchangeBinding: class {}, UIOpacity: class {}, Color: class {}, ScrollView: class {},
        pointsExchange: () => offers,
        UIID: { Exchange: 6 }, Pages: { close(id) { closed.push(id); view.onBeforeRemove(); } },
        BaseView: class {
            setGameShow() {}
            requireBinding() { return ui; }
            button(node, callback) {
                const button = node.button = { node, interactable: true };
                node.click = () => { if (button.interactable) callback(); };
                return button;
            }
            onDestroy() {}
        },
    });
    view.onAdded({ balance, refreshBalance, onClose: () => closed.push('notified') });
    return { view, ui, closed };
}

const coin = { itemId: 'coin', name: '金币袋', quantity: 2600, points: 1250, description: '' };
const bunny = { itemId: 'toys', name: '雪绒兔玩偶', quantity: 1, points: 50, description: '月光下的雪绒兔。' };

test('清单只展示配表商品和差额，余额未知与零分区分，失败后可重试', async () => {
    let calls = 0;
    const { ui, view } = setup([coin, { ...coin, points: 2500 }], async () => {
        if (++calls === 2) throw Error('offline');
        return calls === 1 ? 1250 : 0;
    });
    assert.equal(ui.balance.string, '—');
    assert.equal(ui.summary.string, '共 2 件奖品');
    assert.equal(ui.states[0].string, '—');
    assert.equal(ui.itemNames[0].string, coin.name);
    assert.equal(ui.quantities[0].string, '×2,600');
    assert.equal(ui.prices[0].string, '1,250 积分');
    assert.equal(ui.itemIcons[0].spriteFrame, 'coin');
    assert.equal(ui.pager.active, false);
    assert.ok(ui.list.active && !ui.detail.active);
    assert.ok(ui.offers[0].button.interactable);
    await flush();
    assert.equal(ui.states[0].string, '积分充足');
    assert.equal(ui.states[1].string, '还差 1,250');
    assert.equal(ui.summary.string, '1 项积分充足');
    view.onGameShow();
    ui.refresh.click();
    await flush();
    assert.equal(calls, 2);
    assert.match(ui.note.string, /失败/);
    assert.equal(ui.refreshText.string, '重试');
    assert.equal(ui.balance.string, '1,250');
    ui.refresh.click();
    await flush();
    assert.equal(ui.balance.string, '0');
    assert.equal(ui.states[0].string, '还差 1,250');
    assert.match(ui.note.string, /仅供查看/);
});

test('刷新期间可以本地翻页，余额到达后保持页码并统计所有商品', async () => {
    const pending = Promise.withResolvers();
    const offers = [...Array(6).fill(coin), { ...coin, itemId: 'new', name: '礼盒', points: 2000 }];
    const { ui } = setup(offers, () => pending.promise, 5);
    assert.ok(ui.pager.active && !ui.previous.button.interactable && ui.next.button.interactable);
    ui.next.click();
    assert.equal(ui.itemNames[0].string, '礼盒');
    assert.equal(ui.itemIcons[0].spriteFrame, 'gift');
    assert.ok(ui.offers[0].active && ui.offers.slice(1).every(row => !row.active));
    pending.resolve(1500);
    await flush();
    assert.equal(ui.pageNumber.string, '第 2 / 2 页');
    assert.equal(ui.states[0].string, '还差 500');
    assert.equal(ui.summary.string, '6 项积分充足');
    assert.equal(ui.next.button.interactable, false);
    ui.previous.click();
    assert.equal(ui.itemIcons[0].spriteFrame, 'coin');
    assert.ok(ui.offers.every(row => row.active));
});

test('点击卡片查看奖品介绍，余额返回或刷新时保留当前详情并更新积分差额', async () => {
    const pending = Promise.withResolvers();
    let calls = 0;
    const { ui, closed } = setup([bunny, coin], () => ++calls === 1 ? pending.promise : Promise.resolve(50));
    assert.equal(ui.quantities[0].string, '×1');
    assert.equal(ui.prices[0].string, '50 积分');
    ui.offers[0].click();
    assert.ok(ui.detail.active && !ui.list.active && !ui.pager.active);
    assert.equal(ui.detailName.string, bunny.name);
    assert.equal(ui.detailIcon.spriteFrame, 'toys');
    assert.equal(ui.detailState.string, '—');
    assert.equal(ui.detailQuantity.string, '每份数量  ×1');
    assert.equal(ui.detailPrice.string, '所需积分  50');
    assert.equal(ui.description.string, bunny.description);
    assert.ok(!ui.previousPrize.button.interactable && ui.nextPrize.button.interactable);
    pending.resolve(12);
    await flush();
    assert.ok(ui.detail.active && !ui.list.active);
    assert.equal(ui.detailState.string, '还差 38');
    ui.refresh.click();
    await flush();
    assert.ok(ui.detail.active && !ui.list.active);
    assert.equal(ui.detailName.string, bunny.name);
    assert.equal(ui.detailState.string, '积分充足');
    ui.back.click();
    assert.ok(ui.list.active && !ui.detail.active);
    assert.equal(ui.states[0].string, '积分充足');
    assert.deepEqual(closed, []);
    assert.equal(calls, 2);
});

test('详情可跨页浏览并重置长介绍的滚动位置，收起和关闭都返回所选奖品所在页', async () => {
    const long = bunny.description.repeat(50);
    const offers = [...Array(5).fill(coin), { ...bunny, description: long }, { ...coin, itemId: 'new', name: '礼盒' }];
    const { ui, closed } = setup(offers, async () => 50, 50);
    await flush();
    ui.viewport.maxOffset = 490;
    ui.offers[5].click();
    assert.ok(ui.detail.active && !ui.pager.active);
    assert.equal(ui.description.string, long);
    assert.equal(ui.scrollHint.active, true);
    ui.viewport.offset = 300;
    ui.viewport.maxOffset = 0;
    ui.nextPrize.click();
    assert.equal(ui.detailName.string, '礼盒');
    assert.equal(ui.detailIcon.spriteFrame, 'gift');
    assert.equal(ui.description.string, '每份包含礼盒 ×2,600。');
    assert.equal(ui.viewport.offset, 0);
    assert.equal(ui.scrollHint.active, false);
    assert.ok(ui.previousPrize.button.interactable && !ui.nextPrize.button.interactable);
    ui.back.click();
    assert.ok(ui.list.active && ui.pager.active && !ui.detail.active);
    assert.equal(ui.pageNumber.string, '第 2 / 2 页');
    assert.equal(ui.itemNames[0].string, '礼盒');
    ui.offers[0].click();
    assert.equal(ui.detailName.string, '礼盒');
    ui.previousPrize.click();
    assert.equal(ui.detailName.string, bunny.name);
    ui.closeBtn.click();
    assert.deepEqual(closed, []);
    assert.ok(ui.list.active && ui.pager.active && !ui.detail.active);
    assert.equal(ui.pageNumber.string, '第 1 / 2 页');
    ui.closeBtn.click();
    assert.deepEqual(closed, [6, 'notified']);
});

test('空清单不显示分页，关闭只通知一次且丢弃迟到的余额', async () => {
    const pending = Promise.withResolvers();
    const { ui, view, closed } = setup([], () => pending.promise, 20);
    assert.ok(ui.empty.active && !ui.pager.active);
    assert.ok(ui.offers.every(row => !row.active));
    ui.closeBtn.click();
    view.onDestroy();
    pending.resolve(9);
    await flush();
    assert.deepEqual(closed, [6, 'notified']);
    assert.equal(ui.balance.string, '20');
});

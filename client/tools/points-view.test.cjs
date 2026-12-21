const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const { NetworkError } = require('./require-client.cjs')('network/NetworkManager');
const { mockBinding } = require('./binding-test-helper.cjs');
const { PointsBinding } = require('./bindings/pages.cjs');

const source = readFileSync(join(__dirname, '../assets/script/game/view/PointsView.ts'), 'utf8')
    .replace(/^(?:import |const \{ ccclass|@ccclass).*$/gm, '').replace(/^export /gm, '');
const code = stripTypeScriptTypes(source, { mode: 'transform' }) + '\nnew PointsView()';
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(history, balance = 20, refreshBalance = async () => balance) {
    const ui = mockBinding(PointsBinding, path => ({
        path, active: true, getComponent() { return this; },
        scrollToTop() { this.offset = 0; },
        getMaxScrollOffset() { return { y: this.maxOffset ?? 0 }; },
    }), (kind, node) => kind === 'Label' ? { node, updateRenderData() {} } : node);
    const balances = [], closed = [], exchanges = [];
    const Pages = {
        async open(id, params) { assert.equal(id, 6); exchanges.push(params); },
        close(id) {
            if (id === 6) return exchanges.at(-1).onClose();
            assert.equal(id, 5);
            view.onBeforeRemove();
        },
    };
    const view = vm.runInNewContext(code, {
        NetworkError, ScrollView: class {}, UIOpacity: class {}, Color: class {}, PointsBinding: class {},
        UIID: { Points: 5, Exchange: 6 }, Pages,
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
    view.onAdded({ api: { history }, balance, refreshBalance, onBalance: n => balances.push(n), onClose: () => closed.push(true) });
    return { view, ui, balances, closed, exchanges, Pages };
}

const entry = (delta, after, reason = '') => ({
    ledger_id: '1', delta, balance_before: after - delta, balance_after: after,
    reason,
    created_at: new Date(2026, 6, 8, 9, 5, 4).toISOString(),
});
const recent = {
    balance: 1250, next_before: '9007199254740993',
    items: [entry(-150, 1250), entry(200, 1400), entry(-100, 1200), entry(1100, 1300), entry(10, 200)],
};

test('从第二页打开独立兑换清单，返回时使用新余额且不重查明细', async () => {
    const calls = [];
    const { ui, view, exchanges } = setup(async before => {
        calls.push(before);
        return before ? { balance: 800, items: [entry(100, 200)], next_before: null } : recent;
    }, 20, async () => 0);
    await flush();
    ui.next.click();
    await flush();
    ui.openExchange.click();
    ui.openExchange.click();
    await flush();
    assert.equal(exchanges.length, 1);
    assert.equal(exchanges[0].balance, 800);
    assert.equal(ui.layout.active, false);
    view.onGameShow();
    assert.equal(await exchanges[0].refreshBalance(), 0);
    exchanges[0].onClose();
    assert.equal(ui.layout.active, true);
    assert.equal(ui.balance.string, '0');
    assert.equal(ui.pageNumber.string, '第 2 页');
    assert.equal(ui.changes[0].string, '+100');
    assert.deepEqual(calls, [undefined, recent.next_before]);
});

test('明细响应晚于兑换清单的余额刷新时，不能覆盖新余额', async () => {
    const pending = Promise.withResolvers();
    const { ui, balances, exchanges } = setup(() => pending.promise, 5, async () => 42);
    ui.openExchange.click();
    await flush();
    await exchanges[0].refreshBalance();
    exchanges[0].onClose();
    pending.resolve(recent);
    await flush();
    assert.equal(ui.balance.string, '42');
    assert.deepEqual(balances, []);
    assert.equal(ui.entries[0].active, true);
});

test('清单打开失败保留明细，重试成功后关闭父窗口会同时关闭清单', async () => {
    const { ui, Pages, closed, exchanges } = setup(async () => recent);
    await flush();
    const open = Pages.open;
    Pages.open = async () => { throw Error('missing'); };
    ui.openExchange.click();
    await flush();
    assert.ok(ui.layout.active && ui.records.active);
    assert.match(ui.status.string, /清单加载失败/);
    Pages.open = open;
    ui.openExchange.click();
    await flush();
    assert.equal(ui.status.string, '');
    let removed = false;
    const onClose = exchanges[0].onClose;
    exchanges[0].onClose = () => { removed = true; onClose(); };
    ui.closeBtn.click();
    assert.equal(removed, true);
    assert.deepEqual(closed, [true]);
});

test('列表只显示摘要，每笔点详情后才显示完整变动信息，不显示内部备注', async () => {
    const full = '活动奖励'.repeat(125);
    const calls = [];
    const { ui } = setup(async cursor => {
        calls.push(cursor);
        return cursor ? {
            balance: 1250, next_before: null,
            items: [entry(200, 500, full), entry(-10, 300, '签到奖励重复发放，追回多发积分'), entry(20, 310)],
        } : { ...recent, items: [
            { ...entry(-150, 1250, '误发追回'), ledger_id: '18446744073709551615', internal_note: '后台工单' },
            entry(200, 1400, '维护补偿'), ...recent.items.slice(2),
        ] };
    });
    await flush();
    assert.equal(ui.detail.active, false);
    assert.equal(ui.fullReason.string, '');
    assert.equal(ui.entries[0].click, undefined);
    assert.ok(ui.detailButtons.every(button => button.button.interactable));
    ui.detailButtons[0].click();
    assert.equal(ui.detail.active, true);
    assert.equal(ui.detailTime.string, '2026-07-08 09:05:04');
    assert.equal(ui.detailTitle.string, '积分扣除');
    assert.equal(ui.detailId.string, '18446744073709551615');
    assert.equal(ui.detailBalance.string, '1,400 → 1,250');
    assert.equal(ui.detailChange.string, '−150');
    assert.ok(ui.detailDebit.active && !ui.detailCredit.active);
    assert.equal(ui.fullReason.string, '误发追回');
    ui.back.click();
    assert.equal(ui.fullReason.string, '');
    ui.detailButtons[1].click();
    assert.equal(ui.fullReason.string, '维护补偿');
    assert.equal(ui.detailBalance.string, '1,200 → 1,400');
    ui.back.click();
    ui.next.click();
    assert.equal(ui.detailButtons[0].button.interactable, false);
    await flush();
    ui.viewport.maxOffset = 490;
    ui.detailButtons[0].click();
    assert.equal(ui.records.active, false);
    assert.equal(ui.detail.active, true);
    assert.equal(ui.detailTitle.string, '积分发放');
    assert.ok(ui.detailCredit.active && !ui.detailDebit.active);
    assert.equal(ui.detailChange.string, '+200');
    assert.equal(ui.fullReason.string, full);
    assert.equal(ui.scrollHint.active, true);
    ui.viewport.offset = 200;
    ui.back.click();
    assert.equal(ui.records.active, true);
    assert.equal(ui.detail.active, false);
    assert.equal(ui.pageNumber.string, '第 2 页');
    ui.viewport.maxOffset = 0;
    ui.detailButtons[1].click();
    assert.equal(ui.detailTitle.string, '积分扣除');
    assert.equal(ui.detailChange.string, '−10');
    assert.equal(ui.fullReason.string, '签到奖励重复发放，追回多发积分');
    assert.equal(ui.viewport.offset, 0);
    assert.equal(ui.scrollHint.active, false);
    ui.back.click();
    ui.detailButtons[2].click();
    assert.equal(ui.fullReason.string, '未提供公开原因');
    assert.equal(ui.detailBalance.string, '290 → 310');
    ui.back.click();
    assert.deepEqual(calls, [undefined, recent.next_before]);
});

test('初次加载、空记录与重试区分开，只有服务端确认的余额才回写大厅', async () => {
    let count = 0;
    const { ui, balances } = setup(async () => {
        if (++count === 1) throw new NetworkError('server', 'NOT_FOUND', 404, 'private');
        return { balance: 0, items: [], next_before: null };
    });
    assert.equal(ui.balance.string, '20');
    assert.match(ui.message.string, /加载/);
    assert.equal(ui.refresh.button.interactable, false);
    await flush();
    assert.match(ui.message.string, /暂未开放/);
    assert.equal(ui.refreshText.string, '重试');
    assert.deepEqual(balances, []);
    ui.refresh.click();
    await flush();
    assert.equal(ui.balance.string, '0');
    assert.equal(ui.empty.active, true);
    assert.match(ui.message.string, /暂无/);
    assert.equal(ui.pager.active, false);
    assert.deepEqual(balances, [0]);
});

test('翻页失败保留原记录，重试沿用游标，当前余额与历史余额独立，回前台刷新最新一页', async () => {
    const cursors = [];
    const { ui, balances, view } = setup(async before => {
        cursors.push(before);
        if (cursors.length === 2) throw Error('offline');
        return before ? { balance: 1400, items: [entry(190, 190)], next_before: null } : recent;
    });
    await flush();
    assert.deepEqual(ui.entries.map(n => n.active), [true,true,true,true,true]);
    assert.equal(ui.descriptions[0].string, '积分扣除');
    assert.equal(ui.times[0].string, '2026-07-08 09:05');
    assert.equal(ui.changes[0].string, '−150');
    assert.equal(ui.changes[3].string, '+1,100');
    assert.ok(ui.debits[0].active && !ui.credits[0].active && ui.credits[1].active);
    assert.ok(!ui.previous.button.interactable && ui.next.button.interactable);
    ui.next.click();
    ui.next.click();
    await flush();
    assert.match(ui.status.string, /失败/);
    assert.equal(ui.pageNumber.string, '第 1 页');
    assert.equal(ui.changes[0].string, '−150');
    ui.refresh.click();
    await flush();
    assert.equal(ui.status.string, '');
    assert.equal(ui.pageNumber.string, '第 2 页');
    assert.ok(ui.previous.button.interactable && !ui.next.button.interactable);
    assert.deepEqual(ui.entries.map(n => n.active), [true,false,false,false,false]);
    assert.equal(ui.balance.string, '1,400');
    ui.detailButtons[0].click();
    assert.equal(ui.detailBalance.string, '0 → 190');
    assert.equal(ui.balance.string, '1,400');
    ui.back.click();
    ui.previous.click();
    await flush();
    assert.equal(ui.pageNumber.string, '第 1 页');
    ui.next.click();
    await flush();
    view.onGameShow();
    await flush();
    assert.equal(ui.pageNumber.string, '第 1 页');
    assert.deepEqual(cursors, [undefined, recent.next_before, recent.next_before, undefined, recent.next_before, undefined]);
    assert.deepEqual(balances, [1250, 1400, 1250, 1400, 1250]);
});

test('关闭后丢弃迟到的成功和失败响应，销毁时不会重复通知大厅', async () => {
    for (const success of [true, false]) {
        const pending = Promise.withResolvers();
        const { view, ui, balances, closed } = setup(() => pending.promise);
        ui.closeBtn.click();
        view.onDestroy();
        if (success) pending.resolve(recent);
        else pending.reject(Error('offline'));
        await flush();
        assert.deepEqual(closed, [true]);
        assert.deepEqual(balances, []);
        assert.equal(ui.balance.string, '20');
        assert.equal(ui.entries.some(n => n.active), false);
    }
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const requireClient = require('./require-client.cjs');
const { TrialSession } = requireClient('game/TrialSession');
const { TrialPresenter } = requireClient('game/TrialPresenter');
const { tables } = require('./wish-fixture.cjs');

test('制作、交付、拆包在执行时检查库存，订单引导和可交付红点独立于奖励', () => {
    const trial = new TrialSession(true);
    const items = trial.inventory;
    assert.equal(trial.hasBadge('order'), true);
    assert.equal(trial.deliverOrder(), false);
    assert.equal(trial.craft(), true);
    assert.equal(trial.craft(), true);
    assert.equal(trial.deliverOrder(), true);
    assert.equal(trial.hasBadge('order'), true);
    assert.equal(trial.deliverOrder(), true);
    assert.equal(trial.hasBadge('order'), false);
    assert.equal(trial.deliverOrder(), false);
    assert.deepEqual(items, { energy: 58, toys: 0, coin: 128880, gem: 3680, packs: 5, cards: 0 });
    for (let i = 0; i < 5; i++) assert.equal(trial.openPack(), true);
    assert.equal(trial.openPack(), false);
    assert.equal(items.cards, 5);
    assert.equal(items.packs, 0);
    for (let i = 0; i < 11; i++) assert.equal(trial.craft(), true);
    assert.equal(trial.craft(), false);
    assert.equal(items.energy, 3);
    assert.equal(items.toys, 11);
    assert.equal(trial.hasBadge('order'), true);
});

test('各奖励只能领取一次，活动已读独立记录', () => {
    const trial = new TrialSession(true);
    for (const id of ['mail', 'gift', 'task', 'calendar']) {
        assert.equal(trial.hasBadge(id), true);
        assert.equal(trial.claim(id), true);
        assert.equal(trial.claim(id), false);
        assert.equal(trial.hasBadge(id), false);
    }
    assert.equal(trial.hasBadge('event'), true);
    trial.readEvent();
    assert.equal(trial.hasBadge('event'), false);
    assert.deepEqual(trial.inventory, { energy: 78, toys: 0, coin: 128940, gem: 3740, packs: 4, cards: 0 });
});

test('重建图鉴仍使用原收藏和钱包，新大厅重置试玩', () => {
    const trial = new TrialSession(true);
    const state = trial.getWishState(tables);
    const [reward] = state.draw(1);
    assert.equal(trial.gem, 3520);
    trial.claim('gift');
    const reopened = trial.getWishState(() => assert.fail());
    assert.equal(reopened.owned(reward.character.id, reward.skin.id), 1);
    reopened.draw(10);
    assert.equal(reopened.total, 11);
    assert.equal(trial.gem, 1980);
    const next = new TrialSession(true);
    assert.equal(next.getWishState(tables).total, 0);
    assert.equal(next.gem, 3680);
    assert.equal(next.hasClaimed('gift'), false);
});

test('平台账号能看图鉴，不加载试玩奖池，无法获得或使用试玩资产', () => {
    const trial = new TrialSession(false);
    assert.equal(trial.hasBadge('order'), false);
    assert.equal(trial.hasBadge('calendar'), false);
    assert.equal(trial.claim('gift'), false);
    assert.equal(trial.craft(), false);
    assert.equal(trial.deliverOrder(), false);
    assert.equal(trial.openPack(), false);
    const wishes = trial.getWishState(() => ({ ...tables(), pools: null, rewards: null }));
    assert.ok(wishes.characters.length);
    assert.equal(wishes.pool, undefined);
    assert.equal(wishes.draw(1), null);
    assert.equal(trial.gem, 0);
});

test('不同池保底各自累计，重建祈愿页保留当前选择、消耗和进度，退出后重置', () => {
    const data = tables(undefined, undefined, { unitCost: 2, pityCount: 3, pityStars: 4 });
    data.pools.alt = { ...data.pools.trial, costId: 'packs', unitCost: 1, pityStars: 5 };
    data.rewards.alt = data.rewards.trial;
    const trial = new TrialSession(true, undefined, () => 0);
    const state = trial.getWishState(() => data);
    assert.equal(state.pool.id, 'trial');
    state.draw(1);
    state.draw(1);
    assert.equal(state.pity, 2);
    assert.ok(state.selectPool('alt'));
    assert.equal(state.pity, 0);
    state.draw(1);
    assert.equal(trial.inventory.packs, 2);
    const reopened = trial.getWishState(() => assert.fail());
    assert.equal(reopened.pool.id, 'alt');
    assert.equal(reopened.pity, 1);
    reopened.selectPool('trial');
    assert.equal(reopened.draw(1)[0].skin.stars, 4);
    assert.equal(reopened.pity, 0);
    reopened.selectPool('alt');
    assert.equal(reopened.pity, 1);
    assert.equal(reopened.draw(1)[0].skin.stars, 3);
    assert.equal(reopened.draw(1)[0].skin.stars, 5);
    assert.equal(reopened.owned('a', '01'), 4);
    assert.equal(trial.inventory.packs, 0);
    assert.equal(trial.gem, 3680 - 6);
    const fresh = new TrialSession(true).getWishState(() => data);
    assert.equal(fresh.pool.id, 'trial');
    assert.equal(fresh.pity, 0);
    assert.equal(fresh.collected, 0);
});

test('试玩弹窗支持连续交付、拆包与祈愿跳转，过期回调不重复发奖', () => {
    let shown, refreshes = 0, wishes = 0;
    const trial = new TrialSession(true, () => refreshes++);
    const presenter = new TrialPresenter(trial, {
        show(title, content, actions) { shown = { title, content, actions }; },
    }, () => wishes++);
    const action = caption => shown.actions.find(([label]) => label === caption)[1];
    presenter.open('workshop');
    for (const caption of ['制作一件', '订单', '交付订单', '开包', '拆开卡包']) action(caption)();
    assert.equal(shown.title, '获得卡片');
    assert.equal(trial.inventory.cards, 1);
    assert.equal(refreshes, 3);
    presenter.open('calendar');
    const claim = action('领取');
    claim();
    claim();
    assert.equal(trial.inventory.coin, 129060);
    assert.equal(refreshes, 4);
    presenter.open('event');
    action('祈愿')();
    assert.equal(wishes, 1);
});

test('每次成功操作只通知一次，失败、已读和重复领取均不通知，祈愿结算后发送新余额', () => {
    const changes = [];
    const trial = new TrialSession(true, (source, change) => {
        assert.equal(source, trial);
        changes.push([change, source.gem, source.getWishState(tables).total]);
    });
    trial.deliverOrder();
    trial.readEvent();
    trial.readEvent();
    trial.claim('gift');
    trial.claim('gift');
    trial.craft();
    trial.deliverOrder();
    trial.openPack();
    const state = trial.getWishState(tables);
    state.draw(10);
    state.draw(10);
    assert.equal(state.draw(10), null);
    assert.deepEqual(changes, [
        ['event', 3680, 0], ['claim', 3740, 0], ['craft', 3740, 0], ['order', 3740, 0],
        ['pack', 3740, 0], ['wish', 2140, 10], ['wish', 540, 20],
    ]);
});

test('祈愿使用入口提供的随机源，失败时不扣费也不广播', () => {
    const changes = [];
    let rolls = 0;
    const trial = new TrialSession(true, (_, change) => changes.push(change), () => ++rolls === 4 ? NaN : 0);
    const state = trial.getWishState(tables);
    assert.throws(() => state.draw(10), /随机数/);
    assert.equal(state.total, 0);
    assert.equal(trial.gem, 3680);
    assert.deepEqual(changes, []);
    assert.equal(state.draw(1)[0].skin, state.rates[0].skin);
    assert.deepEqual(changes, ['wish']);
});

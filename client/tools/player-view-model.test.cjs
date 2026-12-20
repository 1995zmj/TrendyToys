const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { existsSync, readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');
const { TrialSession } = require('./require-client.cjs')('game/TrialSession');
const { tables } = require('./wish-fixture.cjs');

function script(path) {
    const source = readFileSync(path, 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
    return stripTypeScriptTypes(source, { mode: 'transform' });
}

const code = script(join(__dirname, '../assets/script/game/view/PlayerViewModel.ts'));
function load(mvvm) {
    return vm.runInNewContext(code + '\nPlayerViewModel', {
        oops: { mvvm }, Node: { EventType: { NODE_DESTROYED: 'destroyed' } },
    });
}
const label = () => ({ node: new EventEmitter() });

// 插件未安装时也能检查投影、绑定和清理约定。
function setup() {
    const data = new Map();
    const events = new EventEmitter();
    const PlayerViewModel = load({
        add: (fields, tag) => data.set(tag, fields),
        remove: tag => data.delete(tag),
        bindPath: (path, callback) => events.on(path, callback),
        unbindPath: (path, callback) => events.off(path, callback),
    });
    return { PlayerViewModel, data, events };
}

test('初始化立即写入格式化余额，卡包、订单和活动红点使用当前试玩状态', () => {
    const { PlayerViewModel, data } = setup();
    const trial = new TrialSession(true);
    const model = new PlayerViewModel(trial);
    const fields = [...data.values()][0];
    assert.ok(Object.values(fields).every(value => ['string', 'boolean'].includes(typeof value)));
    for (const [key, initial] of Object.entries({ energy: '68', coin: '128,640', gem: '3,680', packs: '3' })) {
        const target = label();
        model.bindLabel(key, target);
        assert.equal(target.string, initial);
    }
    for (const key of ['guest', 'hasPacks', 'mail', 'calendar', 'gift', 'task', 'order', 'event']) {
        const target = new EventEmitter();
        model.bindActive(key, target);
        assert.equal(target.active, true);
    }
    trial.claim('gift');
    trial.craft();
    trial.deliverOrder();
    trial.readEvent();
    for (let i = 0; i < 4; i++) trial.openPack();
    model.sync();
    assert.deepEqual({ ...fields }, {
        energy: '63', coin: '128,760', gem: '3,740', packs: '0', hasPacks: false, guest: true,
        mail: true, calendar: true, gift: false, task: true, order: false, event: false,
    });
    model.dispose();
});

test('平台大厅显示账号库存，未发放时为零，游客试玩仍使用独立余额', () => {
    const { PlayerViewModel, data } = setup();
    const account = Object.freeze({ coin: 10000, gem: 1600, packs: 3 });
    const trial = new TrialSession(false);
    const platform = new PlayerViewModel(trial, account);
    const guest = new PlayerViewModel(new TrialSession(true), account);
    const [actual, preview] = data.values();
    assert.deepEqual([actual.energy, actual.coin, actual.gem, actual.packs], ['0', '10,000', '1,600', '3']);
    assert.equal(actual.hasPacks, true);
    assert.equal(actual.gift, false);
    assert.equal(trial.inventory.gem, 0);
    assert.equal(preview.gem, '3,680');
    const next = Object.freeze({ gem: 1440, char001001: 1 });
    platform.replaceAccount(next);
    guest.replaceAccount(next);
    assert.equal(platform.account, next);
    assert.deepEqual([actual.coin, actual.gem, actual.packs, actual.hasPacks], ['0', '1,440', '0', false]);
    assert.equal(guest.account, account);
    assert.equal(preview.gem, '3,680');
    platform.dispose();
    platform.replaceAccount(account);
    assert.equal(platform.account, next);
    guest.dispose();
});

test('旧服务未返回库存时，平台账号隐藏试玩资产与红点', () => {
    const { PlayerViewModel, data } = setup();
    const model = new PlayerViewModel(new TrialSession(false));
    const fields = [...data.values()][0];
    assert.deepEqual([fields.energy, fields.coin, fields.gem], ['—', '—', '—']);
    for (const key of ['guest', 'hasPacks', 'mail', 'calendar', 'gift', 'task', 'order', 'event']) {
        assert.equal(fields[key], false);
    }
    model.dispose();
});

test('两个大厅路径隔离，手动解绑、节点销毁和退出登录均可安全清理', () => {
    const { PlayerViewModel, data, events } = setup();
    const first = new PlayerViewModel(new TrialSession(true));
    const second = new PlayerViewModel(new TrialSession(true));
    const [a, b] = data.keys();
    assert.equal(data.size, 2);
    const temporary = label(), home = label(), wish = label(), other = label();
    const unbind = first.bindLabel('gem', temporary);
    first.bindLabel('gem', home);
    first.bindLabel('gem', wish);
    second.bindLabel('gem', other);
    unbind();
    unbind();
    wish.node.emit('destroyed');
    assert.equal(events.listenerCount(a + '.gem'), 1);
    events.emit(a + '.gem', '3,520');
    assert.deepEqual([temporary.string, home.string, wish.string, other.string], ['3,680', '3,520', '3,680', '3,680']);
    first.dispose();
    first.dispose();
    assert.equal(home.node.listenerCount('destroyed'), 0);
    assert.deepEqual([...data.keys()], [b]);
    assert.deepEqual(events.eventNames(), [b + '.gem']);
    assert.throws(() => first.bindLabel('gem', label()), /已释放/);
    second.dispose();
    assert.equal(data.size, 0);
    assert.deepEqual(events.eventNames(), []);
});

const lib = join(__dirname, '../extensions/oops-plugin-framework/assets/libs/model-view');
const files = ['JsonOb.ts', 'ViewModel.ts'].map(name => join(lib, name));
test('实际 Oops MVVM 从同一钱包同步大厅与祈愿，只通知变动字段，退出后移除订阅', {
    skip: files.every(path => existsSync(path)) ? false : '未安装本地 Oops 插件',
}, () => {
    const director = new EventEmitter();
    const mvvm = vm.runInNewContext(files.map(script).join('\n') + '\nVM', { director, console });
    const PlayerViewModel = load(mvvm);
    const trial = new TrialSession(true, () => model.sync());
    const model = new PlayerViewModel(trial);
    const home = label(), wish = label(), gift = new EventEmitter();
    const updates = [];
    Object.defineProperty(home, 'string', { set: value => updates.push(value) });
    model.bindLabel('gem', home);
    model.bindActive('gift', gift);
    trial.claim('gift');
    assert.equal(gift.active, false);
    model.bindLabel('gem', wish);
    assert.equal(wish.string, '3,740');
    trial.getWishState(tables).draw(1);
    assert.equal(wish.string, '3,580');
    model.sync();
    assert.deepEqual(updates, ['3,680', '3,740', '3,580']);
    assert.equal(Object.getOwnPropertyDescriptor(trial.inventory, 'gem').get, undefined);
    model.dispose();
    const platform = new PlayerViewModel(new TrialSession(false));
    const accountHome = label(), badge = new EventEmitter();
    platform.bindLabel('gem', accountHome);
    platform.bindLabel('gem', wish);
    platform.bindActive('hasPacks', badge);
    platform.replaceAccount({ gem: 1440, packs: 2 });
    assert.deepEqual([accountHome.string, wish.string, badge.active], ['1,440', '1,440', true]);
    platform.replaceAccount({});
    assert.deepEqual([accountHome.string, wish.string, badge.active], ['0', '0', false]);
    platform.dispose();
    assert.deepEqual(director.eventNames(), []);
});

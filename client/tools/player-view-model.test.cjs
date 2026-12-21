const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { existsSync, readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');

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

test('登录快照写入格式化余额，新快照整体替换，未发放的资源回到零', () => {
    const { PlayerViewModel, data } = setup();
    const account = Object.freeze({ energy: 80, coin: 10000, gem: 1600, packs: 3 });
    const model = new PlayerViewModel(account);
    const fields = [...data.values()][0];
    for (const [key, initial] of Object.entries({ energy: '80', coin: '10,000', gem: '1,600', packs: '3' })) {
        const target = label();
        model.bindLabel(key, target);
        assert.equal(target.string, initial);
    }
    assert.equal(fields.hasPacks, true);
    const next = Object.freeze({ gem: 1440, char001001: 1 });
    model.replaceAccount(next);
    assert.equal(model.account, next);
    assert.deepEqual({ ...fields }, { points: '积分 —', energy: '0', coin: '0', gem: '1,440', packs: '0', hasPacks: false });
    model.dispose();
    model.replaceAccount(account);
    assert.equal(model.account, next);
});

test('积分与物品分开显示，区分未同步和零，祈愿更新库存时保留完整积分', () => {
    const { PlayerViewModel } = setup();
    const model = new PlayerViewModel({ points: 99 });
    assert.equal(model.points, '积分 —');
    model.replaceAccount(undefined, 0xffffffff);
    const target = label();
    model.bindLabel('points', target);
    assert.equal(target.string, '积分 4,294,967,295');
    model.replaceAccount({ gem: 1440 });
    assert.equal(model.points, target.string);
    const latest = model.account;
    model.updateBalance(1234);
    assert.equal(model.points, '积分 1,234');
    assert.equal(model.pointBalance, 1234);
    assert.equal(model.account, latest);
    model.replaceAccount({}, 0);
    assert.equal(model.points, '积分 0');
    model.dispose();
});

test('区分尚未同步和空库存，绑定缺少库存的新会话时不沿用旧值', () => {
    const { PlayerViewModel, data } = setup();
    const model = new PlayerViewModel();
    const fields = [...data.values()][0];
    const labels = () => [fields.energy, fields.coin, fields.gem, fields.hasPacks];
    assert.deepEqual(labels(), ['—', '—', '—', false]);
    model.replaceAccount({});
    assert.deepEqual(labels(), ['0', '0', '0', false]);
    model.replaceAccount({ packs: 1 });
    assert.equal(fields.hasPacks, true);
    model.replaceAccount(undefined);
    assert.deepEqual(labels(), ['—', '—', '—', false]);
    model.dispose();
});

test('两个大厅路径隔离，手动解绑、节点销毁和退出登录均可安全清理', () => {
    const { PlayerViewModel, data, events } = setup();
    const first = new PlayerViewModel({ gem: 1600 });
    const second = new PlayerViewModel({ gem: 1600 });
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
    events.emit(a + '.gem', '1,440');
    assert.deepEqual([temporary.string, home.string, wish.string, other.string], ['1,600', '1,440', '1,600', '1,600']);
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
test('实际 Oops MVVM 从同一份库存同步大厅与祈愿，只通知变动字段，退出后移除订阅', {
    skip: files.every(path => existsSync(path)) ? false : '未安装本地 Oops 插件',
}, () => {
    const director = new EventEmitter();
    const mvvm = vm.runInNewContext(files.map(script).join('\n') + '\nVM', { director, console });
    const PlayerViewModel = load(mvvm);
    const initial = Object.freeze({ gem: 1600, packs: 3 });
    const model = new PlayerViewModel(initial, 1234);
    const home = label(), wish = label(), points = label(), badge = new EventEmitter();
    const updates = [];
    Object.defineProperty(home, 'string', { set: value => updates.push(value) });
    model.bindLabel('gem', home);
    model.bindLabel('gem', wish);
    model.bindLabel('points', points);
    model.bindActive('hasPacks', badge);
    model.replaceAccount({ gem: 1440, packs: 2 });
    assert.deepEqual([wish.string, badge.active], ['1,440', true]);
    assert.equal(points.string, '积分 1,234');
    model.updateBalance(81);
    assert.equal(points.string, '积分 81');
    model.replaceAccount({ gem: 1440, coin: 90 }, 0);
    assert.equal(points.string, '积分 0');
    assert.deepEqual([wish.string, badge.active], ['1,440', false]);
    model.replaceAccount({});
    assert.equal(wish.string, '0');
    assert.deepEqual(updates, ['1,600', '1,440', '0']);
    assert.equal(Object.getOwnPropertyDescriptor(initial, 'gem').get, undefined);
    model.dispose();
    assert.deepEqual(director.eventNames(), []);
});

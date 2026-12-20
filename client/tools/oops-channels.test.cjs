const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const vm = require('node:vm');

// 直接运行本地 Oops 的连接、消息分发和清理逻辑，只替换宿主套接字与时钟。
const lib = join(__dirname, '../extensions/oops-plugin-framework/assets/libs/network');
const sources = ['NetManager.ts', 'NetNode.ts'].map(name => join(lib, name));
const local = { skip: !sources.every(file => existsSync(file)) && '未安装 Oops 插件' };
function setup() {
    const timers = new Set();
    const source = [...sources, join(__dirname, '../assets/script/network/OopsChannels.ts')]
        .map(file => readFileSync(file, 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '')).join('\n');
    const { NetNode, NetManager, OopsChannels } = vm.runInNewContext(
        stripTypeScriptTypes(source, { mode: 'transform' }) + '\n({ NetNode, NetManager, OopsChannels })', {
            Logger: { instance: { logNet() {} } }, console: { warn() {} },
            setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
        });
    const make = () => {
        const node = new NetNode();
        const socket = {
            closes: 0,
            connect(options) { this.options = options; return true; },
            push(data) { this.onMessage(JSON.stringify({ cmd: 'notice', data })); },
            close() { this.closes++; this.onClosed(); },
        };
        node.init(socket, {
            checkResponsePackage: () => true, handlerResponsePackage: () => true, getPackageId: msg => msg.cmd,
        });
        return { node, socket };
    };
    return { make, timers, channels: new OopsChannels(), shared: NetManager.getInstance() };
}

test('显式连接和订阅，多通道、重复订阅与全局 Oops 管理器相互隔离', local, () => {
    const { channels, make, timers, shared } = setup();
    const a = make(), b = make();
    assert.throws(() => channels.on(1, 'notice', () => {}), /未注册/);
    assert.equal(channels.connect(1, a.node, { url: 'wss://example.invalid' }), true);
    assert.equal(a.socket.options.autoReconnect, 0);
    assert.equal(channels.connect(1, b.node, {}), false);
    assert.equal(channels.connect(2, a.node, {}), false);
    assert.equal(b.socket.options, undefined);
    assert.equal(channels.connect(2, b.node, { autoReconnect: 2 }), true);
    assert.equal(shared.connect({}, 1), false);
    a.socket.onConnected();
    b.socket.onConnected();
    const events = [], listener = v => events.push(v);
    const off = channels.on(1, 'notice', listener);
    channels.on(1, 'notice', listener);
    channels.on(2, 'notice', listener);
    a.socket.push('a');
    off();
    off();
    a.socket.push('once');
    channels.close(1);
    assert.equal(timers.size, 0);
    b.socket.push('b');
    assert.deepEqual(events, ['a', 'a', 'once', 'b']);
    assert.equal(timers.size, 2);
    channels.closeAll();
    channels.closeAll();
    assert.equal(timers.size, 0);
    assert.equal(b.node.isAutoReconnect(), false);
    assert.deepEqual([a.socket.closes, b.socket.closes], [1, 1]);
});

test('连接返回失败或抛错时释放通道，退出时清空队列，单个连接关闭异常不影响其他通道', local, () => {
    const { channels, make, timers } = setup();
    const failed = make(), thrown = make(), a = make(), b = make();
    failed.socket.connect = () => false;
    assert.equal(channels.connect(0, failed.node, {}), false);
    thrown.socket.connect = () => { throw Error('connect'); };
    assert.throws(() => channels.connect(0, thrown.node, {}), /connect/);
    assert.deepEqual([failed.socket.closes, thrown.socket.closes], [1, 1]);
    assert.equal(channels.connect(0, a.node, {}), true);
    assert.equal(channels.connect(1, b.node, { autoReconnect: 1 }), true);
    a.node.send('queued');
    assert.equal(a.node._requests.length, 1);
    a.socket.close = () => { throw Error('close'); };
    channels.on(1, 'notice', () => assert.fail('不应保留旧监听'));
    b.socket.onClosed();
    assert.equal(timers.size, 1);
    channels.closeAll();
    assert.equal(timers.size, 0);
    assert.equal(a.node._requests.length, 0);
    assert.equal(b.socket.closes, 1);
    assert.equal(b.node._listener.notice, undefined);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');

const source = ['GameButton', 'CommonDialog']
    .map(name => readFileSync(join(__dirname, '../assets/script/game/ui', name + '.ts'), 'utf8')).join('\n')
    .replace(/\r\n/g, '\n')
    .replace(/^import .*;\n/gm, '').replace(/^const \{ ccclass \}.*\n/gm, '')
    .replace(/^@(?:_decorator\.)?ccclass\(.*\)\n/gm, '').replace(/^export /gm, '');
const code = stripTypeScriptTypes(source, { mode: 'transform' });
const flush = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function setup({ loading, afterAdded, size = { width: 750, height: 1600 }, safe } = {}) {
    class Component { isValid = true; }
    class Label { string = ''; }
    class UITransform { setContentSize(width, height) { this.width = width; this.height = height; } }
    class Button { static Transition = { SCALE: 1 }; static EventType = { CLICK: 'click' }; interactable = true; }
    class BlockInputEvents {}
    class Node {
        constructor(name) { this.name = name; this.children = []; this.components = []; this.active = true; this.isValid = true; this.events = []; }
        getChildByPath(path) { return path.split('/').reduce((node, name) => node?.children.find(child => child.name === name), this); }
        getComponent(Type) { return this.components.find(component => component instanceof Type); }
        addComponent(Type) { const component = new Type(); component.node = this; this.components.push(component); return component; }
        setParent(parent) {
            if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
            this.parent = parent;
            if (parent) parent.children.push(this);
        }
        on(...args) { this.events.push(args); }
        setPosition(x, y) { this.position = { x, y }; }
        setScale(x, y) { this.scale = { x, y }; }
        setSiblingIndex() {}
    }
    const layer = new Node('PopUp');
    const calls = [];
    const opened = [];
    const warnings = [];
    let current;
    let CommonDialog;
    const makeNode = (name, parent, Type) => { const node = new Node(name); node.setParent(parent); if (Type) node.addComponent(Type); return node; };
    const makeDialog = () => {
        const node = makeNode('CommonDialog', layer);
        makeNode('shade', node, UITransform);
        for (const name of ['title', 'body']) makeNode(name, node, Label);
        for (const name of ['content', 'close']) makeNode(name, node);
        for (const name of ['primary', 'secondary']) makeNode('caption', makeNode(name, node), Label);
        const dialog = node.addComponent(CommonDialog);
        dialog.onEnable(); // 动态 addComponent 时先激活，随后才绑定设计节点。
        return dialog;
    };
    const context = vm.createContext({
        Component, Label, UITransform, Button, UIButton: Button, BlockInputEvents, Node,
        isValid: node => !!node?.isValid,
        UIID: { CommonDialog: 4 },
        console: { warn: (...args) => warnings.push(args) },
        sys: { getSafeAreaRect: () => safe ?? { width: 0, height: 0 } },
        view: { getVisibleSize: () => size, on() {}, off() {} },
        Pages: {
            async open(id, params) {
                calls.push(['open', id]);
                if (loading) await loading.promise;
                current = makeDialog();
                opened.push(current);
                try { current.onAdded(params); }
                catch (error) { this.close(id); throw error; }
                if (afterAdded) await afterAdded.promise;
                return current ?? opened.at(-1);
            },
            close(id) {
                calls.push(['close', id]);
                if (!current) return;
                current.onBeforeRemove();
                // 真实 Oops 先 onBeforeRemove 再销毁，内容应已回到原页。
                current.node.isValid = current.isValid = false;
                current.node.setParent(null);
                current = undefined;
            },
        },
    });
    vm.runInContext(code + '\nglobalThis.CommonDialog = CommonDialog;', context);
    CommonDialog = context.CommonDialog;
    return { CommonDialog, calls, opened, warnings, Node, get current() { return current; } };
}

test('加载中的连续提示只打开一次，采用最后内容；取消加载不借走页面节点', async () => {
    const loading = deferred();
    const state = setup({ loading });
    const parent = new state.Node('Home');
    const content = new state.Node('MoreMenu');
    content.setParent(parent);
    state.CommonDialog.show('旧提示', '旧内容');
    state.CommonDialog.showContent('菜单', content);
    assert.equal(state.calls.length, 1);
    state.CommonDialog.close();
    loading.resolve();
    await flush();
    assert.equal(content.parent, parent);
    assert.equal(state.current, undefined);
    assert.equal(state.opened[0].node.active, false);
});

test('加载期间关闭后再次显示，保留最新提示且不重复打开', async () => {
    const loading = deferred();
    const state = setup({ loading });
    state.CommonDialog.show('旧提示', '旧内容');
    state.CommonDialog.close();
    state.CommonDialog.show('新提示', '新内容');
    loading.resolve();
    await flush();
    assert.equal(state.current.title.string, '新提示');
    assert.equal(state.current.body.string, '新内容');
    assert.equal(state.calls.filter(call => call[0] === 'open').length, 1);
});

test('祈愿页退出后，延迟加载完成的概率弹窗不再显示', async () => {
    const loading = deferred();
    const state = setup({ loading });
    const wish = state.CommonDialog.scope();
    wish.show('皮肤概率', '汐月');
    wish.close();
    loading.resolve();
    await flush();
    assert.equal(state.current, undefined);
    assert.equal(state.opened[0].node.active, false);
});

test('旧页面离开不会关闭新页面的请求和内容', async () => {
    const loading = deferred();
    const state = setup({ loading });
    const wish = state.CommonDialog.scope();
    const home = state.CommonDialog.scope();
    wish.show('皮肤概率', '汐月');
    home.show('当前账号', '游客');
    wish.close();
    loading.resolve();
    await flush();
    assert.equal(state.current.title.string, '当前账号');
    const menu = new state.Node('MoreMenu');
    home.showContent('菜单', menu);
    wish.close();
    assert.equal(menu.parent, state.current.slot);
    home.close();
    assert.equal(state.current, undefined);
    assert.equal(menu.parent, null);
});

test('显示期间替换内容，关闭前归还页面节点，重复绑定不重复注册点击', async () => {
    const state = setup();
    const parent = new state.Node('Home');
    const content = new state.Node('MoreMenu');
    content.setParent(parent);
    state.CommonDialog.showContent('菜单', content);
    await flush();
    const dialog = state.current;
    assert.equal(content.parent, dialog.slot);
    dialog.onAdded({ title: '再次绑定', content, actions: [] });
    assert.equal(dialog.closeButton.node.events.length, 1);
    state.CommonDialog.show('提示', '内容');
    assert.equal(content.parent, parent);
    assert.equal(content.active, false);
    state.CommonDialog.showContent('菜单', content);
    state.CommonDialog.close();
    assert.equal(content.parent, parent);
    assert.equal(state.current, undefined);
});

test('动作回调打开下一个提示时不自动关闭；失败时恢复交互', async () => {
    const state = setup();
    state.CommonDialog.show('领取', '礼物', [['领取', () => state.CommonDialog.show('已领取', '完成')]]);
    await flush();
    const dialog = state.current;
    await dialog.choose(0);
    assert.equal(state.current, dialog);
    assert.equal(dialog.title.string, '已领取');
    state.CommonDialog.show('重试', '失败', [['重试', async () => { throw new Error('网络失败'); }]]);
    await dialog.choose(0);
    assert.equal(state.current, dialog);
    assert.equal(dialog.closeButton.interactable, true);
    assert.equal(state.warnings.length, 1);
    state.CommonDialog.show('确定', '完成');
    await dialog.choose(0);
    assert.equal(state.current, undefined);
});

test('绑定完成但打开尚未返回时，关闭后重新显示不会丢失请求', async () => {
    const afterAdded = deferred();
    const state = setup({ afterAdded });
    state.CommonDialog.show('旧提示', '旧内容');
    state.CommonDialog.close();
    state.CommonDialog.show('新提示', '新内容');
    afterAdded.resolve();
    await flush();
    assert.equal(state.current.title.string, '新提示');
    assert.equal(state.calls.filter(call => call[0] === 'open').length, 2);
    assert.equal(state.warnings.length, 0);
    state.opened[0].onDestroy();
    state.CommonDialog.show('继续', '旧节点销毁不影响新弹窗');
    assert.equal(state.current.title.string, '继续');
    assert.equal(state.calls.filter(call => call[0] === 'open').length, 2);
});

test('独立弹窗按安全区居中缩放，遮罩完整覆盖横竖屏', async () => {
    for (const { size, safe } of [
        { size: { width: 750, height: 1600 }, safe: { width: 750, height: 1500, xMax: 750, yMax: 1540, center: { x: 375, y: 790 } } },
        { size: { width: 2400, height: 1080 }, safe: { width: 2300, height: 1080, xMax: 2360, yMax: 1080, center: { x: 1210, y: 540 } } },
    ]) {
        const state = setup({ size, safe });
        state.CommonDialog.show('提示', '内容');
        await flush();
        const { node, shade } = state.current;
        assert.equal(node.position.x, safe.center.x - size.width / 2);
        assert.equal(node.position.y, safe.center.y - size.height / 2);
        assert.equal(shade.width * node.scale.x, size.width);
        assert.equal(shade.height * node.scale.y, size.height);
        assert.equal(shade.node.position.x * node.scale.x + node.position.x, 0);
        assert.equal(shade.node.position.y * node.scale.y + node.position.y, 0);
    }
});

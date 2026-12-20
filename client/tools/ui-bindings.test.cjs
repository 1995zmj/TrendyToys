'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { node, label, buildPrefab } = require('./prefab-builder');
const { fileId, meta } = require('./ui-meta');
const { bindPrefab, bindingSource, syncBindings } = require('./ui-bindings.cjs');

const page = 'sample';
const fields = { title: 'Label:HUD/title', icons: ['HUD/a', 'HUD/b'] };
const script = { className: 'SampleBinding', fields, uuid: meta('sample.ts', 'typescript').uuid };
const bind = data => bindPrefab(data, page, [script]);

function fixture() {
    const title = node('title', { components: [label('原文', 22, '#ffffff')] });
    const hud = node('HUD', { children: [title, node('a'), node('b')] });
    const root = node(page, { children: [hud] });
    const data = buildPrefab(page, root, (desc, type) => fileId(page,
        ['moontide', '/sample/' + (desc === hud ? '' : 'HUD/') + desc.name], type));
    return { data, child: name => data.find(item => item._name === name) };
}

test('首次挂载的绑定可重复生成，原有组件和编辑器属性保持不变', () => {
    const { data, child } = fixture();
    const count = data.length;
    bind(data);
    const binding = data[count];
    assert.equal(data[binding.title.__id__].__type__, 'cc.Label');
    assert.deepEqual(binding.icons.map(ref => data[ref.__id__]._name), ['a', 'b']);
    child('HUD')._lpos.x = -200;
    binding.__editorExtras__.custom = 42;
    const before = structuredClone(data);
    bind(data);
    assert.deepEqual(data, before);
    bindPrefab(data, page, [{ ...script, fields: { heading: fields.title } }]);
    assert.equal(data[count].icons, undefined);
    assert.equal(data[count].title, undefined);
    assert.deepEqual(data[count].heading, binding.title);
    assert.deepEqual(data[count].__editorExtras__, { custom: 42 });
    assert.equal(data.length, count + 2);
    assert.equal(child('HUD')._lpos.x, -200);
});

test('移动改名及删除旧父节点后，通过原 fileId 恢复断开的引用', () => {
    const { data, child } = fixture();
    const hud = child('HUD');
    bind(data);
    const expected = structuredClone(data.at(-2));
    data.at(-2).title = null;
    data.at(-2).icons.reverse();
    child('title')._name = '美术新标题';
    data[1]._children = hud._children;
    for (const ref of hud._children) data[ref.__id__]._parent = { __id__: 1 };
    hud._children = [];
    bind(data);
    assert.deepEqual(data.at(-2), expected);
});

test('删除并同名新建的控件按路径恢复，缺少组件、重名或同一组件重复挂载时报错', () => {
    const { data, child } = fixture();
    const title = child('title');
    data[title._prefab.__id__].fileId = 'creator-new-title';
    bind(data);
    assert.equal(data.at(-2).title.__id__, title._components[0].__id__);
    const other = child('a');
    other._name = 'title';
    assert.throws(() => bind(data), /SampleBinding\.title.*多个匹配/);
    other._name = 'a';
    title._components = [];
    assert.throws(() => bind(data), /SampleBinding\.title.*组件 Label 缺失/);
    const duplicate = fixture().data;
    bind(duplicate);
    duplicate[1]._components.push(duplicate[1]._components[0]);
    assert.throws(() => bind(duplicate), /根组件 SampleBinding.*多个匹配/);
});

test('清单拒绝无效字段、空数组、混用组件类型及非法路径', () => {
    for (const bad of [{ node: 'HUD' }, { a: [] }, { a: ['HUD', 'Label:HUD/title'] },
        { a: 'HUD//title' }, { a: 'BadType:HUD' }, { 'bad-key': 'HUD' },
        { a: { keys: 'b', paths: ['HUD'] }, b: 'HUD' }, { a: { keys: 'node', paths: ['HUD'] } }]) {
        assert.throws(() => bindingSource('BadBinding', bad), /绑定|数组/);
    }
});

function workspace(t) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'trendy-bindings-'));
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    function copy(relative) {
        const file = path.join(base, relative);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.copyFileSync(path.join(__dirname, '../assets', relative), file);
        return file;
    }
    return {
        base,
        login: copy('bundle/game/ui/login/login.prefab'),
        home: copy('bundle/game/ui/home/home.prefab'),
        hotupdate: copy('resources/ui/hotupdate/hotupdate.prefab'),
        script: path.join(base, 'script/game/bindings/LoginBinding.ts'),
    };
}

test('首包单独同步可恢复进度控件和横屏背景引用，不向 game 分包写入热更新页面', t => {
    const { base, hotupdate, script } = workspace(t);
    const options = { base, pages: ['hotupdate'] };
    const expected = JSON.parse(fs.readFileSync(hotupdate));
    const edited = structuredClone(expected);
    const layout = edited.find(c => c.changesJson);
    const slot = JSON.parse(layout.changesJson).findIndex(change => change.path === 'Background');
    assert.ok(slot >= 0);
    layout.targets[slot] = null;
    edited.find(c => c.retryBtn).fill = null;
    fs.writeFileSync(hotupdate, JSON.stringify(edited));
    assert.throws(() => syncBindings({ ...options, check: true }), /hotupdate\.prefab/);
    syncBindings(options);
    assert.deepEqual(JSON.parse(fs.readFileSync(hotupdate)), expected);
    assert.equal(fs.existsSync(path.join(base, 'bundle/game/ui/hotupdate')), false);
    assert.equal(fs.existsSync(script), false);
    assert.equal(syncBindings({ ...options, check: true }), 0);
});

test('只读检查不会生成文件，单页同步仅修复绑定，手动排版、其他页面和格式保持不变', t => {
    const { base, login, home, script } = workspace(t);
    const options = { base, pages: ['login'] };
    const read = () => fs.readFileSync(login, 'utf8');
    const manual = JSON.parse(read());
    manual[1]._lpos.x = 123;
    const layout = manual.find(c => c.changesJson);
    const slot = JSON.parse(layout.changesJson).findIndex(change => change.path === 'HUD/guest');
    const guestId = layout.targets[slot].__id__;
    manual[manual[guestId]._prefab.__id__].fileId = 'replacement-guest';
    layout.targets[slot] = null;
    manual.find(c => c.guestButton).guestButton = null;
    const old = JSON.stringify(manual);
    fs.writeFileSync(login, old);
    const other = fs.readFileSync(home, 'utf8');
    assert.throws(() => syncBindings({ ...options, check: true }), /需要运行 npm run ui:bindings/);
    assert.equal(fs.existsSync(script), false);
    assert.equal(read(), old);
    assert.equal(syncBindings(options), 4);
    const fixed = JSON.parse(read());
    assert.equal(fixed[1]._lpos.x, 123);
    assert.equal(fixed.find(c => c.guestButton).guestButton.__id__, guestId);
    const updated = fixed.find(c => c.changesJson);
    assert.equal(updated.targets[slot].__id__, guestId);
    assert.equal(updated.changesJson, layout.changesJson);
    assert.equal(fs.readFileSync(home, 'utf8'), other);
    const compact = JSON.stringify(fixed);
    fs.writeFileSync(login, compact);
    assert.equal(syncBindings(options), 0);
    assert.equal(syncBindings({ ...options, check: true }), 0);
    assert.equal(read(), compact);
    fs.writeFileSync(script, '// 自定义脚本');
    assert.throws(() => syncBindings(options), /拒绝覆盖/);
    assert.equal(fs.readFileSync(script, 'utf8'), '// 自定义脚本');
});

test('多页校验全部通过后才写入，后续页面找不到节点时不会只更新前一页', t => {
    const { base, home, script } = workspace(t);
    const data = JSON.parse(fs.readFileSync(home));
    data[1]._children = [];
    fs.writeFileSync(home, JSON.stringify(data));
    assert.throws(() => syncBindings({ base, pages: ['login', 'home'] }), /HomeBinding.layout.*缺失/);
    assert.equal(fs.existsSync(script), false);
    assert.throws(() => syncBindings({ base, pages: ['unknown'] }), /未知页面/);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const buildPages = require('./prefabs');
const { readDesign } = require('../editor/design');
const { updateAssets } = require('./update-assets');
const { mergePrefab } = require('./merge-prefab');
const { compressUuid } = require('../../client/tools/prefab-builder');

const folders = { login:'login', home:'home', hotupdate:'hotupdate' };
const login = 'login/login.prefab';
const home = 'home/home.prefab';
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const ref = i => ({ __id__:i });
const script = compressUuid('01234567-89ab-4cde-89ab-0123456789ab');
const find = (objects, name) => objects.findIndex(o => o.__type__ === 'cc.Node' && o._name === name);

function attach(objects, owner, type, properties) {
    const index = objects.length;
    objects.push({ __type__:type, node:ref(owner), __prefab:ref(index+1), ...properties },
        { __type__:'cc.CompPrefabInfo', fileId:'manual-' + index });
    objects[owner]._components.push(ref(index));
    return index;
}

// 模拟在 Creator 里给按钮挂组件、创建回调、拖入节点和 Label，并添加一个业务节点。
function edit(objects) {
    const root = objects[0].data.__id__;
    const button = find(objects, 'wechat');
    const title = find(objects, 'title');
    const label = objects[title]._components.find(r => objects[r.__id__].__type__ === 'cc.Label');
    objects[label.__id__]._customMaterial = { __uuid__:'my-material' };
    const child = objects.length;
    objects.push({ __type__:'cc.Node', _name:'ManualTip', _parent:ref(button), _components:[], _children:[],
        _prefab:ref(child+1) }, { __type__:'cc.PrefabInfo', root:ref(root), asset:ref(0), fileId:'manual-tip' });
    objects[button]._children.push(ref(child));
    attach(objects, child, 'cc.Widget', { _target:ref(title) });
    const handler = objects.length;
    objects.push({ __type__:'cc.ClickEvent', target:ref(root), _componentId:script, handler:'onLogin' });
    const click = attach(objects, button, 'cc.Button', { clickEvents:[ref(handler)], _target:ref(child) });
    attach(objects, root, script, { button:ref(click), fields:[{ label, title:ref(title) }], tip:ref(child),
        settings:{ text:'保留', number:42 } });
    return objects;
}

function temp(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cocos-merge-'));
    t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
    return { dir, backupRoot:path.join(dir, 'backups'), folders };
}

test('增删和移动设计节点后保留手工子树、脚本、组件、数组和按钮事件，重复合并不变', async t => {
    const target = temp(t);
    const design = readDesign();
    const files = await buildPages(design);
    const old = edit(JSON.parse(files[login]));
    const before = json(old);
    updateAssets(target, { ...files, [login]:before });
    const layout = design.layout.login;
    layout.splice(layout.findIndex(d => d.id === 'guest'), 1);
    layout.unshift({ id:'newLayer', x:0, y:0, w:10, h:10 });
    layout.find(d => d.id === 'wechat').x += 20;
    layout.find(d => d.id === 'brand').children.find(d => d.id === 'title').text = '新标题';
    const next = await buildPages(design);
    assert.deepEqual(updateAssets(target, next), [login]);
    const result = JSON.parse(fs.readFileSync(path.join(target.dir, login)));
    const get = r => result[r.__id__];
    assert.equal(find(result, 'guest'), -1);
    assert.ok(find(result, 'newLayer') > 0);
    assert.notEqual(find(old, 'wechat'), find(result, 'wechat'));
    assert.equal(result[find(result, 'wechat')]._lpos.x, old[find(old, 'wechat')]._lpos.x + 20);
    const view = result.find(o => o.__type__ === script);
    assert.deepEqual(view.settings, { text:'保留', number:42 });
    assert.equal(get(view.node), get(result[0].data));
    assert.equal(get(view.fields[0].label)._string, '新标题');
    assert.equal(get(view.fields[0].label)._customMaterial.__uuid__, 'my-material');
    assert.equal(get(view.fields[0].title)._name, 'title');
    const button = get(view.button);
    assert.equal(get(button.node)._name, 'wechat');
    assert.equal(get(button.clickEvents[0]).handler, 'onLogin');
    assert.equal(get(get(button.clickEvents[0]).target), get(view.node));
    assert.equal(get(view.tip)._name, 'ManualTip');
    assert.equal(get(get(view.tip)._parent), get(button.node));
    assert.equal(get(get(get(view.tip)._components[0])._target), get(view.fields[0].title));
    const [backup] = fs.readdirSync(target.backupRoot);
    assert.ok(fs.readFileSync(path.join(target.backupRoot, backup, login)).equals(before));
    assert.deepEqual(updateAssets(target, next), []);
    assert.equal(fs.readdirSync(target.backupRoot).length, 1);
});

test('删除有绑定的图层会阻止整批写入，明确 REBUILD 才重建', async t => {
    const target = temp(t);
    const design = readDesign();
    const files = await buildPages(design);
    const before = json(edit(JSON.parse(files[login])));
    updateAssets(target, { [login]:before, [home]:files[home] });
    const titleGroup = design.layout.login.find(d => d.id === 'brand');
    titleGroup.children = titleGroup.children.filter(d => d.id !== 'title');
    design.layout.home[0].x += 10;
    const changed = await buildPages(design);
    const batch = { [home]:changed[home], [login]:changed[login] };
    assert.throws(() => updateAssets(target, batch), /仍引用待删除的 title/);
    assert.ok(fs.readFileSync(path.join(target.dir, home)).equals(files[home]));
    assert.ok(fs.readFileSync(path.join(target.dir, login)).equals(before));
    assert.ok(!fs.existsSync(target.backupRoot));
    design.layout.login = design.layout.login.filter(d => d.id !== 'wechat');
    const removed = await buildPages(design);
    assert.throws(() => updateAssets(target, removed), /wechat 仍挂有组件/);
    updateAssets({ ...target, mode:'REBUILD', autoBackup:false }, batch);
    assert.ok(fs.readFileSync(path.join(target.dir, login)).equals(changed[login]));
    assert.ok(!fs.existsSync(target.backupRoot));
});

test('不覆盖陌生 Prefab、失效引用或重复 fileId', async () => {
    const files = await buildPages(readDesign());
    const fresh = () => JSON.parse(files[login]);
    assert.throws(() => mergePrefab('login', JSON.parse(files[home]), fresh()), /根节点 fileId/);
    const broken = fresh();
    broken[1]._children.push(ref(broken.length));
    assert.throws(() => mergePrefab('login', broken, fresh()), /无效的 Prefab 引用/);
    const duplicate = fresh();
    const [a,b] = duplicate.filter(o => o.fileId);
    a.fileId = b.fileId;
    assert.throws(() => mergePrefab('login', duplicate, fresh()), /重复的 fileId/);
});

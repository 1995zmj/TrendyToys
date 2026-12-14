const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { exportPrefabs, exportPreview, syncClient, readTarget } = require('./export-to-cocos');
const { readDesign } = require('../editor/design');
const { reuseImages } = require('./reuse-images');

function temporaryAssets(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trendytoys-ui-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

test('读取 BAT 设置，支持中文和空格，拒绝目录冲突和无效名称', async t => {
    const base = temporaryAssets(t);
    const config = path.join(base, '导出到Cocos.bat');
    const folders = { login:'登录 界面', home:'Lobby' };
    const save = () => fs.writeFileSync(config, [
        '@echo off', 'goto :run', 'OUTPUT_DIR=项目 & 设计/assets/UI',
        'LOGIN_FOLDER=' + folders.login, 'HOME_FOLDER=' + folders.home, 'HOTUPDATE_FOLDER=start', ':run',
    ].join('\r\n'));
    save();
    const target = readTarget(config);
    assert.equal(target.dir, path.join(base, '项目 & 设计/assets/UI'));
    assert.equal(target.mode, 'MERGE');
    assert.equal(target.autoBackup, true);
    fs.appendFileSync(config, '\r\nEXPORT_MODE=REBUILD\r\nAUTO_BACKUP=false');
    assert.equal(readTarget(config).mode, 'REBUILD');
    assert.equal(readTarget(config).autoBackup, false);
    save();
    fs.appendFileSync(config, '\r\nEXPORT_MODE=replace');
    assert.throws(() => readTarget(config), /EXPORT_MODE/);
    await exportPrefabs(target);
    for (const [page, folder] of Object.entries(folders)) {
        const root = path.join(target.dir, folder);
        assert.ok(fs.existsSync(root + '.meta'));
        assert.ok(fs.existsSync(path.join(root, page + '.prefab')));
        assert.ok(fs.existsSync(path.join(root, 'images/background.png')));
    }
    for (const name of ['lobby', 'lobby/sub', '../other', '..', '', 'NUL', 'a\\NUL', 'a/../Lobby']) {
        folders.login = name;
        save();
        assert.throws(() => readTarget(config));
    }
    fs.appendFileSync(config, '\r\nLOGIN_FOLDER=login');
    assert.throws(() => readTarget(config), /LOGIN_FOLDER/);
    fs.writeFileSync(config, 'OUTPUT_DIR=');
    assert.throws(() => readTarget(config), /OUTPUT_DIR/);
});

test('两个页面可使用不同父目录，支持同名末级目录、独立备份和整批冲突保护', async t => {
    const base = temporaryAssets(t);
    const config = path.join(base, '导出到Cocos.bat');
    const login = path.join(base, '项目/assets/account/界面');
    const home = path.join(base, '另一个目录/lobby/界面');
    fs.writeFileSync(config, [
        'OUTPUT_DIR=项目/assets', 'LOGIN_FOLDER=account\\界面', 'HOME_FOLDER=' + home, 'HOTUPDATE_FOLDER=resources/ui/hotupdate',
    ].join('\n'));
    const target = { ...readTarget(config), backupRoot:path.join(base, 'backup') };
    assert.deepEqual(target.folders, { login, home, hotupdate:path.join(base,'项目/assets/resources/ui/hotupdate') });
    await exportPrefabs(target);
    for (const [page, folder] of Object.entries(target.folders)) {
        assert.ok(fs.existsSync(path.join(folder, page + '.prefab')));
        assert.ok(fs.existsSync(folder + '.meta'));
        assert.ok(fs.existsSync(path.join(folder, 'images.meta')));
        fs.writeFileSync(path.join(folder, page === 'hotupdate' ? 'images/background.jpg' : 'images/background.png'), page);
    }
    const prefab = path.join(home, 'home.prefab');
    const saved = fs.readFileSync(prefab);
    fs.writeFileSync(prefab, '[]');
    await assert.rejects(exportPrefabs(target), /合并冲突/);
    assert.equal(fs.readFileSync(path.join(login, 'images/background.png'), 'utf8'), 'login');
    fs.writeFileSync(prefab, saved);
    await exportPrefabs(target);
    const backup = path.join(target.backupRoot, fs.readdirSync(target.backupRoot)[0]);
    const destinations = JSON.parse(fs.readFileSync(path.join(backup, 'destinations.json')));
    for (const [page, folder] of Object.entries(target.folders)) {
        const image = page === 'hotupdate' ? 'images/background.jpg' : 'images/background.png';
        const key = page + '/' + image;
        assert.equal(destinations[key], path.join(folder, image));
        assert.equal(fs.readFileSync(path.join(backup, key), 'utf8'), page);
    }
    assert.deepEqual(await exportPrefabs(target), []);
});

test('每页只有一个 Prefab，所有 Sprite 均能在同页 images 内找到，重复导出稳定', async t => {
    const dir = temporaryAssets(t);
    const { layout } = readDesign();
    const target = { dir, folders:{ login:'login', home:'home', hotupdate:'hotupdate' } };
    await exportPrefabs(target);
    const ids = new Set();
    for (const page of ['login', 'home', 'hotupdate']) {
        const root = path.join(dir, page);
        const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
        assert.deepEqual(fs.readdirSync(root).filter(name => !name.endsWith('.meta')).sort(),
            ['images', page + '.prefab'].sort());
        const objects = read(page + '.prefab');
        assert.equal(objects[0].__type__, 'cc.Prefab');
        const frames = new Set();
        for (const name of fs.readdirSync(path.join(root, 'images')).filter(name => /\.(png|jpg)$/.test(name))) {
            const meta = read('images/' + name + '.meta');
            const frame = meta.subMetas.f9941;
            assert.equal(frame.userData.imageUuidOrDatabaseUri, meta.subMetas['6c48a'].uuid);
            assert.ok(!ids.has(meta.uuid), name);
            ids.add(meta.uuid);
            frames.add(frame.uuid);
        }
        const refs = objects.filter(item => item.__type__ === 'cc.Sprite').map(item => item._spriteFrame.__uuid__);
        assert.deepEqual(new Set(refs), frames);
        const fileIds = objects.filter(o => o.fileId).map(o => o.fileId);
        assert.equal(new Set(fileIds).size, fileIds.length);
        const get = ref => objects[ref.__id__];
        const canvas = get(objects[0].data);
        assert.equal(canvas._name, page);
        assert.equal(get(canvas._children[0])._name, 'Background');
        function check(d, parent, w, h) {
            const node = parent._children.map(get).find(n => n._name === d.id);
            assert.ok(node, d.id);
            assert.equal(get(node._parent), parent);
            assert.equal(node._active, !d.hidden && !(page === 'hotupdate' && ['confirmCard','retryCard'].includes(d.id)));
            assert.equal(node._lpos.x, d.x + (d.w-w)/2);
            assert.equal(node._lpos.y, (h-d.h)/2 - d.y);
            const components = node._components.map(get);
            const size = components.find(c => c.__type__ === 'cc.UITransform')._contentSize;
            assert.deepEqual([size.width, size.height], [d.w, d.h]);
            if ('text' in d) {
                const text = node._children.map(get).find(n => n._name === 'Text') || node;
                assert.equal(text._components.map(get).find(c => c.__type__ === 'cc.Label')._string, d.text);
            }
            for (const child of d.children || []) check(child, node, d.w, d.h);
        }
        layout[page].forEach(d => check(d, canvas, layout.width, layout.height));
    }
    assert.deepEqual(await exportPrefabs(target), []);
});

test('预览包带有完整场景和元数据，只依赖 cc，重复导出不改写文件', t => {
    const dir = temporaryAssets(t);
    const updated = exportPreview(dir);
    const read = name => fs.readFileSync(path.join(dir, name));
    const names = ['island-ui.meta', 'scenes/island-preview.scene', 'scenes/island-preview.scene.meta',
        'island-ui/IslandPreview.ts', 'island-ui/IslandPreview.ts.meta'];
    const { files } = readDesign();
    // 旧场景只绑定登录、大厅和公共图集，其他页面仍是设计稿。
    for (const name of ['layout.json','home.png','login.png','icons.png']) {
        names.push('island-ui/' + name, 'island-ui/' + name + '.meta');
        assert.ok(read('island-ui/' + name).equals(files[name]));
    }
    assert.deepEqual(updated.sort(), names.sort());
    const script = read('island-ui/IslandPreview.ts').toString();
    assert.deepEqual([...script.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]), ['cc']);
    const scene = JSON.parse(read('scenes/island-preview.scene'));
    const meta = JSON.parse(read('scenes/island-preview.scene.meta'));
    assert.equal(scene[scene[0].scene.__id__]._id, meta.uuid);
    assert.deepEqual(exportPreview(dir), []);
});

test('同级页面复用相同图片，兼容 Creator 重新分配的 UUID，支持恢复独立导出', async t => {
    const dir = temporaryAssets(t);
    const target = { dir, folders:{ login:'login', home:'home', hotupdate:'hotupdate' },
        reuseImages:true, backupRoot:path.join(dir, 'backup') };
    await exportPrefabs(target);
    const read = file => JSON.parse(fs.readFileSync(path.join(dir, file)));
    const frames = page => read(page + '/' + page + '.prefab').filter(o => o.__type__ === 'cc.Sprite')
        .map(o => o._spriteFrame.__uuid__);
    const coin = 'home/images/icon-coin.png.meta';
    const frame = file => read(file).subMetas.f9941.uuid;
    const panel = frame('home/images/panel-dailyText.png.meta');
    assert.equal(frames('home').filter(id => id === panel).length, 3);
    assert.ok(frames('login').includes(frame(coin)));
    assert.ok(!frames('hotupdate').includes(frame(coin)));
    assert.ok(!fs.existsSync(path.join(dir,'login/images/icon-coin.png')));
    assert.ok(!fs.existsSync(path.join(dir,'home/images/panel-packText.png.meta')));
    const original = read(coin);
    const replacement = '01234567-89ab-4cde-89ab-0123456789ab';
    fs.writeFileSync(path.join(dir,coin), JSON.stringify(original).replaceAll(original.uuid, replacement));
    await exportPrefabs(target);
    assert.ok(frames('login').includes(replacement + '@f9941'));
    assert.ok(frames('home').includes(replacement + '@f9941'));
    assert.deepEqual(await exportPrefabs(target), []);
    await exportPrefabs({ ...target, reuseImages:false });
    assert.ok(frames('login').includes(frame('login/images/icon-coin.png.meta')));
    assert.ok(!frames('login').includes(frame(coin)));
});

test('不同目录、不同包、导入设置不同的同图不会互相引用', async t => {
    const dir = temporaryAssets(t);
    const target = { dir, folders:{ login:'a/login', home:'b/home', hotupdate:'hotupdate' }, reuseImages:true };
    const build = require('./prefabs');
    const files = await build(readDesign());
    const sharedCoin = () => reuseImages(target, { ...files }).some(a => a.name.endsWith('icon-coin.png'));
    assert.equal(sharedCoin(), false);
    target.folders.login = 'b/login';
    assert.equal(sharedCoin(), true);
    fs.mkdirSync(path.join(dir,'b/home/images'), {recursive:true});
    const coin = 'home/images/icon-coin.png.meta';
    const meta = JSON.parse(files[coin]);
    meta.subMetas.f9941.userData.borderLeft = 4;
    fs.writeFileSync(path.join(dir,'b',coin), JSON.stringify(meta));
    assert.equal(sharedCoin(), false);
    fs.writeFileSync(path.join(dir,'b',coin), files[coin]);
    fs.writeFileSync(path.join(dir,'b/login.meta'), JSON.stringify({ userData:{ isBundle:true } }));
    assert.equal(sharedCoin(), false);
});

test('同步仅替换设计副本，保留脚本、场景、元数据和其他文件', t => {
    const dir = temporaryAssets(t);
    exportPreview(dir);
    const preview = path.join(dir, 'island-ui');
    const saved = ['IslandPreview.ts', 'login.png.meta', '../scenes/island-preview.scene', 'other.txt'];
    for (const name of saved) fs.writeFileSync(path.join(preview, name), 'keep');
    fs.writeFileSync(path.join(preview, 'layout.json'), '{}');
    assert.deepEqual(syncClient(dir), ['layout.json']);
    assert.deepEqual(syncClient(dir), []);
    for (const name of saved) assert.equal(fs.readFileSync(path.join(preview, name), 'utf8'), 'keep');
});

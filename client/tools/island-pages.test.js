const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync, statSync, existsSync } = require('node:fs');
const { resolve } = require('node:path');

const assets = resolve(__dirname, '../assets');
const read = path => JSON.parse(readFileSync(resolve(assets, path), 'utf8'));
const { loadPage } = require('../../ui-design/tools/theme.cjs');
const { manifest, sources: slices } = loadPage('moontide', 'home');
const moontide = 'bundle/game/ui/home/moontide';
const loginDir = 'bundle/game/ui/login/moontide';
const sharedDir = 'bundle/game/ui/shared';
const dialogPath = sharedDir + '/dialog/CommonDialog.prefab';
const wishPath = sharedDir + '/wish/WishStage.prefab';
const wishPages = ['gacha','book'].map(id => loadPage('moontide', id));
const loginDirections = ['portrait', 'landscape'];
const { manifest: loginManifest, sources: loginSlices } = loadPage('moontide', 'login');
const { manifest: startup, sources: startupSlices } = loadPage('moontide', 'hotupdate');
const bootDir = 'resources/ui/hotupdate';

// 这些路径由页面控制器在运行时绑定，需要在美术重新导出后保持可用。
const pages = {
    hotupdate: {
        base: 'resources/ui',
        nodes: Object.keys(startup.pages).flatMap(dir => ['downloadCard/barBg/barFill',
            'downloadCard/barBg/progressPin', 'confirmCard/updateBtn', 'retryCard/retryBtn'].map(p => dir + '/' + p)),
        labels: Object.keys(startup.pages).flatMap(dir => ['version','downloadCard/status', 'downloadCard/percent',
            'confirmCard/confirmDesc', 'retryCard/retryDesc'].map(p => dir + '/' + p)),
    },
    login: {
        base: 'bundle/game/ui',
        nodes: loginDirections.map(direction => direction + '/HUD/eye'),
        labels: loginDirections.flatMap(direction => ['version', 'note', 'guest/Text', 'wechat/Text']
            .map(path => direction + '/HUD/' + path)),
    },
    home: {
        base: 'bundle/game/ui',
        nodes: ['MoreMenu', ...['chat','heart','doll','trophy','event','book'].map(key => 'MoreMenu/' + key)],
        labels: [],
    },
};

const frames = new Map();
const homeFrames = new Map();
const loginFrames = new Map();
const sharedFrames = new Map();
const bootFrames = new Map();
const imageFolders = new Map([[moontide, homeFrames], [loginDir, loginFrames], [sharedDir, sharedFrames],
    [bootDir + '/moontide', bootFrames]]);
for (const [page, { base }] of Object.entries({ ...pages, shared: { base: pages.home.base } })) {
    const dir = base + '/' + page;
    for (const file of readdirSync(resolve(assets, dir), { recursive: true })) {
        if (!/\.(png|jpe?g|webp)\.meta$/i.test(file)) continue;
        const meta = read(dir + '/' + file);
        const path = (dir + '/' + file).replaceAll('\\', '/').slice(0, -'.meta'.length);
        assert.ok(statSync(resolve(assets, path)).size, '图片缺失或为空 ' + path);
        for (const sub of Object.values(meta.subMetas)) {
            if (sub.importer !== 'sprite-frame') continue;
            assert.ok(!frames.has(sub.uuid), '重复的 SpriteFrame UUID ' + sub.uuid);
            frames.set(sub.uuid, base);
            for (const [folder, entries] of imageFolders) {
                if (!path.startsWith(folder + '/')) continue;
                const png = path.slice(folder.length + 1);
                assert.ok(!entries.has(png), '重复的切图 ' + path);
                entries.set(png, sub);
            }
        }
    }
}

const bootFile = item => item.file.replace(/^art\/(portrait|landscape)\.png$/, 'art/$1.jpg');
test('热更首包独立包含全部贴图，保持入口 UUID 和九宫格边距', () => {
    assert.equal(read(bootDir + '/hotupdate.prefab.meta').uuid, '7095fc90-5c7d-8ea6-b6e3-e2d3b721b8ed');
    assert.deepEqual([...bootFrames.keys()].sort(), startup.images.map(bootFile).sort());
    const used = read(bootDir + '/hotupdate.prefab').filter(s => s.__type__ === 'cc.Sprite');
    assert.deepEqual(new Set(used.map(s => s._spriteFrame.__uuid__)), new Set([...bootFrames.values()].map(s => s.uuid)));
    assert.equal([...frames.values()].filter(base => base === 'resources/ui').length, startup.images.length);
    for (const item of startup.images) {
        const path = bootFile(item);
        const bytes = readFileSync(resolve(assets, bootDir, 'moontide', path));
        const sprite = bootFrames.get(path);
        const meta = sprite.userData;
        assert.deepEqual([meta.width, meta.height], [item.width, item.height]);
        if (path.endsWith('.jpg')) assert.equal(bytes.readUInt16BE(0), 0xffd8);
        else assert.ok(bytes.equals(readFileSync(startupSlices.get(item.file))), path);
        if (item.shared) assert.notEqual(sprite.uuid, sharedFrames.get(item.file).uuid);
        for (const side of ['Left','Right','Top','Bottom']) {
            assert.equal(meta['border' + side], item.nineSlice?.[side.toLowerCase()] || 0);
        }
    }
});

test('大厅、登录和公共目录中的每张图片都被正式预制体使用', () => {
    const used = new Set();
    for (const path of ['bundle/game/ui/home/home.prefab', 'bundle/game/ui/login/login.prefab', dialogPath, wishPath]) {
        const prefab = read(path);
        for (const sprite of prefab.filter(entry => entry.__type__ === 'cc.Sprite')) {
            used.add(sprite._spriteFrame?.__uuid__);
        }
    }
    for (const page of ['home', 'login', 'shared']) {
        const dir = `bundle/game/ui/${page}`;
        for (const file of readdirSync(resolve(assets, dir), { recursive: true })) {
            if (!/\.(png|jpe?g|webp)$/i.test(file)) continue;
            const meta = read(dir + '/' + file + '.meta');
            const referenced = Object.values(meta.subMetas).some(sub =>
                sub.importer === 'sprite-frame' && used.has(sub.uuid));
            assert.ok(referenced, '未使用的客户端图片 ' + dir + '/' + file);
        }
    }
});

test('公共目录与各页面的共享贴图并集一致，页面目录没有重复副本', () => {
    const shared = [...new Set([manifest, loginManifest, ...wishPages.map(p => p.manifest)]
        .flatMap(page => page.images.filter(item => item.shared).map(item => item.file)))].sort();
    const common = loginManifest.images.filter(item => item.shared).map(item => item.file);
    assert.equal(common.length, 5);
    assert.equal(shared.length, 16);
    assert.deepEqual([...sharedFrames.keys()].sort(), shared);
    const hash = path => createHash('sha256').update(readFileSync(resolve(assets, path))).digest('hex');
    const hashes = new Set();
    const folders = new Set([sharedDir]);
    for (const file of shared) {
        if (common.includes(file)) assert.equal(slices.get(file), loginSlices.get(file), file);
        hashes.add(hash(sharedDir + '/' + file));
        folders.add(sharedDir + '/' + file.split('/')[0]);
    }
    assert.equal(hashes.size, shared.length, '公共目录有重复图片');
    for (const folder of folders) assert.equal(read(folder + '.meta').importer, 'directory', folder);
    for (const [dir, entries] of [[moontide, homeFrames], [loginDir, loginFrames]]) {
        for (const file of entries.keys()) {
            assert.ok(!hashes.has(hash(dir + '/' + file)), '页面重复存放公共图片 ' + dir + '/' + file);
        }
    }
});

test('月潮星愿登录页的两张原画和标题与设计源图一致', () => {
    const expected = ['login-landscape.png', 'login-portrait.png', 'title.png'];
    const files = readdirSync(resolve(assets, loginDir)).filter(file => file.endsWith('.png'));
    assert.deepEqual(files.sort(), expected);
    assert.deepEqual([...loginFrames.keys()].sort(), expected);
    for (const file of expected) {
        const source = readFileSync(loginSlices.get(file));
        const imported = readFileSync(resolve(assets, loginDir, file));
        assert.ok(imported.equals(source), file + ' 与登录设计图不一致');
        const { width, height } = loginFrames.get(file).userData;
        assert.deepEqual([width, height], [source.readUInt32BE(16), source.readUInt32BE(20)], file);
    }
});

test('正式登录页只引用三张专属图片和五张公共切图', () => {
    const dir = 'bundle/game/ui/login';
    const prefab = read(dir + '/login.prefab');
    assert.equal(read(dir + '/login.prefab.meta').uuid, '28e07c33-9ac8-4b5b-8528-b7e43bcd01ab');
    assert.equal(loginManifest.images.length, 8);
    assert.equal(loginManifest.images.filter(item => item.shared).length, 5);
    const expected = new Set();
    for (const item of loginManifest.images) {
        const frame = (item.shared ? sharedFrames : loginFrames).get(item.file);
        assert.ok(frame && item.uses.length, item.file);
        assert.deepEqual([frame.userData.width, frame.userData.height], [item.width, item.height]);
        const bytes = readFileSync(loginSlices.get(item.file));
        assert.ok(bytes.equals(readFileSync(resolve(assets, item.shared ? sharedDir : loginDir, item.file))), item.file);
        expected.add(frame.uuid);
    }
    const sprites = prefab.filter(c => c.__type__ === 'cc.Sprite');
    assert.deepEqual(new Set(sprites.map(s => s._spriteFrame.__uuid__)), expected);
    for (const name of loginDirections) {
        const page = loginManifest.pages[name];
        assert.deepEqual(page.buttons.map(button => button.id), ['eye', 'wechat', 'guest']);
        assert.equal(page.layers.filter(layer => layer.text).length, 4);
    }
});

test('月潮星愿的 60 张切图和 8 张九宫格与设计清单一致', () => {
    assert.equal(manifest.images.length, 60);
    assert.deepEqual([...homeFrames.keys()].sort(), manifest.images.filter(i => !i.shared).map(i => i.file).sort());
    const grids = new Set();
    for (const { file, shared, width, height, nineSlice } of manifest.images) {
        const source = readFileSync(slices.get(file));
        const imported = readFileSync(resolve(assets, shared ? sharedDir : moontide, file));
        assert.ok(imported.equals(source), file + ' 与设计切图不一致');
        const { uuid, userData } = (shared ? sharedFrames : homeFrames).get(file);
        assert.deepEqual([userData.width, userData.height], [width, height], file);
        for (const side of ['Left', 'Right', 'Top', 'Bottom']) {
            assert.equal(userData['border' + side], nineSlice?.[side.toLowerCase()] ?? 0, file + ' ' + side);
        }
        if (nineSlice) grids.add(uuid);
    }
    assert.equal(grids.size, 8);
    const data = [...read('bundle/game/ui/home/home.prefab'), ...read(dialogPath)];
    const used = new Set();
    for (const sprite of data.filter(entry => entry.__type__ === 'cc.Sprite')) {
        const uuid = sprite._spriteFrame?.__uuid__;
        assert.equal(sprite._type === 1, grids.has(uuid), '九宫格模式不匹配 ' + uuid);
        used.add(uuid);
    }
    const expected = manifest.images.map(item => (item.shared ? sharedFrames : homeFrames).get(item.file).uuid);
    assert.deepEqual(used, new Set(expected), '预制体与切图清单不匹配');
});

test('祈愿与图鉴共用实时骨骼、主题贴图和两套方向布局', () => {
    const data = read(wishPath);
    const ref = id => data[id.__id__];
    const root = ref(data[0].data);
    const lookup = path => path.split('/').reduce((parent, name) => {
        const matches = parent._children.map(ref).filter(n => n._name === name);
        assert.equal(matches.length, 1, path);
        return matches[0];
    }, root);
    assert.equal(root._name, 'WishStage');
    const actors = data.filter(entry => entry.__type__ === 'sp.Skeleton');
    assert.equal(actors.length, 1);
    assert.equal(ref(actors[0].node), lookup('Actor'));
    const roster = require('../../config/wish-characters.json');
    const controller = data.find(entry => entry.rosterJson);
    assert.deepEqual(JSON.parse(controller.rosterJson), roster);
    assert.deepEqual(controller.avatars.map(ref => ref.__uuid__),
        roster.map(c => read('bundle/Char/' + c.avatar + '.meta').subMetas.f9941.uuid));
    const skins = roster.flatMap(c => c.skins);
    assert.deepEqual(controller.skinAvatars.map(ref => ref.__uuid__),
        skins.map(s => read('bundle/Char/' + s.avatar + '.meta').subMetas.f9941.uuid));
    assert.deepEqual(JSON.parse(controller.railsJson), require('../../ui-design/themes/moontide/shared/wish/layout').railSpec);
    assert.ok(!actors[0]._skeletonData, '启动时不预加载所有立绘');
    assert.equal(actors[0]._cacheMode, 0);
    for (const character of roster) for (const skin of character.skins) {
        const figure = read('bundle/game/portraits/' + character.id + skin.id + '.prefab');
        const actor = figure.find(entry => entry.__type__ === 'sp.Skeleton');
        assert.equal(actor._skeletonData.__uuid__, read('bundle/Char/' + skin.skeleton + '.meta').uuid);
        assert.equal(actor.defaultSkin, skin.skin);
        assert.equal(actor.defaultAnimation, skin.idle);
    }
    const used = new Set(data.filter(entry => entry.__type__ === 'cc.Sprite').map(s => s._spriteFrame.__uuid__));
    assert.ok(used.delete(controller.avatars[0].__uuid__));
    used.delete(controller.skinAvatars[0].__uuid__);
    assert.ok(lookup('Loading'));
    for (const { manifest, sources } of wishPages) {
        assert.equal(manifest.images.length, 6);
        assert.deepEqual(used, new Set(manifest.images.map(image => {
            assert(image.shared);
            assert(readFileSync(sources.get(image.file)).equals(readFileSync(resolve(assets, sharedDir, image.file))));
            return sharedFrames.get(image.file).uuid;
        })));
    }
    for (const dir of loginDirections) {
        for (const name of ['eye','gem/value','back','gacha/ten','gacha/single','gacha/rates','gacha/book',
            'gacha/featured/name','gacha/featured/title','gacha/featured/story','book/gacha','book/action',
            'gacha/outfit/portrait','gacha/outfit/badge','gacha/outfit/selected','gacha/prev','gacha/next',
            'book/outfit/portrait','book/outfit/badge','book/outfit/selected','book/avatar/portrait','book/avatar/code','book/outfit/code','gacha/outfit/code','book/profile/name','book/profile/count','book/profile/story','book/heading/progress',
            'book/skin/label','book/skin/index','book/prev','book/next','book/skin/prev','book/skin/next']) {
            lookup(dir + '/HUD/' + name);
        }
        assert.equal(lookup(dir + '/HUD/book/skin/next')._active, false);
        assert.equal(lookup(dir + '/HUD/book/skin/prev')._active, false);
        for (const key of ['shade','book','done','reward/name','reward/skin','reward/status','reward/count','reward/next','reward/prev']) {
            lookup(dir + '/Results/' + key);
        }
    }
    assert.equal(sharedFrames.get('icons/icon-gem.png').uuid, 'fe06aef0-3e8e-8f1a-a694-b3b51061d7c6@f9941');
    assert(!existsSync(resolve(assets, moontide, 'icons/icon-gem.png')));
});

test('CommonDialog 只引用自身六张共享切图，保留原有 UUID 和运行时绑定路径', () => {
    const { imageMeta } = require('./ui-meta');
    const data = read(dialogPath);
    const root = data[data[0].data.__id__];
    assert.equal(root._name, 'CommonDialog');
    assert.equal(read(dialogPath + '.meta').importer, 'prefab');
    const paths = new Map();
    function visit(node, path) {
        assert.ok(!paths.has(path), '重名节点 ' + path);
        paths.set(path, node._components.map(ref => data[ref.__id__]));
        for (const ref of node._children) {
            const child = data[ref.__id__];
            visit(child, path ? path + '/' + child._name : child._name);
        }
    }
    visit(root, '');
    const check = (path, type) => {
        const component = paths.get(path)?.find(c => c.__type__ === type);
        assert.ok(component, path + ' 缺少 ' + type);
        return component;
    };
    for (const path of ['primary', 'secondary', 'content']) check(path, 'cc.UITransform');
    for (const path of ['title', 'body', 'primary/caption', 'secondary/caption']) check(path, 'cc.Label');
    const expected = { shade:'scrim', panel:'panel', line:'title-line', close:'close',
        'primary/base':'primary', 'secondary/base':'secondary' };
    const images = manifest.images.filter(item => item.component === 'CommonDialog');
    assert.equal(images.length, 6);
    assert.equal(data.filter(c => c.__type__ === 'cc.Sprite').length, 6);
    for (const [path, id] of Object.entries(expected)) {
        const item = images.find(image => image.id === id);
        assert.ok(item?.shared && item.file.startsWith('dialog/'), id);
        const old = imageMeta('home/moontide/' + item.file, readFileSync(slices.get(item.file)));
        const uuid = sharedFrames.get(item.file).uuid;
        assert.equal(uuid, old.subMetas.f9941.uuid, item.file);
        assert.equal(check(path, 'cc.Sprite')._spriteFrame.__uuid__, uuid);
    }
    assert.ok(!existsSync(resolve(assets, moontide, 'dialog')));
    assert.ok(!existsSync(resolve(assets, moontide, 'dialog.meta')));
});

for (const [page, { base, nodes, labels }] of Object.entries(pages)) {
    test(page + ' 正式页面的节点和图片可在所属资源包内解析', () => {
        const data = read(base + '/' + page + '/' + page + '.prefab');
        const deref = ref => data[ref.__id__];
        function check(path, type) {
            let node = deref(data[0].data);
            for (const name of path.split('/')) {
                const matches = node._children.map(deref).filter(child => child._name === name);
                assert.equal(matches.length, 1, path + ' 路径缺失或重名 ' + name);
                node = matches[0];
            }
            const component = node._components.map(deref).find(c => c.__type__ === type);
            assert.ok(component, path + ' 缺少 ' + type);
            return { node, component };
        }
        if (page === 'home') {
            assert.equal(deref(data[0].data)._name, 'home');
            assert.ok(!data.some(entry => entry.__type__ === 'cc.Node' && ['Dialog','CommonDialog'].includes(entry._name)));
            assert.equal(check('MoreMenu', 'cc.UITransform').node._active, false);
            for (const direction of ['portrait', 'landscape']) {
                const background = check(direction + '/Background', 'cc.Sprite').component;
                assert.equal(background._spriteFrame.__uuid__, homeFrames.get(manifest.backgrounds[direction]).uuid);
                check(direction + '/Restore', 'cc.UITransform');
                const hud = direction + '/HUD';
                const buttons = manifest.pages[direction].buttons.map(button => button.id);
                const children = check(hud, 'cc.UITransform').node._children.map(deref);
                const expected = [...buttons, 'vignette', 'footer'];
                assert.deepEqual(children.map(child => child._name).sort(), expected.sort(), hud + ' 入口与清单不一致');
                for (const id of buttons) check(hud + '/' + id, 'cc.UITransform');
                for (const path of ['profile/label1', 'profile/label2', 'coin/label1', 'energy/label1',
                    'gem/label1', 'workshop/label1', 'promo/label1', 'promo/label2', 'promo/label3']) {
                    check(hud + '/' + path, 'cc.Label');
                }
            }
        } else if (page === 'login') {
            assert.equal(deref(data[0].data)._name, 'login');
            assert.ok(!data.some(entry => entry.__type__ === 'cc.Node' && entry._name === 'agreement'));
            function checkSprite(path, frame) {
                const sprite = check(path, 'cc.Sprite').component;
                assert.equal(sprite._spriteFrame?.__uuid__, frame.uuid, path + ' 引用的图片不正确');
                return sprite;
            }
            for (const direction of loginDirections) {
                const hud = direction + '/HUD';
                assert.equal(check(direction, 'cc.UITransform').node._active, direction === 'portrait', direction);
                assert.equal(check(hud, 'cc.UITransform').node._active, true, hud);
                assert.equal(check(direction + '/Restore', 'cc.UITransform').node._active, false, direction + '/Restore');
                checkSprite(direction + '/Background', loginFrames.get('login-' + direction + '.png'));
                checkSprite(hud + '/brand', loginFrames.get('title.png'));
                checkSprite(hud + '/eye/icon', sharedFrames.get('icons/icon-eye.png'));
                for (const id of ['guest', 'wechat']) {
                    const button = hud + '/' + id;
                    assert.equal(check(button, 'cc.UITransform').node._active, id === 'guest', button);
                    const baseSprite = checkSprite(button + '/base', sharedFrames.get('buttons/nine-enter.png'));
                    assert.equal(baseSprite._type, 1, button + ' 需要使用九宫格');
                    checkSprite(button + '/arrow', sharedFrames.get('decorations/decoration-arrows.png'));
                }
            }
        } else {
            for (const dir of ['portrait', 'landscape']) {
                assert.equal(check(dir, 'cc.UITransform').node._active, dir === 'portrait');
                for (const card of ['downloadCard','confirmCard','retryCard']) {
                    assert.equal(check(dir + '/' + card, 'cc.UITransform').node._active, card === 'downloadCard');
                }
                for (const layer of startup.pages[dir].layers) {
                    const path = dir + '/' + layer.id.replaceAll('.', '/');
                    if (!layer.asset) { check(path, 'cc.Label'); continue; }
                    const sprite = check(path, 'cc.Sprite').component;
                    const image = startup.images.find(item => item.id === layer.asset);
                    assert.equal(sprite._spriteFrame.__uuid__, bootFrames.get(bootFile(image)).uuid, path);
                    assert.equal(sprite._type === 1, !!image.nineSlice, path);
                }
                const bar = dir + '/downloadCard/barBg';
                assert.equal(check(dir + '/downloadCard/percent', 'cc.Label').node._active, false);
                assert.equal(check(bar + '/barFill', 'cc.Sprite').node._active, false);
                assert.equal(check(dir + '/Background/wishGlow', 'cc.Sprite').component._spriteFrame.__uuid__,
                    check(bar + '/progressPin', 'cc.Sprite').component._spriteFrame.__uuid__);
                assert.equal(check(bar, 'cc.UITransform').component._contentSize.width,
                    check(bar + '/barFill', 'cc.UITransform').component._contentSize.width);
            }
        }
        for (const path of nodes) check(path, 'cc.UITransform');
        for (const path of labels) check(path, 'cc.Label');
        for (const sprite of data.filter(entry => entry.__type__ === 'cc.Sprite')) {
            assert.equal(frames.get(sprite._spriteFrame?.__uuid__), base, deref(sprite.node)._name);
        }
    });
}

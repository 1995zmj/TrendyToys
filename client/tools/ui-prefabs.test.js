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
const pointsPath = 'bundle/game/ui/points/points.prefab';
const exchangePath = 'bundle/game/ui/exchange/exchange.prefab';
const portraits = 'bundle/game/portraits/';
const roster = require('./wish-roster').readWishRoster();
const wishPages = ['gacha','book'].map(id => loadPage('moontide', id));
const directions = ['portrait', 'landscape'];
const { manifest: loginManifest, sources: loginSlices } = loadPage('moontide', 'login');
const { manifest: startup, sources: startupSlices } = loadPage('moontide', 'hotupdate');
const bootDir = 'resources/ui/hotupdate';
const bootPath = bootDir + '/hotupdate.prefab';

// 检查美术导出后的设计结构。业务绑定另按 Prefab 序列化引用校验。
const pages = {
    hotupdate: {
        base: 'resources/ui',
        nodes: ['downloadCard/barBg/barFill', 'downloadCard/barBg/progressPin',
            'confirmCard/updateBtn', 'retryCard/retryBtn'].map(p => 'Layout/' + p),
        labels: ['version', 'downloadCard/status', 'downloadCard/percent',
            'confirmCard/confirmDesc', 'retryCard/retryDesc'].map(p => 'Layout/' + p),
    },
    login: {
        base: 'bundle/game/ui',
        nodes: ['Layout/HUD/eye'],
        labels: ['version', 'note', 'guest/Text', 'wechat/Text'].map(path => 'Layout/HUD/' + path),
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
for (const [page, { base }] of Object.entries({
    ...pages, points: { base: pages.home.base }, exchange: { base: pages.home.base }, shared: { base: pages.home.base },
})) {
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
    assert.equal(read(bootPath + '.meta').uuid, '7095fc90-5c7d-8ea6-b6e3-e2d3b721b8ed');
    assert.deepEqual([...bootFrames.keys()].sort(), startup.images.map(bootFile).sort());
    const data = read(bootPath);
    const allowed = new Set([...bootFrames.values()].map(s => s.uuid));
    assert.deepEqual(new Set(spriteFrames(data).map(ref => ref.__uuid__)), allowed);
    // 下载 game 前必须能实例化整个预制体，包含横屏替换图与所有组件的资源字段。
    function checkAssets(value) {
        if (!value || typeof value !== 'object') return;
        if (value.__uuid__) assert.ok(allowed.has(value.__uuid__), '热更新引用了首包之外的资源 ' + value.__uuid__);
        else Object.values(value).forEach(checkAssets);
    }
    checkAssets(data);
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

function spriteFrames(data) {
    return data.flatMap(entry => entry.__type__ === 'cc.Sprite' && entry._spriteFrame ? [entry._spriteFrame]
        : entry.changesJson ? entry.frames : []);
}

test('大厅、登录、积分、兑换和公共目录中的每张图片都被正式预制体使用', () => {
    const used = new Set();
    for (const path of ['bundle/game/ui/home/home.prefab', 'bundle/game/ui/login/login.prefab', dialogPath, wishPath, pointsPath, exchangePath]) {
        const prefab = read(path);
        for (const frame of spriteFrames(prefab)) used.add(frame.__uuid__);
    }
    for (const page of ['home', 'login', 'shared', 'points', 'exchange']) {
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
    assert.deepEqual(new Set(spriteFrames(prefab).map(s => s.__uuid__)), expected);
    for (const name of directions) {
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
    const used = new Set(spriteFrames(data).map(frame => frame.__uuid__));
    for (const sprite of data.filter(entry => entry.__type__ === 'cc.Sprite')) {
        const uuid = sprite._spriteFrame?.__uuid__;
        assert.equal(sprite._type === 1, grids.has(uuid), '九宫格模式不匹配 ' + uuid);
    }
    const expected = manifest.images.map(item => (item.shared ? sharedFrames : homeFrames).get(item.file).uuid);
    assert.deepEqual(used, new Set(expected), '预制体与切图清单不匹配');
});

function prefabLookup(data) {
    const ref = id => data[id.__id__];
    return path => path.split('/').reduce((parent, name) => {
        const matches = parent._children.map(ref).filter(n => n._name === name);
        assert.equal(matches.length, 1, path);
        return matches[0];
    }, ref(data[0].data));
}

function componentOf(data, node, type) {
    const components = node._components.map(ref => data[ref.__id__]).filter(c => c.__type__ === type);
    assert.equal(components.length, 1, node._name + ' 组件缺失或重复 ' + type);
    const component = components[0];
    assert.equal(data[component.node.__id__], node, node._name + ' 组件指向错误');
    return component;
}

const bindings = {
    ...require('./bindings/hotupdate.cjs'),
    ...require('./bindings/pages.cjs'),
    ...require('./bindings/wish.cjs'),
};
const { describe } = require('./bindings/fields.cjs');
const bindingPrefabs = {
    [bootPath]: ['HotUpdateBinding'],
    'bundle/game/ui/login/login.prefab': ['LoginBinding'],
    'bundle/game/ui/home/home.prefab': ['HomeBinding'],
    [pointsPath]: ['PointsBinding'],
    [exchangePath]: ['ExchangeBinding'],
    [wishPath]: ['WishBinding', 'WishBookBinding', 'WishResultBinding'],
};

test('生成的绑定类与正式字段定义和预制体清单一致', () => {
    const { bindingSource } = require('./ui-bindings.cjs');
    const { meta } = require('./ui-meta');
    assert.deepEqual(Object.keys(bindings).sort(), Object.values(bindingPrefabs).flat().sort());
    for (const [name, fields] of Object.entries(bindings)) {
        const path = 'script/game/bindings/' + name + '.ts';
        const info = read(path + '.meta');
        assert.equal(info.importer, 'typescript', name);
        assert.equal(info.uuid, meta(path, 'typescript').uuid, name + ' UUID 不稳定');
        assert.equal(readFileSync(resolve(assets, path), 'utf8').replace(/\r\n/g, '\n'), bindingSource(name, fields), name);
    }
});

for (const [file, names] of Object.entries(bindingPrefabs)) {
    test(file + ' 根节点唯一挂载绑定组件，字段与本地引用完整', () => {
        const data = read(file);
        const root = data[data[0].data.__id__];
        const { compressUuid } = require('./prefab-builder');
        const { fileId } = require('./ui-meta');
        const nodes = data.filter(n => n.__type__ === 'cc.Node');
        const byId = new Map(nodes.map(n => [data[n._prefab.__id__].fileId, n]));
        const mounted = nodes.flatMap(n => n._components).map(ref => data[ref.__id__].__type__);
        const lookup = prefabLookup(data);
        // 移动或改名保留原 fileId。原对象被删后才按生成路径检查替代节点。
        function nodeAt(path) {
            const key = '/' + root._name + '/' + path;
            return byId.get(fileId(root._name, ['moontide', key], 'cc.Node')) ?? lookup(path);
        }
        for (const [name, fields] of Object.entries(bindings)) {
            const script = 'script/game/bindings/' + name + '.ts';
            const scriptType = compressUuid(read(script + '.meta').uuid);
            const expected = names.includes(name);
            assert.equal(data.filter(c => c.__type__ === scriptType).length, Number(expected), name + ' 组件数量');
            assert.equal(mounted.filter(type => type === scriptType).length, Number(expected), name + ' 挂载次数');
            if (!expected) continue;
            const binding = componentOf(data, root, scriptType);
            assert.equal(binding._enabled, true, name);
            const keys = Object.keys(binding).filter(k => k !== 'node' && !k.startsWith('_'));
            assert.deepEqual(keys.sort(), Object.keys(fields).sort(), name + ' 序列化字段不一致');
            for (const { name: key, type: kind, paths, array } of describe(fields)) {
                const field = name + '.' + key, value = binding[key];
                const type = kind === 'sp.Skeleton' ? kind : 'cc.' + kind;
                assert.equal(Array.isArray(value), array, field);
                const refs = array ? value : [value];
                assert.equal(refs.length, paths.length, field);
                for (const [index, path] of paths.entries()) {
                    const id = refs[index]?.__id__;
                    const label = field + ' → ' + path;
                    assert.ok(Number.isInteger(id) && data[id], label + ' 缺少本地引用');
                    assert.equal(data[id].__type__, type, label);
                    const node = nodeAt(path);
                    assert.equal(data[id], kind === 'Node' ? node : componentOf(data, node, type), label);
                }
            }
        }
    });
}

// 竖屏直接检查预制体。只在测试副本上应用序列化差异，对照两份设计稿检查横屏。
function adaptiveLayouts(portrait) {
    const landscape = structuredClone(portrait);
    const ref = id => landscape[id.__id__];
    const root = ref(landscape[0].data);
    const roots = {
        hotupdate: ['Layout'], login: ['Layout'], home: ['Layout', 'MoreMenu'], points: ['Layout'], exchange: ['Layout'],
        WishStage: ['Background', 'Actor', 'Loading', 'Interact', 'Layout'],
    };
    assert.deepEqual(root._children.map(ref).map(c => c._name), roots[root._name]);
    const seen = new Set();
    function visit(node) {
        assert.ok(!seen.has(node), '节点重复引用 ' + node._name);
        seen.add(node);
        const children = node._children.map(ref);
        assert.equal(new Set(children.map(c => c._name)).size, children.length, node._name + ' 包含同名子节点');
        for (const child of children) {
            assert.equal(ref(child._parent), node, child._name + ' 父节点不匹配');
            visit(child);
        }
    }
    visit(root);
    assert.equal(seen.size, landscape.filter(c => c.__type__ === 'cc.Node').length, '残留未挂接节点');
    const lookup = prefabLookup(landscape);
    const layout = lookup('Layout');
    assert.equal(layout._active, true);
    const children = {
        points: ['shade', 'panel', 'heading', 'hero', 'records', 'detail', 'close'],
        exchange: ['shade', 'panel', 'heading', 'hero', 'summary', 'refresh', 'exchange', 'pager', 'detail', 'note', 'close'],
        hotupdate: ['Background', 'shade', 'promptShade', 'brand', 'version', 'downloadCard', 'confirmCard', 'retryCard'],
        WishStage: ['HUD', 'Restore', 'Results'],
    };
    assert.deepEqual(layout._children.map(ref).map(c => c._name), children[root._name] ?? ['Background', 'HUD', 'Restore']);
    const type = require('./prefab-builder').compressUuid(read('script/game/ui/AdaptiveLayout.ts.meta').uuid);
    const adaptive = componentOf(landscape, layout, type);
    assert.ok(adaptive._enabled);
    assert.equal(landscape.filter(c => c.__type__ === type).length, 1);
    const changes = JSON.parse(adaptive.changesJson);
    assert.ok(Array.isArray(changes) && changes.length);
    assert.equal(adaptive.targets.length, changes.length);
    assert.equal(new Set(changes.map(c => c.path)).size, changes.length, '同一节点有重复差异');
    const used = new Set(), extra = [];
    for (const [index, change] of changes.entries()) {
        const { path, pos, size, font, angle, frame, landscapeOnly } = change;
        const node = path === '' ? layout : lookup('Layout/' + path);
        assert.equal(ref(adaptive.targets[index]), node, '横屏目标与路径不一致 ' + path);
        for (const pair of [pos, size, font]) {
            if (pair !== undefined) assert.ok(Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite), path);
        }
        if (pos) [node._lpos.x, node._lpos.y] = pos;
        if (size) {
            const content = componentOf(landscape, node, 'cc.UITransform')._contentSize;
            [content.width, content.height] = size;
        }
        if (font) {
            const label = componentOf(landscape, node, 'cc.Label');
            [label._fontSize, label._lineHeight] = font;
        }
        if (angle !== undefined) {
            assert.ok(Number.isFinite(angle), path);
            node._euler.z = angle;
        }
        if (frame !== undefined) {
            const asset = adaptive.frames[frame];
            assert.ok(Number.isInteger(frame) && asset?.__expectedType__ === 'cc.SpriteFrame', path);
            const base = root._name === 'hotupdate' ? pages.hotupdate.base : pages.home.base;
            assert.equal(frames.get(asset.__uuid__), base, path + ' 横屏贴图未在 ' + base + ' 中找到');
            componentOf(landscape, node, 'cc.Sprite')._spriteFrame = asset;
            used.add(frame);
        }
        if (landscapeOnly !== undefined) {
            assert.equal(landscapeOnly, true);
            assert.equal(node._active, false, path + ' 应在竖屏隐藏');
            node._active = true;
            extra.push(path);
        }
    }
    assert.equal(used.size, adaptive.frames.length, '存在未绑定的横屏贴图');
    const home = manifest.pages;
    const landscapeOnly = home.landscape.buttons.filter(b => !home.portrait.buttons.some(p => p.id === b.id));
    assert.deepEqual(extra.sort(), root._name === 'home' ? landscapeOnly.map(b => 'HUD/' + b.id).sort() : []);
    return Object.entries({ portrait, landscape });
}

function checkDesign(data, design, pane = '') {
    const lookup = prefabLookup(data);
    const size = path => {
        const { width, height } = componentOf(data, lookup(path), 'cc.UITransform')._contentSize;
        return [width, height];
    };
    const { width, height, buttons, layers } = design;
    for (const path of ['Layout', 'Layout/HUD', 'Layout/Restore', pane ? 'Layout/HUD/' + pane : 'Layout/Background']) {
        assert.deepEqual(size(path), [width, height], path);
    }
    for (const b of buttons) {
        const prefix = pane && !['back', 'eye'].includes(b.id) ? pane + '/' : '';
        const path = 'Layout/HUD/' + prefix + b.id;
        assert.deepEqual(size(path), [b.width, b.height], path);
        const { x, y } = lookup(path)._lpos;
        assert.deepEqual([x, y], [b.x + b.width / 2 - width / 2, height / 2 - (b.y + b.height / 2)], path);
    }
    for (const layer of layers.filter(l => l.text)) {
        let key = layer.id.replace('.', '/');
        if (pane && (key.startsWith('back/') || key.startsWith('wallet/'))) {
            key = { 'back/text': 'back/caption', 'wallet/text': 'gem/value' }[key] || key;
        } else if (pane) {
            if (['title', 'series', 'subtitle', 'progress'].includes(key)) key = 'heading/' + key;
            key = pane + '/' + key;
        }
        const label = componentOf(data, lookup('Layout/HUD/' + key), 'cc.Label');
        const font = Math.round(parseFloat(layer.style.fontSize));
        assert.deepEqual([label._fontSize, label._lineHeight], [font, Math.round(font * 1.22)], key);
    }
}

function wishController(data, name) {
    const root = data[data[0].data.__id__];
    const type = require('./prefab-builder').compressUuid(read('script/game/view/' + name + '.ts.meta').uuid);
    const component = root._components.map(ref => data[ref.__id__]).find(c => c.__type__ === type);
    assert.ok(component?._enabled, root._name + ' 缺少 ' + name);
    return component;
}

test('星门预制体的 Sprite 绑定独立材质和站台背景，材质引用星门特效', () => {
    const base = sharedDir + '/wish/WishGate';
    const stage = read(wishPath);
    assert.deepEqual(wishController(stage, 'WishStage').gatePrefab, {
        __uuid__: read(base + '.prefab.meta').uuid, __expectedType__: 'cc.Prefab',
    });
    const gate = read(base + '.prefab');
    const root = gate[gate[0].data.__id__];
    assert.equal(root._active, true);
    assert.ok(prefabLookup(gate)('Skip/hint'));
    const sprite = root._components.map(ref => gate[ref.__id__]).find(c => c.__type__ === 'cc.Sprite');
    const background = prefabLookup(stage)('Background')._components.map(ref => stage[ref.__id__]);
    assert.deepEqual(sprite._spriteFrame, background.find(c => c.__type__ === 'cc.Sprite')._spriteFrame);
    assert.deepEqual(sprite._customMaterial, {
        __uuid__: read(base + '.mtl.meta').uuid, __expectedType__: 'cc.Material',
    });
    const material = read(base + '.mtl');
    assert.equal(material.__type__, 'cc.Material');
    assert.deepEqual(material._effectAsset, {
        __uuid__: read(base + '.effect.meta').uuid, __expectedType__: 'cc.EffectAsset',
    });
});

test('祈愿与图鉴的横竖屏设计共用一棵节点树、实时骨骼和主题贴图', () => {
    const data = read(wishPath);
    const ref = id => data[id.__id__];
    const root = ref(data[0].data);
    const lookup = prefabLookup(data);
    assert.equal(root._name, 'WishStage');
    const actors = data.filter(entry => entry.__type__ === 'sp.Skeleton');
    assert.equal(actors.length, 1);
    assert.equal(ref(actors[0].node), lookup('Actor'));
    const controller = wishController(data, 'WishStage');
    assert.deepEqual(controller.catalog, {
        __uuid__: read(portraits + 'WishCatalog.json.meta').uuid, __expectedType__: 'cc.JsonAsset',
    });
    for (const key of ['rosterJson', 'avatars', 'skinAvatars']) assert.ok(!(key in controller), key);
    assert.deepEqual(JSON.parse(controller.railsJson), require('../../ui-design/themes/moontide/shared/wish/layout').railSpec);
    assert.ok(!actors[0]._skeletonData, '启动时不预加载所有立绘');
    assert.equal(actors[0]._cacheMode, 0);
    const sprites = data.filter(entry => entry.__type__ === 'cc.Sprite');
    assert.equal(sprites.filter(s => s._spriteFrame === null).length, 3);
    const used = new Set(spriteFrames(data).map(s => s.__uuid__));
    assert.ok(lookup('Loading'));
    for (const { manifest, sources } of wishPages) {
        assert.equal(manifest.images.length, 6);
        assert.deepEqual(used, new Set(manifest.images.map(image => {
            assert(image.shared);
            assert(readFileSync(sources.get(image.file)).equals(readFileSync(resolve(assets, sharedDir, image.file))));
            return sharedFrames.get(image.file).uuid;
        })));
    }
    for (const [direction, view] of adaptiveLayouts(data)) {
        const ref = id => view[id.__id__];
        const lookup = prefabLookup(view);
        const dir = 'Layout';
        checkDesign(view, wishPages[0].manifest.pages[direction], 'gacha');
        checkDesign(view, wishPages[1].manifest.pages[direction], 'book');
        assert.equal(componentOf(view, lookup('Layout/HUD/gem/value'), 'cc.Label')._string, '—');
        assert.equal(lookup('Layout/Results/shade')._euler.z, direction === 'portrait' ? 90 : 0);
        for (const card of ['gacha/outfit', 'book/avatar', 'book/outfit']) {
            const path = dir + '/HUD/' + card + '/portrait';
            const sprite = lookup(path)._components.map(ref).find(c => c.__type__ === 'cc.Sprite');
            assert.equal(sprite?._spriteFrame, null, path + ' 不应预载头像');
        }
        for (const name of ['eye','gem/value','gem/other','gem/gem','back','gacha/ten','gacha/single','gacha/rates','gacha/book',
            'gacha/period','gacha/heading/title','gacha/heading/series','gacha/poolPrev','gacha/poolNext',
            'gacha/single/cost','gacha/ten/cost','gacha/bonus',
            'gacha/featured/name','gacha/featured/title','gacha/featured/story','book/gacha','book/action',
            'gacha/outfit/portrait','gacha/outfit/badge','gacha/outfit/selected','gacha/prev','gacha/next',
            'book/outfit/portrait','book/outfit/badge','book/outfit/selected','book/avatar/portrait','book/avatar/code','book/outfit/code','gacha/outfit/code','book/profile/name','book/profile/count','book/profile/story','book/heading/progress',
            'book/skin/label','book/skin/index','book/prev','book/next','book/skin/prev','book/skin/next']) {
            lookup(dir + '/HUD/' + name);
        }
        for (const key of ['poolPrev', 'poolNext']) assert.equal(lookup(dir + '/HUD/gacha/' + key)._active, false);
        const panel = key => lookup(dir + '/HUD/gacha/' + key);
        const height = n => n._components.map(ref).find(c => c.__type__ === 'cc.UITransform')._contentSize.height;
        const story = panel('featured/story'), period = panel('period'), star = panel('outfit/selected');
        assert.ok(period._lpos.y + height(period) / 2 <= panel('featured')._lpos.y + story._lpos.y - height(story) / 2);
        assert.ok(period._lpos.y - height(period) / 2 >= panel('outfit')._lpos.y + star._lpos.y + height(star) / 2);
        for (const key of ['period', 'bonus', 'single/cost', 'ten/cost']) {
            assert.equal(panel(key)._components.map(ref).find(c => c.__type__ === 'cc.Label')._overflow, 2);
        }
        assert.equal(lookup(dir + '/HUD/book/skin/next')._active, false);
        assert.equal(lookup(dir + '/HUD/book/skin/prev')._active, false);
        assert.equal(lookup(dir + '/HUD/book/scene')._active, false);
        assert.ok(lookup(dir + '/HUD/book/scene/text')._components.map(ref).some(c => c.__type__ === 'cc.Label'));
        for (const key of ['shade','book','done','reward/name','reward/skin','reward/status','reward/count','reward/next','reward/prev']) {
            lookup(dir + '/Results/' + key);
        }
    }
    assert.equal(sharedFrames.get('icons/icon-gem.png').uuid, 'fe06aef0-3e8e-8f1a-a694-b3b51061d7c6@f9941');
    assert(!existsSync(resolve(assets, moontide, 'icons/icon-gem.png')));
});

test('图鉴索引按表收集骨骼、图片和独立场景，页面不提前加载这些资源', () => {
    const paths = new Set();
    for (const character of roster) {
        paths.add(character.avatar);
        for (const skin of character.skins) {
            paths.add(skin.avatar);
            paths.add(skin.skeleton);
            if (!skin.scene) continue;
            const dir = character.id + skin.id + '/';
            if (!skin.preview) {
                paths.add(dir + skin.scene + '.prefab');
                continue;
            }
            paths.add(dir + skin.scene + '.skel');
            if (skin.preview.background) paths.add(dir + skin.preview.background);
        }
    }
    const uuids = {};
    const references = new Map();
    for (const path of paths) {
        const file = 'bundle/Char/' + path;
        assert.ok(statSync(resolve(assets, file)).size, file);
        const meta = read(file + '.meta');
        const [importer, type] = path.endsWith('.skel') ? ['spine-data', 'sp.SkeletonData']
            : path.endsWith('.prefab') ? ['prefab', 'cc.Prefab'] : ['sprite-frame', 'cc.SpriteFrame'];
        const asset = importer === 'sprite-frame' ? meta.subMetas.f9941 : meta;
        assert.equal(asset.importer, importer, file);
        uuids[path] = asset.uuid;
        references.set(asset.uuid, type);
    }
    assert.equal(references.size, paths.size, '图鉴中存在重复 UUID');
    assert.deepEqual(read(portraits + 'WishCatalog.json'), { uuids });
    const index = wishController(read(portraits + 'WishAssetIndex.prefab'), 'WishAssetIndex');
    assert.equal(index.entries.length, references.size);
    assert.deepEqual(new Map(index.entries.map(ref => [ref.__uuid__, ref.__expectedType__])), references);

    // 热更新流程会预载 game/ui 下所有预制体。
    const lazy = [...Object.values(uuids), read(portraits + 'WishAssetIndex.prefab.meta').uuid,
        read(portraits + 'PortraitScene.prefab.meta').uuid];
    const ui = resolve(assets, 'bundle/game/ui');
    for (const file of readdirSync(ui, { recursive: true }).filter(f => f.endsWith('.prefab'))) {
        const contents = readFileSync(resolve(ui, file), 'utf8');
        for (const uuid of lazy) assert.ok(!contents.includes(uuid), file + ' 提前引用了图鉴资源 ' + uuid);
    }
});

test('全部立绘共用图鉴骨骼，普通过场共用空白特写预制体', () => {
    const files = new Set(readdirSync(resolve(assets, portraits)));
    const skins = roster.flatMap(c => c.skins);
    for (const suffix of ['.prefab', '.prefab.meta']) {
        for (const name of ['PortraitScene', 'WishAssetIndex']) assert.ok(files.has(name + suffix), name + suffix);
        for (const skin of skins) {
            const name = skin.skeleton.split('/')[0];
            assert.ok(!files.has(name + suffix), '不应逐套导出立绘 ' + name);
            if (!skin.scene) continue;
            assert.ok(!files.has(skin.scene + suffix), '场景应归属对应皮肤 ' + skin.scene);
            // 已停用的时间轴素材可留在皮肤目录，是否打包由上面的索引测试验证。
            if (!skin.preview) {
                const file = resolve(assets, 'bundle/Char', name, skin.scene + suffix);
                assert.ok(existsSync(file), file);
            }
        }
    }
    const data = read(portraits + 'PortraitScene.prefab');
    const lookup = prefabLookup(data);
    wishController(data, 'PortraitScene');
    const component = (name, type) => lookup(name)._components.map(ref => data[ref.__id__]).find(c => c.__type__ === type);
    const actor = component('Actor', 'sp.Skeleton');
    assert.equal(data.filter(c => c.__type__ === 'sp.Skeleton').length, 1);
    assert.equal(actor._cacheMode, 0);
    assert.ok(!actor._skeletonData && !actor.defaultAnimation);
    assert.equal(component('Background', 'cc.Sprite')._spriteFrame.__uuid__, sharedFrames.get('wish/wish-station.png').uuid);
    for (const path of ['Base', 'Tap', 'Controls/Back', 'Controls/Shade']) lookup(path);
});

test('白蔷誓约的播放器绑定同一皮肤目录下的时间轴、过场骨骼和花瓣分层', t => {
    const role = roster.find(c => c.id === 'char0007');
    const skin = role?.skins.find(s => s.id === '08');
    if (!skin?.scene || skin.preview) return t.skip('图鉴表未启用白蔷誓约时间轴');
    const id = role.id + skin.id, dir = 'bundle/Char/' + id + '/';
    const data = read(dir + skin.scene + '.prefab');
    const lookup = prefabLookup(data);
    wishController(data, 'RoseScene');
    const type = require('./prefab-builder').compressUuid(read('../extensions/timeline-runtime/assets/TimelinePlayer.ts.meta').uuid);
    const player = data.find(c => c.__type__ === type && c._enabled);
    const file = dir + id + '.timeline.json';
    assert.deepEqual(player.timeline, { __uuid__: read(file + '.meta').uuid, __expectedType__: 'cc.JsonAsset' });
    assert.equal(read(file).profile, id);
    const component = (name, type) => lookup(name)._components.map(ref => data[ref.__id__]).find(c => c.__type__ === type);
    const actor = component('Camera/Actor', 'sp.Skeleton');
    assert.equal(actor._cacheMode, 0);
    assert.equal(actor._skeletonData.__uuid__, read(dir + skin.scene + '.skel.meta').uuid);
    const images = { Room: '01', Pillow: '02', Rose: 'flower' };
    for (let i = 0; i < 16; i++) images[(i < 10 ? 'Far' : 'Near') + '/Petal' + i] = 'flower_02';
    for (const [name, suffix] of Object.entries(images)) {
        const frame = read(dir + id + '_bg_' + suffix + '.png.meta').subMetas.f9941;
        assert.equal(component(name, 'cc.Sprite')._spriteFrame.__uuid__, frame.uuid, name);
    }
    for (const name of ['Moonlight', 'Shadow', 'Stars', 'Flash', 'Tap', 'Controls/Back', 'Controls/Replay']) lookup(name);
});

test('海澄的场景按需加载，含独立的舰长、炮组和 17 张背景分层', t => {
    const role = roster.find(c => c.id === 'char0010');
    const skin = role?.skins.find(s => s.id === '04');
    if (!skin?.scene || skin.preview) return t.skip('图鉴表未启用舰队时间轴');
    assert.equal(skin.scene, 'cutscene_char001004');
    const id = role.id + skin.id;
    const dir = 'bundle/Char/' + id + '/';
    const path = dir + skin.scene + '.prefab';
    const data = read(path);
    const root = data[data[0].data.__id__];
    const lookup = prefabLookup(data);
    const components = node => node._components.map(ref => data[ref.__id__]);
    const script = require('./prefab-builder').compressUuid(read('script/game/view/FleetScene.ts.meta').uuid);
    const controller = components(root).find(c => c.__type__ === script && c._enabled);
    assert.ok(controller);
    const player = require('./prefab-builder').compressUuid(read('../extensions/timeline-runtime/assets/TimelinePlayer.ts.meta').uuid);
    const playback = components(root).find(c => c.__type__ === player && c._enabled);
    assert.ok(playback);
    const timelineFile = id + '.timeline.json';
    const timeline = read(dir + timelineFile + '.meta').uuid;
    assert.deepEqual(playback.timeline, { __uuid__: timeline, __expectedType__: 'cc.JsonAsset' });
    assert.equal(read(dir + timelineFile).profile, id);
    for (const suffix of ['', '.meta']) {
        assert.ok(!existsSync(resolve(assets, portraits, timelineFile + suffix)), '旧目录存在重复时间轴 ' + timelineFile + suffix);
    }
    for (const name of ['Tap', 'Controls/Back', 'Controls/Replay', 'Light', 'Flash']) lookup(name);
    const skeleton = read(dir + skin.scene + '.skel.meta').uuid;
    const separate = [skeleton, timeline];
    for (const name of ['Camera/Captain', 'Camera/Funnel']) {
        const actor = components(lookup(name)).find(c => c.__type__ === 'sp.Skeleton');
        assert.equal(actor._skeletonData.__uuid__, skeleton);
        assert.equal(actor._cacheMode, 0);
    }
    const layers = { Sky: '2', Haze: '3', Ship: '1-1', Guns: '1', Flyby: '4', Mist: '3-1' };
    for (let i = 1; i <= 11; i++) layers['Clouds/Cloud' + i] = '2-' + i;
    for (const [name, suffix] of Object.entries(layers)) {
        const file = dir + 'char001004 back' + suffix + '.png';
        const frame = read(file + '.meta').subMetas.f9941;
        const { width, height, trimType } = frame.userData;
        const bytes = readFileSync(resolve(assets, file));
        assert.deepEqual([width, height, trimType], [bytes.readUInt32BE(16), bytes.readUInt32BE(20), 'none'], file);
        const sprite = components(lookup(name)).find(c => c.__type__ === 'cc.Sprite');
        assert.equal(sprite._spriteFrame.__uuid__, frame.uuid, name);
        separate.push(frame.uuid);
    }
    assert.equal(new Set(separate).size, 19);
    for (const file of [wishPath, portraits + 'PortraitScene.prefab', portraits + 'WishAssetIndex.prefab']) {
        const contents = readFileSync(resolve(assets, file), 'utf8');
        for (const id of separate) assert.ok(!contents.includes(id), file + ' 提前引用了场景资源 ' + id);
    }
});

test('CommonDialog 使用六张共享切图，预挂弹窗脚本、Oops 按钮和输入拦截组件', () => {
    const { imageMeta } = require('./ui-meta');
    const { compressUuid } = require('./prefab-builder');
    const script = name => compressUuid(read('script/game/ui/' + name + '.ts.meta').uuid);
    const data = read(dialogPath);
    const root = data[data[0].data.__id__];
    assert.equal(root._name, 'CommonDialog');
    assert.equal(read(dialogPath + '.meta').importer, 'prefab');
    assert.equal(read(dialogPath + '.meta').uuid, '0009b2a6-b0ac-89d2-87a0-29fbeef31ff8');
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
    check('', script('CommonDialog'));
    for (const path of ['', 'shade']) check(path, 'cc.BlockInputEvents');
    for (const path of ['primary', 'secondary', 'close']) check(path, script('GameButton'));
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

function pageCheck(data) {
    const lookup = prefabLookup(data);
    return (path, type) => {
        const node = lookup(path);
        return { node, component: componentOf(data, node, type) };
    };
}

function layoutBoxes(data, check) {
    return path => {
        const { node, component } = check('Layout/' + path, 'cc.UITransform');
        const { width, height } = component._contentSize;
        let x = 0, y = 0;
        for (let n = node; n._name !== 'Layout'; n = data[n._parent.__id__]) {
            x += n._lpos.x; y += n._lpos.y;
        }
        return { left: x - width / 2, right: x + width / 2, top: y + height / 2, bottom: y - height / 2 };
    };
}

test('积分明细横竖屏各容纳五笔记录，清单入口和刷新按钮不重叠', () => {
    for (const [direction, data] of adaptiveLayouts(read(pointsPath))) {
        const check = pageCheck(data);
        const box = layoutBoxes(data, check);
        const header = box('records/refresh');
        const history = box('records/title'), exchange = box('records/openExchange');
        assert.ok(history.right < exchange.left && exchange.right < header.left, direction);
        const close = box('close');
        assert.ok(header.right + 12 < close.left || header.top + 12 < close.bottom, direction);
        const back = box('detail/back');
        assert.ok(back.right + 12 < close.left || back.top + 12 < close.bottom, direction);
        const viewport = 'Layout/detail/viewport';
        const scroll = check(viewport, 'cc.ScrollView').component;
        const body = check(viewport + '/body', 'cc.Label');
        assert.equal(check(viewport, 'cc.Mask').component._enabled, true);
        assert.equal(data[scroll._content.__id__], body.node);
        assert.equal(body.component._enableWrapText, true);
        assert.equal(body.component._overflow, 3);
        assert.equal(check('Layout/detail', 'cc.UITransform').node._active, false);
        for (const field of ['time', 'balance', 'id']) {
            assert.ok(box('detail/' + field + 'Label').right < box('detail/' + field).left);
        }
        assert.ok(box('detail/viewport').top < box('detail/reasonLabel').bottom);
        assert.ok(box('detail/viewport').top < box('detail/hint').bottom);
        const prev = box('records/pager/previous'), next = box('records/pager/next');
        assert.ok(prev.right < next.left);
        const hero = box('hero');
        assert.ok(direction === 'portrait' ? hero.bottom > history.top : hero.right < history.left, direction);
        let last = header;
        for (let i = 0; i < 5; i++) {
            const path = 'records/entry' + i;
            const current = box(path);
            assert.ok(current.top <= last.bottom && current.bottom > prev.top, path);
            assert.ok(direction === 'portrait' ? hero.bottom > current.top : hero.right < current.left, path);
            const action = box(path + '/details'), change = box(path + '/change');
            assert.equal(check('Layout/' + path + '/details/text', 'cc.Label').component._string, '详情');
            assert.ok(box(path + '/description').right < change.left && box(path + '/time').right < change.left);
            assert.ok(change.right < action.left && action.top < current.top && action.bottom > current.bottom);
            const names = check('Layout/' + path, 'cc.UITransform').node._children.map(ref => data[ref.__id__]._name);
            assert.deepEqual(names, ['credit', 'debit', 'description', 'time', 'change', 'details', 'divider']);
            last = current;
        }
        for (const ref of spriteFrames(data)) assert.equal(frames.get(ref.__uuid__), pages.home.base);
    }
});

test('兑换页引用六张不同的奖品原画，按 256 × 256 原尺寸导入且不裁边', () => {
    const check = pageCheck(read(exchangePath));
    const images = new Set();
    for (const id of ['energy', 'coin', 'gem', 'cards', 'packs', 'toys']) {
        const file = 'bundle/game/ui/exchange/' + id + '.png';
        const image = readFileSync(resolve(assets, file));
        const { uuid, userData } = read(file + '.meta').subMetas.f9941;
        assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [256, 256], id);
        assert.deepEqual([userData.width, userData.height, userData.trimType], [256, 256, 'none'], id);
        assert.equal(check('Layout/exchange/icons/' + id, 'cc.Sprite').component._spriteFrame.__uuid__, uuid, id);
        images.add(createHash('sha256').update(image).digest('hex'));
    }
    assert.equal(images.size, 6);
});

test('兑换页的紧凑积分栏、六张奖品卡和大图详情在横竖屏均不遮挡文字或操作区', () => {
    for (const [direction, data] of adaptiveLayouts(read(exchangePath))) {
        const check = pageCheck(data);
        const box = layoutBoxes(data, check);
        // 单行文字的上下留白不参与碰撞，按钮按完整点击区域检查。
        function separate(paths, container = 'panel') {
            const outer = box(container);
            const seen = [];
            for (const path of paths) {
                const bounds = box(path);
                const { node } = check('Layout/' + path, 'cc.UITransform');
                const label = node._components.map(ref => data[ref.__id__]).find(c => c.__type__ === 'cc.Label');
                if (label) {
                    assert.equal(label._overflow, 2, path);
                    const pad = (bounds.top - bounds.bottom - label._lineHeight) / 2;
                    bounds.top -= pad;
                    bounds.bottom += pad;
                }
                assert.ok(bounds.left >= outer.left && bounds.right <= outer.right &&
                    bounds.top <= outer.top && bounds.bottom >= outer.bottom, direction + ' ' + path + ' 超出 ' + container);
                for (const prev of seen) {
                    assert.ok(bounds.left >= prev.right || bounds.right <= prev.left ||
                        bounds.top <= prev.bottom || bounds.bottom >= prev.top, direction + ' ' + path + ' 与 ' + prev.path + ' 重叠');
                }
                seen.push({ path, ...bounds });
            }
        }
        assert.equal(check('Layout/heading/title', 'cc.Label').component._string, '积分兑换清单');
        assert.equal(check('Layout/hero/label', 'cc.Label').component._string, '当前积分');
        assert.ok(box('hero').top - box('hero').bottom <= 76, direction);
        assert.ok(check('Layout/hero/amount', 'cc.Label').component._fontSize < 40, direction);
        assert.equal(check('Layout/exchange', 'cc.UITransform').node._active, true);
        assert.equal(check('Layout/exchange/icons', 'cc.UITransform').node._active, false);
        const header = ['heading/title', 'hero/coin', 'hero/label', 'hero/amount', 'summary/text', 'refresh', 'close'];
        const cards = Array.from({ length: 6 }, (_, i) => 'exchange/row' + i);
        const grid = cards.map(box);
        assert.equal(new Set(grid.map(c => c.left)).size, direction === 'portrait' ? 2 : 3);
        assert.equal(new Set(grid.map(c => c.top)).size, direction === 'portrait' ? 3 : 2);
        separate([...header, ...cards, 'pager/previous', 'pager/number', 'pager/next']);
        separate([...cards, 'note']);
        for (const path of cards) {
            separate(['icon', 'tag', 'name', 'price', 'state', 'details'].map(key => path + '/' + key), path);
            separate([path + '/quantity'], path + '/tag');
            assert.match(check('Layout/' + path + '/details/text', 'cc.Label').component._string, /详情/);
            const art = box(path + '/icon');
            assert.equal(art.right - art.left, art.top - art.bottom, path);
            assert.ok(art.right - art.left >= 110, path);
        }
        assert.equal(check('Layout/detail', 'cc.UITransform').node._active, false);
        const detail = ['icon', 'name', 'quantity', 'price', 'state', 'label', 'hint', 'viewport', 'previous', 'back', 'next'];
        separate([...header, ...detail.map(key => 'detail/' + key), 'note']);
        for (const [key, title] of [['previous', '上一件'], ['back', '收起详情'], ['next', '下一件']]) {
            const path = 'detail/' + key;
            assert.ok(check('Layout/' + path + '/text', 'cc.Label').component._string.includes(title), path);
            separate([path + '/text'], path);
        }
        const icon = box('detail/icon'), small = box('exchange/row0/icon');
        assert.equal(icon.right - icon.left, icon.top - icon.bottom);
        assert.ok(icon.right - icon.left >= 2 * (small.right - small.left), direction);
        const viewport = 'Layout/detail/viewport';
        const scroll = check(viewport, 'cc.ScrollView').component;
        const body = check(viewport + '/body', 'cc.Label');
        assert.equal(check(viewport, 'cc.Mask').component._enabled, true);
        assert.equal(scroll.horizontal, false);
        assert.equal(data[scroll._content.__id__], body.node);
        assert.equal(check(viewport + '/body', 'cc.UITransform').component._anchorPoint.y, 1);
        assert.equal(body.component._enableWrapText, true);
        assert.equal(body.component._overflow, 3);
        for (const ref of spriteFrames(data)) assert.equal(frames.get(ref.__uuid__), pages.home.base);
    }
});

function checkBootDesign(data, design) {
    const check = pageCheck(data);
    const size = path => {
        const { width, height } = check(path, 'cc.UITransform').component._contentSize;
        return [width, height];
    };
    for (const name of ['Layout', 'Layout/Background', 'Layout/shade', 'Layout/promptShade']) {
        assert.deepEqual(size(name), [design.width, design.height], name);
    }
    assert.equal(check('Layout/promptShade', 'cc.Sprite').node._active, false);
    const boxes = new Map(design.groups.map(group => [group.id, group]));
    boxes.set('', { x: 0, y: 0, width: design.width, height: design.height });
    for (const { id, x, y, width, height } of design.groups) {
        const path = 'Layout/' + id.replaceAll('.', '/');
        const parent = boxes.get(id.split('.').slice(0, -1).join('.'));
        const node = check(path, 'cc.UITransform').node;
        assert.deepEqual(size(path), [width, height], path);
        assert.deepEqual([node._lpos.x, node._lpos.y],
            [x + width / 2 - (parent.x + parent.width / 2), parent.y + parent.height / 2 - (y + height / 2)], path);
        assert.equal(node._active, !['confirmCard', 'retryCard'].includes(id), path);
    }
    for (const layer of design.layers) {
        const path = 'Layout/' + layer.id.replaceAll('.', '/');
        if (layer.asset) {
            const image = startup.images.find(item => item.id === layer.asset);
            const sprite = check(path, 'cc.Sprite').component;
            assert.equal(sprite._spriteFrame.__uuid__, bootFrames.get(bootFile(image)).uuid, path);
            assert.equal(sprite._type === 1, !!image.nineSlice, path);
        } else {
            const label = check(path, 'cc.Label').component;
            assert.deepEqual(size(path), [layer.width, layer.height], path);
            assert.equal(label._fontSize, Math.round(parseFloat(layer.style.fontSize)), path);
            assert.equal(label._enableWrapText, path.endsWith('Desc'), path);
        }
    }
    const bar = 'Layout/downloadCard/barBg';
    const pin = check(bar + '/progressPin', 'cc.Sprite');
    assert.equal(check('Layout/downloadCard/percent', 'cc.Label').node._active, false);
    assert.equal(check(bar + '/barFill', 'cc.Sprite').node._active, false);
    assert.equal(check('Layout/Background/wishGlow', 'cc.Sprite').component._spriteFrame.__uuid__,
        pin.component._spriteFrame.__uuid__);
    assert.deepEqual(size(bar + '/barFill'), size(bar));
    assert.equal(pin.node._lpos.x, -size(bar)[0] / 2);
}

for (const [page, { base, nodes, labels }] of Object.entries(pages)) {
    test(page + ' 正式页面的节点和图片可在所属资源包内解析', () => {
        const data = read(base + '/' + page + '/' + page + '.prefab');
        const deref = ref => data[ref.__id__];
        const check = pageCheck(data);
        if (page === 'home') {
            assert.equal(deref(data[0].data)._name, 'home');
            assert.ok(!data.some(entry => entry.__type__ === 'cc.Node' && ['Dialog','CommonDialog'].includes(entry._name)));
            assert.equal(check('MoreMenu', 'cc.UITransform').node._active, false);
            for (const [direction, view] of adaptiveLayouts(data)) {
                checkDesign(view, manifest.pages[direction]);
                const check = pageCheck(view);
                const background = check('Layout/Background', 'cc.Sprite').component;
                assert.equal(background._spriteFrame.__uuid__, homeFrames.get(manifest.backgrounds[direction]).uuid);
                assert.equal(check('Layout/Restore', 'cc.UITransform').node._active, false);
                const hud = 'Layout/HUD';
                const buttons = manifest.pages[direction].buttons.map(button => button.id);
                const children = check(hud, 'cc.UITransform').node._children.map(ref => view[ref.__id__]);
                assert.deepEqual(children.filter(c => c._active).map(c => c._name),
                    ['vignette', 'footer', ...buttons], hud + ' 入口与清单不一致');
                for (const id of ['vignette', 'energy.bar', 'coin.bar', 'gem.bar']) {
                    const layer = manifest.pages[direction].layers.find(item => item.id === id);
                    const image = manifest.images.find(item => item.id === layer.asset);
                    const sprite = check(hud + '/' + id.replace('.', '/'), 'cc.Sprite').component;
                    assert.equal(sprite._spriteFrame.__uuid__, (image.shared ? sharedFrames : homeFrames).get(image.file).uuid, id);
                    assert.equal(sprite._type === 1, !!image.nineSlice, id);
                }
                for (const id of buttons) check(hud + '/' + id, 'cc.UITransform');
                for (const key of ['energy', 'coin', 'gem', 'pack']) {
                    assert.equal(check(hud + '/' + key + '/label1', 'cc.Label').component._string, '—');
                }
                const profile = hud + '/profile';
                const account = check(profile + '/label2', 'cc.UITransform');
                const points = check(profile + '/points', 'cc.UITransform');
                const label = check(profile + '/points', 'cc.Label').component;
                assert.equal(label._string, '积分 —');
                assert.equal(label._overflow, 2);
                assert.equal(label._enableWrapText, false);
                const half = item => item.component._contentSize.width / 2;
                assert.equal(points.node._lpos.y, account.node._lpos.y);
                assert.ok(points.node._lpos.x - half(points) > account.node._lpos.x + half(account), direction);
                assert.ok(points.node._lpos.x + half(points) <= half(check(profile, 'cc.UITransform')), direction);
                for (const bar of ['progress', 'track']) assert.equal(check(profile + '/' + bar, 'cc.Sprite').node._active, false);
                for (const path of ['profile/label1', 'profile/label2', 'coin/label1', 'energy/label1',
                    'gem/label1', 'workshop/label1', 'promo/label1', 'promo/label2', 'promo/label3']) {
                    check(hud + '/' + path, 'cc.Label');
                }
            }
        } else if (page === 'login') {
            assert.equal(deref(data[0].data)._name, 'login');
            assert.ok(!data.some(entry => entry.__type__ === 'cc.Node' && entry._name === 'agreement'));
            for (const [direction, view] of adaptiveLayouts(data)) {
                checkDesign(view, loginManifest.pages[direction]);
                const check = pageCheck(view);
                function checkSprite(path, frame) {
                    const sprite = check(path, 'cc.Sprite').component;
                    assert.equal(sprite._spriteFrame?.__uuid__, frame.uuid, path + ' 引用的图片不正确');
                    return sprite;
                }
                const hud = 'Layout/HUD';
                assert.equal(check(hud, 'cc.UITransform').node._active, true, hud);
                assert.equal(check('Layout/Restore', 'cc.UITransform').node._active, false);
                checkSprite('Layout/Background', loginFrames.get('login-' + direction + '.png'));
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
            assert.equal(deref(data[0].data)._name, 'hotupdate');
            for (const [direction, view] of adaptiveLayouts(data)) checkBootDesign(view, startup.pages[direction]);
        }
        for (const path of nodes) check(path, 'cc.UITransform');
        for (const path of labels) check(path, 'cc.Label');
        for (const sprite of data.filter(entry => entry.__type__ === 'cc.Sprite')) {
            assert.equal(frames.get(sprite._spriteFrame?.__uuid__), base, deref(sprite.node)._name);
        }
    });
}

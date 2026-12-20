'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { element, pictureFactory, text, savePrefab } = require('./moontide-prefab');
const { adaptiveLayout } = require('./adaptive-layout');
const { importImages } = require('./import-moontide-images');
const { loadPage, write, json } = require('../../ui-design/tools/theme.cjs');

const { readWishRoster, resource, validateRoster } = require('./wish-roster');
const { railSpec } = require('../../ui-design/themes/moontide/shared/wish/layout');
const { meta } = require('./ui-meta');
const design = loadPage('moontide', 'gacha');
const pages = { gacha: design.manifest.pages, book: loadPage('moontide', 'book').manifest.pages };
const images = new Map(design.manifest.images.map(entry => [entry.id, entry]));
const picture = pictureFactory(images, importImages(design, 'shared'));
const { custom, sprite } = require('./prefab-builder');
const script = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/script/game/view/WishStage.ts.meta'), 'utf8'));
const sky = '#a9e4ff', gold = '#ffdf9d', pearl = '#fff7df', white = '#f6faff', ink = '#10203b';

function group(name, x, y, w, h, ...children) {
    const g = element(name, w, h, x, y);
    g.children = children;
    return g;
}
function hidden(node) { node.active = false; return node; }
function flat(name, w, h, tint, x = 0, y = 0) {
    return picture(name, 'prayer-flat', w, h, x, y, tint);
}
function fade(name, length, span, tint, x = 0, y = 0, angle = 0) {
    const f = picture(name, 'prayer-fade', length, span, x, y, tint);
    f.angle = angle;
    return f;
}
function star(name, x, y, size, tint = gold) {
    return picture(name, 'prayer-star', size, size, x, y, tint);
}
function caption(name, value, x, y, size, w, color = white, bold = false, serif = false) {
    return text(name, value, w, Math.ceil(size * 1.55), x, y, size, color, {
        fontWeight: bold ? 700 : 400, fontFamily: serif ? 'Serif' : 'Arial',
        textShadow: color === ink ? 'none' : 'shadow',
    });
}
function cta(name, value, x, y, w, h, color, size = 23) {
    return group(name, x, y, w, h, flat('plate', w, h, color),
        caption('label', value, 0, 0, size, w - 14, ink, true));
}

// 图片和文字位置直接读取设计清单。页面只维护一份组合规则，运行时可在转屏时复用骨骼。
function content(page, tall, hud) {
    const dir = tall ? 'portrait' : 'landscape';
    const { width, height, buttons, layers } = pages[page][dir];
    const book = page === 'book';
    const root = element(page, width, height);
    root.active = !book;
    const cx = r => r.x + r.width / 2;
    const cy = r => r.y + r.height / 2;
    const byId = new Map(layers.map(layer => [layer.id, layer]));
    const buckets = new Map();
    function bucket(key, name, rect, owner = root) {
        const x = rect ? cx(rect) : width / 2, y = rect ? cy(rect) : height / 2;
        const node = element(name, rect?.width || 0, rect?.height || 0, x - width / 2, height / 2 - y);
        owner.children.push(node);
        buckets.set(key, { node, x, y });
        return node;
    }
    const common = ['back', 'eye', 'wallet'];
    if (!book) bucket('wallet', 'gem', byId.get('wallet'), hud);
    bucket('heading', 'heading', null);
    if (book) {
        bucket('profile', 'profile', null);
        bucket('skin', 'skin', null);
    } else bucket('featured', 'featured', null);
    for (const rect of buttons) {
        const { id } = rect;
        if (common.includes(id)) {
            if (!book) bucket(id, id, rect, hud);
            continue;
        }
        bucket(id, id, rect);
    }

    for (const layer of layers) {
        const { id, width: w, height: h, style, asset } = layer;
        if (['Background', 'veil', 'shade', 'top', 'backdrop', 'single.gem', 'ten.gem'].includes(id)) continue;
        const [prefix, suffix] = id.split('.');
        if (book && common.includes(prefix)) continue;
        const isHeading = ['title','series','subtitle','line','progress'].includes(prefix);
        const owner = buckets.get(isHeading ? 'heading' : prefix);
        const x = cx(layer) - (owner?.x ?? width / 2), y = (owner?.y ?? height / 2) - cy(layer);
        let name = suffix || prefix;
        if (prefix === 'wallet') name = suffix === 'text' ? 'value' : suffix || 'plate';
        if (id === 'back.text') name = 'caption';
        if (name === 'art') name = 'image';
        if (name === 'base') name = 'plate';
        let entry;
        if (!asset) {
            const size = parseFloat(style.fontSize);
            const bold = style.fontWeight >= 600 || ['back','wallet'].includes(prefix);
            // 消耗由奖池决定，整行留给资源名称和数量。
            const cost = suffix === 'cost';
            const labelWidth = cost ? owner.node.width - 14 : !book && id === 'title' ? 376 : w;
            const value = cost ? '' : id === 'wallet.text' ? '—' : layer.text;
            entry = caption(name, value, cost ? 0 : x, y, size, labelWidth, style.color === '#09253f' ? ink : style.color,
                bold, style.fontFamily.endsWith(',serif'));
        } else {
            const tint = asset === 'prayer-star' || asset === 'prayer-fade' ? (id === 'line' ? sky : gold)
                : asset !== 'prayer-flat' ? '#ffffff'
                : id === 'wallet' ? '#050f29' : id === 'single.base' ? '#d9edff'
                : id === 'ten.base' || id === 'gacha.base' ? gold : '#162951';
            const alpha = Math.round((style?.opacity ?? 1) * 255).toString(16).padStart(2, '0');
            entry = picture(name, asset, w, h, x, y, tint + alpha);
            if (style?.transform === 'scaleX(-1)') entry.angle = 180;
        }
        (owner?.node || root).children.push(entry);
    }
    if (!book) {
        const wallet = buckets.get('wallet').node;
        wallet.children.push(hidden(caption('other', '', 0, 0, tall ? 24 : 19, wallet.width - 8, white, true)));
        const title = byId.get('title'), story = byId.get('featured.story');
        for (const [key, sign] of [['prev', -1], ['next', 1]]) {
            const item = arrow(key, cx(title) - width / 2 + sign * 228, height / 2 - cy(title), tall);
            item.name = sign < 0 ? 'poolPrev' : 'poolNext';
            root.children.push(item);
        }
        // 头像上方有选中星标，时间行位于星标和皮肤编号之间。
        const starTop = byId.get('outfit.rim').y - 7 - (tall ? 21 : 17) / 2;
        const mid = (story.y + story.height + starTop) / 2;
        root.children.push(text('period', '', tall ? 680 : 525, 24, cx(title) - width / 2, height / 2 - mid,
            tall ? 18 : 16, sky, { textShadow: 'shadow', fontWeight: 400 }));
    }
    for (const id of book ? ['avatar', 'outfit'] : ['outfit']) {
        const { node, x, y } = buckets.get(id);
        const image = sprite('#ffffff');
        const isCharacter = id === 'avatar';
        image._spriteFrame = null;
        const size = node.width;
        const badgeW = isCharacter ? (tall ? 62 : 48) : (tall ? 38 : 30);
        const badgeH = tall ? 25 : 20;
        const bx = (size - badgeW) / 2, by = (badgeH - size) / 2;
        node.children.push(element('portrait', size - 10, size - 10, 0, 0, image),
            flat('badge', badgeW, badgeH, gold, bx, by),
            caption('code', '', bx, by, tall ? 18 : 14, badgeW - 3, ink, true),
            star('selected', 0, size/2 + 7, tall ? 21 : 17));
        const spec = railSpec[id];
        const reach = (size + spec.gap) * spec.limit / 2 + (tall ? 32 : 25);
        const bySkinName = book && !isCharacter;
        const owner = bySkinName ? buckets.get('skin').node : root;
        const ay = bySkinName ? cy(byId.get('skin.label')) : y;
        for (const [key, sign] of [['prev',-1], ['next',1]]) {
            owner.children.push(arrow(key, x - width/2 + sign * (bySkinName ? (tall ? 201 : 165) : reach), height/2 - ay, tall));
        }
    }
    return root;
}

function arrow(name, x, y, tall) {
    const size = tall ? 72 : 56;
    return hidden(group(name, x, y, size, size,
        caption('symbol', name === 'prev' ? '‹' : '›', 0, 3, size * .8, size, gold)));
}

// 结果沿用完整的实时立绘。相同皮肤合并显示，翻页查看本次获得的其他皮肤。
function results(tall) {
    const x = tall ? 0 : -342, y = tall ? -239 : 15;
    const w = tall ? 263 : 197, h = tall ? 83 : 62;
    const reward = group('reward', x, y, 530, 400,
        star('left', -164, 170, 21), star('right', 164, 170, 21),
        caption('title', '获 得 皮 肤', 0, 170, tall ? 35 : 30, 284, gold, true, true),
        fade('line', 169, 2, '#ffe09bce', -115, 134, 180),
        fade('lineEnd', 169, 2, '#ffe09bce', 115, 134),
        star('spark', 0, 134, 20),
        caption('name', '', 0, 77, tall ? 47 : 42, 420, white, true, true),
        caption('skin', '', 0, -10, tall ? 69 : 58, 381, pearl, true, true),
        caption('count', '', 0, -90, tall ? 40 : 33, 230, gold, true),
        caption('status', '', 0, -156, tall ? 25 : 22, 264, sky, true),
        arrow('prev', -227, -10, tall), arrow('next', 227, -10, tall),
        caption('index', '', 0, -200, 19, 257, white));
    const bottom = tall ? -548 : -262;
    return hidden(group('Results', 0, 0, 0, 0,
        fade('shade', tall ? 840 : 865, tall ? 750 : 720, '#020a1aff', 0, 0, tall ? 90 : 0),
        reward,
        cta('book', '查看图鉴', x - w/2 - 12, bottom, w, h, '#d9edff', tall ? 30 : 22),
        cta('done', '确定', x + w/2 + 12, bottom, w, h, gold, tall ? 30 : 22)));
}

function layout(tall) {
    const name = tall ? 'portrait' : 'landscape';
    const { width: w, height: h } = pages.gacha[name];
    const hud = group('HUD', 0, 0, w, h,
        fade('side', 900, h, '#06112af5', -190, 0),
        fade('foot', 320, w, '#061028f7', 0, -h / 2 + 160, 90),
        hidden(fade('backdrop', 900, w, '#020b21ca', 0, -h/2 + 450, 90)),
        fade('top', 167, w, '#030b22d6', 0, h / 2 - 83, -90));
    const gacha = content('gacha', tall, hud);
    const book = content('book', tall, hud);
    const action = book.children.find(n => n.name === 'action');
    const [ax, ay] = action.pos;
    const { width, height } = action;
    book.children.push(hidden(group('scene', tall ? -ax : ax + 86, ay, width, height,
        flat('plate', width, height, '#154165e0'),
        caption('text', '场景', 0, 0, tall ? 25 : 20, width))));
    hud.children.push(gacha, book);
    const root = group(name, 0, 0, w, h, hud, hidden(element('Restore', w, h)), results(tall));
    return root;
}

function rebuildWish(roster = readWishRoster(), assets = validateRoster(roster)) {
    // Char 在 game 包外。构建索引持有强引用，运行时目录只保存相对路径与 UUID。
    const portraits = path.resolve(__dirname, '../assets/bundle/game/portraits');
    fs.mkdirSync(portraits, { recursive: true });
    if (!fs.existsSync(portraits + '.meta')) {
        fs.writeFileSync(portraits + '.meta', JSON.stringify(meta('game/portraits', 'directory', '1.2.0'), null, 2) + '\n');
    }
    // 独立场景与该皮肤的骨骼、分层素材放在一起。先导出预制体，再把其 UUID 写入目录。
    for (const skin of roster.flatMap(c => c.skins)) {
        if (!skin.scene || skin.preview) continue;
        const name = path.basename(skin.skeleton, '.skel');
        const scene = require('./timeline-scene')({ name, skin, resource, group, flat, fade, caption });
        savePrefab(scene, name, '../assets/bundle/Char');
        const file = name + '/' + skin.scene + '.prefab';
        assets.set(file, resource(file, 'cc.Prefab'));
    }
    const catalog = path.join(portraits, 'WishCatalog.json');
    const ids = Object.fromEntries(Array.from(assets, ([file, ref]) => [file, ref.__uuid__]));
    write(catalog, json({ uuids: ids }));
    if (!fs.existsSync(catalog + '.meta')) write(catalog + '.meta', json(meta('portraits/WishCatalog.json', 'json', '2.0.1')));
    const catalogUuid = JSON.parse(fs.readFileSync(catalog + '.meta', 'utf8')).uuid;
    const index = element('WishAssetIndex', 0, 0);
    const indexScript = path.resolve(__dirname, '../assets/script/game/view/WishAssetIndex.ts.meta');
    index.components.push(custom(JSON.parse(fs.readFileSync(indexScript, 'utf8')).uuid, { entries: [...assets.values()] }));
    savePrefab(index, 'portraits', '../assets/bundle/game');

    const shared = require('./portrait-scene')({ group, flat, fade, caption, picture });
    savePrefab(shared, 'portraits', '../assets/bundle/game');
    const actor = element('Actor', 0, 0);
    actor.components.push({ __type__: 'sp.Skeleton', _enabled: true, _cacheMode: 0, _premultipliedAlpha: false, loop: true });
    const bg = images.get('wish-station');
    // 材质由 Creator 维护。重建预制体时只读取 UUID，保留美术调整的配色和预览参数。
    const gatePath = path.join(portraits, '../ui/shared/wish/WishGate');
    const gate = picture('WishGate', bg.id, 1280, 720);
    gate.components.find(c => c.__type__ === 'cc.Sprite')._customMaterial = {
        __uuid__: JSON.parse(fs.readFileSync(gatePath + '.mtl.meta', 'utf8')).uuid, __expectedType__: 'cc.Material',
    };
    gate.children.push(group('Skip', 0, 0, 1280, 720, caption('hint', '轻触跳过', 547, 296, 24, 160, '#f4ebd6')));
    savePrefab(gate, 'shared/wish');
    const gatePrefab = JSON.parse(fs.readFileSync(gatePath + '.prefab.meta', 'utf8'));
    const stage = group('WishStage', 0, 0, 1280, 720,
        picture('Background', bg.id, bg.width, bg.height), actor,
        hidden(caption('Loading', '立绘加载中…', 0, 0, 22, 280)), element('Interact', 540, 680),
        adaptiveLayout(layout(true), layout(false)));
    stage.components.push(custom(script.uuid, {
        catalog: { __uuid__: catalogUuid, __expectedType__: 'cc.JsonAsset' },
        gatePrefab: { __uuid__: gatePrefab.uuid, __expectedType__: 'cc.Prefab' },
        railsJson: JSON.stringify(railSpec),
    }));
    savePrefab(stage, 'shared/wish');
}

if (require.main === module) rebuildWish();
module.exports = rebuildWish;

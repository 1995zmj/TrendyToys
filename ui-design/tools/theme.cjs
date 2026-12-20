'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compactLayouts, expandLayouts } = require('./layouts.cjs');

const root = path.resolve(__dirname, '..');
const themes = path.join(root, 'themes');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const json = data => JSON.stringify(data, null, 2) + '\n';
const slug = /^[a-z][a-z0-9-]*$/;
const relative = file => path.relative(root, file).split(path.sep).join('/');

function write(file, content) {
    const bytes = Buffer.from(content);
    if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
}

function listThemes() {
    return fs.readdirSync(themes, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();
}

function readTheme(id) {
    assert.match(id, slug);
    const theme = read(path.join(themes, id, 'theme.json'));
    assert.equal(theme.id, id);
    assert(theme.name && theme.pages.length);
    for (const list of [theme.pages, theme.shared]) {
        const ids = list.map(item => item.id);
        assert.equal(new Set(ids).size, ids.length, id + ' 有重复 ID');
        ids.forEach(key => assert.match(key, slug));
    }
    const files = new Set();
    for (const { file } of theme.shared) {
        assert.match(file, /^[a-z][a-z-]*\/[\w-]+\.png$/);
        assert(!files.has(file.toLowerCase()), '重复公共图路径 ' + file);
        files.add(file.toLowerCase());
    }
    return theme;
}

function pngSize(bytes) {
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a', 'PNG 文件头无效');
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

// file 相对主题 shared 或页面切图根目录，source 指向唯一的设计源文件。
function resolveImage(dir, theme, entry) {
    const meta = theme.shared.find(item => item.id === entry.id);
    assert.equal(!!entry.shared, !!meta, entry.id + ' 与共享控件登记冲突');
    const item = meta ? { ...meta, shared: true, uses: entry.uses } : entry;
    assert.match(item.file, /^(?:[a-z-]+\/)?[\w-]+\.png$/);
    if (!meta) assert.match(item.source, /^(?:art|slices\/[a-z-]+)\/[\w-]+\.png$/);
    const source = meta ? path.join(themes, theme.id, 'shared', meta.file)
        : path.join(dir, item.source);
    const { source: unused, ...image } = item;
    return { image, source };
}

function loadPage(themeId, pageId) {
    const theme = readTheme(themeId);
    const page = theme.pages.find(p => p.id === pageId);
    assert(page, '未登记页面 ' + pageId);
    const dir = path.join(themes, themeId, 'pages', pageId);
    const data = read(path.join(dir, 'manifest.json'));
    const sources = new Map();
    const images = data.images.map(entry => {
        const { image, source } = resolveImage(dir, theme, entry);
        assert(!sources.has(image.file), '重复导出路径 ' + image.file);
        assert.deepEqual(pngSize(fs.readFileSync(source)), [image.width, image.height], relative(source));
        sources.set(image.file, source);
        return image;
    });
    return { manifest: { ...data, pages: expandLayouts(data.pages), images }, sources, dir, page, theme };
}

const reviewDir = (theme, page) => path.join(root, 'work', theme, page, 'review');

// 浏览器的抗锯齿可能随机器变化。重绘只写待审目录，采用时读取同一批文件。
function saveReview(themeId, pageId, data, files, accept = false) {
    const theme = readTheme(themeId);
    assert(theme.pages.some(p => p.id === pageId));
    const dir = path.join(themes, themeId, 'pages', pageId);
    const file = path.join(dir, 'manifest.json');
    const original = read(file);
    const previous = new Map(original.images.map(item => [item.id, item]));
    const out = reviewDir(themeId, pageId);
    const changes = [], outputs = new Map();
    const hash = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    const revisions = { base: hash(json(original)), images: {} };
    const images = data.images.map(item => {
        const { id, uses } = item;
        assert.match(item.file, /^(?:[a-z-]+\/)?[\w-]+\.png$/);
        assert(!outputs.has(item.file), '重复导出路径 ' + item.file);
        const shared = theme.shared.find(s => s.id === id);
        const source = previous.get(id)?.source || 'slices/' + item.group + '/' + path.basename(item.file);
        const entry = shared ? { id, shared: true, uses } : { ...item, source };
        const resolved = resolveImage(dir, theme, entry);
        if (shared) {
            for (const key of ['file', 'width', 'height', 'padding', 'nineSlice']) {
                assert.deepEqual(item[key], shared[key], id + ' 的公共规格变化，请先核对 theme.json');
            }
        }
        const bytes = accept ? fs.readFileSync(path.join(out, item.file)) : files.get(item.file);
        assert.deepEqual(pngSize(bytes), [item.width, item.height], id);
        const before = fs.existsSync(resolved.source) ? fs.readFileSync(resolved.source) : null;
        revisions.images[item.file] = [before && hash(before), hash(bytes)];
        outputs.set(item.file, bytes);
        if (!before?.equals(bytes)) {
            assert(!source.startsWith('art/'), '禁止用渲染结果覆盖原画 ' + id);
            changes.push([resolved.source, bytes]);
        }
        return entry;
    });
    const approved = { ...data, images };
    if (original.pages.landscape?.extends === 'portrait') approved.pages = compactLayouts(data.pages);
    revisions.result = hash(json(approved));
    if (!accept) {
        for (const [name, bytes] of outputs) write(path.join(out, name), bytes);
        write(path.join(out, 'manifest.json'), json(data));
        write(path.join(out, 'review.json'), json(revisions));
        require('./export.cjs').preview(data, out, theme.name + ' · 待审');
        console.log('待审', relative(out), '变化的图片', changes.length, '清单变化', revisions.base !== revisions.result);
        for (const [name] of changes) console.log(relative(name));
        return;
    }
    assert.deepEqual(revisions, read(path.join(out, 'review.json')), '待审或定稿内容已变化，请重新生成');
    for (const [target, bytes] of changes) write(target, bytes);
    write(file, json(approved));
    console.log('已刷新', relative(file), '切图', images.length);
}

function catalog() {
    const records = listThemes().map(id => {
        const theme = readTheme(id);
        const shared = theme.shared.map(({ name, file, component }) => ({ name, file, component }));
        const pages = theme.pages.map(page => {
            const { manifest, sources } = loadPage(id, page.id);
            const images = manifest.images.map(item => ({
                name: item.name, file: relative(sources.get(item.file)), shared: !!item.shared,
                width: item.width, height: item.height, component: item.component,
            }));
            return { ...page, images };
        });
        return { id, name: theme.name, pages, shared };
    });
    return '// 离线资源索引。用 npm run catalog 更新。\nconst themes = ' + json(records).trimEnd() + ';\n';
}

// 按需加载客户端的 TypeScript 组表逻辑，让静态预览服务器仍可用 Node.js 20 启动。
function readWishTables() {
    if (!process.features.typescript) throw Error('读取 Oops 祈愿配表需要内置 TypeScript 支持，请使用 Node.js 24');
    return require('../../client/tools/wish-roster').readWishTables();
}

// 复用客户端的时间、消耗、概率与保底判定。奖品只引用皮肤编号，避免重复写入角色资料。
function wishPreviewData(data) {
    const { WishState } = require('../../client/assets/script/game/WishState.ts');
    const state = new WishState({}, data);
    const roster = data.roster.map(({ id, name, title, story, avatar, skins }) => ({
        id, name, title, story, avatar,
        skins: skins.map(({ id, name, avatar, color, stars, motion }) => ({ id, name, avatar, color, stars, motion })),
    }));
    const pools = state.pools.map(({ guaranteed, rates, weightScale, ...pool }) => ({
        ...pool,
        // 预览沿用客户端已校验的整数区间，避免小数权重在边界处选错奖品。
        rates: rates.map(({ character, skin, weight, percent, pityPercent }) =>
            ({ id: character.id + skin.id, weight: Math.round(weight * weightScale), percent, pityPercent })),
    }));
    return { roster, pools };
}

function wishCatalog(data = readWishTables()) {
    return '// 由 Oops 图鉴和奖池配表生成。用 npm run catalog 更新。\nconst offlineWishData = '
        + json(wishPreviewData(data)).trimEnd() + ';\n';
}

const catalogPath = path.join(themes, 'catalog.js');
const wishCatalogPath = path.join(themes, 'moontide/shared/wish/roster.js');
if (require.main === module) {
    const preview = wishCatalog();
    if (process.argv[2] === 'accept') {
        const [, , , theme, page] = process.argv;
        assert.match(theme, slug);
        assert.match(page, slug);
        saveReview(theme, page, read(path.join(reviewDir(theme, page), 'manifest.json')), null, true);
    }
    write(catalogPath, catalog());
    write(wishCatalogPath, preview);
}
module.exports = { loadPage, readTheme, listThemes, saveReview, catalog, catalogPath, readWishTables, wishPreviewData, wishCatalog, wishCatalogPath, root, write, json };

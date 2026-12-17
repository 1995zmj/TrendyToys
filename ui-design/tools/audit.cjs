'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { root, catalog, catalogPath, listThemes, readTheme, loadPage } = require('./theme.cjs');

const text = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
function requireFile(file) {
    assert(fs.existsSync(file) && fs.statSync(file).isFile(), '缺少文件 ' + file);
}

function audit(id) {
    const theme = readTheme(id);
    const dir = path.join(root, 'themes', id);
    const sources = new Set(), hashes = new Map();
    const pageIds = new Set(theme.pages.map(page => page.id));
    const shared = new Map(theme.shared.map(item => [item.id, new Set()]));
    const dirs = fs.readdirSync(path.join(dir, 'pages'), { withFileTypes: true });
    assert.deepEqual(new Set(dirs.filter(d => d.isDirectory()).map(d => d.name)), pageIds, '请核对 ' + id + '/theme.json 页面登记');

    for (const page of theme.pages) {
        const { manifest, sources: files, dir: folder } = loadPage(id, page.id);
        for (const file of ['index.html', 'README.md', page.cover]) requireFile(path.join(folder, file));
        const html = text(path.join(folder, 'index.html'));
        for (const [, url] of html.matchAll(/(?:src|href|srcset)="([^"?#]+)(?:[?#][^"]*)?"/g)) {
            const file = path.resolve(folder, url);
            assert(file.startsWith(dir + path.sep), page.id + ' 引用主题外文件 ' + url);
            requireFile(file);
        }

        const ids = new Set();
        for (const item of manifest.images) {
            assert(!ids.has(item.id) && item.uses?.length, '切图 ID 重复或未使用 ' + item.id);
            ids.add(item.id);
            sources.add(files.get(item.file));
            if (item.shared) shared.get(item.id).add(page.id);
            const grid = item.nineSlice;
            if (grid) {
                const sides = [grid.left, grid.top, grid.right, grid.bottom];
                assert(sides.every(n => Number.isInteger(n) && n >= item.padding) &&
                    grid.left + grid.right < item.width && grid.top + grid.bottom < item.height,
                    '九宫格边距无效 ' + item.file);
            }
        }
        for (const [direction, layout] of Object.entries(manifest.pages)) {
            for (const layer of [...layout.layers, ...(layout.alternates || [])]) {
                if (layer.asset) assert(ids.has(layer.asset), page.id + '/' + direction + ' 缺图 ' + layer.asset);
            }
        }
        console.log(id + '/' + page.id, ids.size + ' 张切图');
    }
    for (const [key, refs] of shared) assert(refs.size >= 2, '共享资源应由至少两个页面引用 ' + key);

    for (const name of fs.readdirSync(dir, { recursive: true })) {
        const file = path.join(dir, name);
        const rel = name.split(path.sep).join('/');
        assert(!/\.(?:zip|rar|7z|bak|tmp)$/i.test(rel) && !/(^|\/)(dist|preview|backups|drafts)\//.test(rel),
            '请把草稿放在 work/，交付产物放在 dist/ ' + rel);
        if (!/\.png$/i.test(rel)) continue;
        assert(sources.has(file) || /^pages\/[^/]+\/art\/[\w-]+\.png$/.test(rel), '未登记的 PNG ' + rel);
        const sha = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
        assert(!hashes.has(sha), '重复原图 ' + rel + ' 与 ' + hashes.get(sha));
        hashes.set(sha, rel);
    }
    console.log(theme.name, '独立切图', sources.size, '共享', shared.size, '含原画共', hashes.size, '张 PNG');
}

const themes = listThemes();
assert(themes.length, '未登记主题');
for (const id of themes) audit(id);
assert(text(catalogPath) === catalog(), '离线索引已过期，请在 ui-design 运行 npm run catalog');
console.log('资源引用、尺寸、重复文件和离线索引检查通过。');

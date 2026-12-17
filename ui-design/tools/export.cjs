'use strict';

// 按主题交付。页面清单、图集和组装预览共用一套相对路径，支持离线打开。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { listThemes, readTheme, loadPage, root, write, json } = require('./theme.cjs');
const { drawNineSlice } = require('./nine-slice.cjs');
const gallery = require('./gallery.cjs');
const rebuild = require('./rebuild.cjs');

function exportTheme(id) {
    const theme = readTheme(id);
    const target = path.join(root, 'dist', id);
    const exported = new Map();
    for (const page of theme.pages) {
        const { manifest, sources, dir } = loadPage(id, page.id);
        const out = path.join(target, 'pages', page.id);
        const links = new Map();
        const images = manifest.images.map(item => {
            const file = (item.shared ? '../../shared/' : 'slices/') + item.file;
            const source = sources.get(item.file);
            const dest = path.resolve(out, file);
            if (exported.has(dest)) {
                assert.equal(exported.get(dest), source, '不同切图写入同一路径 ' + dest);
            } else {
                write(dest, fs.readFileSync(source));
                exported.set(dest, source);
            }
            links.set(item.file, file);
            return { ...item, file };
        });
        const data = { ...manifest, images };
        if (manifest.backgrounds) {
            data.backgrounds = Object.fromEntries(Object.entries(manifest.backgrounds).map(([key, file]) => {
                assert(links.has(file), '未登记的背景图 ' + file);
                return [key, links.get(file)];
            }));
        }
        write(path.join(out, 'manifest.json'), json(data));
        const doc = path.join(dir, 'slices.md');
        if (fs.existsSync(doc)) write(path.join(out, 'README.md'), fs.readFileSync(doc));
        preview(data, out, theme.name + ' · ' + page.name);
        const shared = images.filter(image => image.shared).length;
        console.log(page.name, '专属', images.length - shared, '共享', shared, out);
    }
    // 只检查导出切图，不删除用户保留的文件或截图。
    for (const name of fs.readdirSync(target, { recursive: true })) {
        const rel = name.split(path.sep).join('/');
        if (/^(shared\/|pages\/[^/]+\/slices\/).*\.png$/i.test(rel)) {
            assert(exported.has(path.join(target, name)), '交付目录存在清单外切图，请核对并移走 ' + rel);
        }
    }
    assert.equal(exported.size, new Set(exported.values()).size, '同一张源图出现多个交付副本');
    console.log(theme.name, '合计', exported.size, '张切图');
}

function preview(manifest, out, name) {
    const pages = {};
    for (const [key, layout] of Object.entries(manifest.pages)) {
        const hidden = new Set(layout.buttons.filter(b => b.active === false).map(b => b.id));
        pages[key] = { ...layout, layers: layout.layers.filter(l => !hidden.has(l.id.split('.')[0])) };
    }
    write(path.join(out, 'index.html'), gallery(manifest, drawNineSlice, name));
    write(path.join(out, 'rebuild.html'), rebuild({ ...manifest, pages }, drawNineSlice, name));
}

if (require.main === module) for (const id of listThemes()) exportTheme(id);
module.exports = { preview };

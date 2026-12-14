'use strict';
// 默认检查随技能一起分发的设计目录，也可以显式传入另一份设计目录。
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '../../../..');
const out = path.join(root, 'assets', 'slices');

function pngs(dir, prefix = '') {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes:true }).flatMap(entry => {
        const key = prefix + entry.name;
        if (entry.isDirectory()) return pngs(path.join(dir, entry.name), key + '/');
        return entry.isFile() && /\.png$/i.test(key) ? [key] : [];
    });
}

async function audit() {
    const { readDesign, pages } = require(path.join(root, 'editor/design.js'));
    const { buildSlices } = require(path.join(root, 'ui-export/slices.js'));
    const design = readDesign();
    const files = await buildSlices(design);
    const { images, backgrounds } = JSON.parse(files.get('manifest.json'));
    const errors = [];
    const missing = [], changed = [];
    for (const [key, data] of files) {
        const file = path.resolve(out, key);
        if (!file.startsWith(out + path.sep)) throw new Error('切图路径越界 ' + key);
        if (!fs.existsSync(file)) missing.push(key);
        else if (!fs.readFileSync(file).equals(data)) changed.push(key);
    }
    for (const [key,value] of Object.entries(design.layout)) {
        if (!pages.includes(key) && Array.isArray(value) && value.some(d => d?.id && 'w' in d && 'h' in d))
            errors.push('发现未登记的图层数组 ' + key);
    }
    const refs = new Map();
    function count(page, layer, kind, delta) {
        const key = JSON.stringify([page,layer,kind]);
        refs.set(key,(refs.get(key) || 0) + delta);
    }
    for (const page of pages) {
        if (!backgrounds[page] || !fs.existsSync(path.resolve(out, backgrounds[page])))
            errors.push('缺少背景或背景映射 ' + page);
        function visit(d) {
            if (d.icon) count(page,d.id,'icon',1);
            if (d.fill || d.stitch) count(page,d.id,'panel',1);
            d.children?.forEach(visit);
        }
        design.layout[page].forEach(visit);
    }
    const gallery = files.get('index.html').toString('utf8');
    for (const item of images) {
        if (!files.has(item.file) || !gallery.includes('href="' + item.file + '"'))
            errors.push('缺少图片或预览链接 ' + item.file);
        for (const use of item.uses) count(use.page,use.layer,item.padding ? 'panel' : 'icon',-1);
    }
    for (const [key,diff] of refs) if (diff) errors.push('图层引用数量不符 ' + key);
    console.log(JSON.stringify({
        pages, images:images.length, references:images.reduce((n,i) => n+i.uses.length,0),
        common:images.filter(i => i.file.startsWith('common/')).length,
        nineSlice:images.filter(i => i.nineSlice).length,
        missing, changed, errors,
        unreferenced:images.filter(i => !i.uses.length).map(i => i.file),
        extraPng:pngs(out).filter(name => !files.has(name)).sort(),
    },null,2));
    if (errors.length || missing.length || changed.length) process.exitCode = 1;
}
audit().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});

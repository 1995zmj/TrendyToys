'use strict';

const { element, pictureFactory, text, savePrefab } = require('./moontide-prefab');
const { adaptiveLayout } = require('./adaptive-layout');
const { importHotUpdate } = require('./import-moontide-hotupdate');
const { loadPage } = require('../../ui-design/tools/theme.cjs');

function buildDirection(layout, picture, promptShade) {
    const { width, height, groups, layers } = layout;
    const page = element('Layout', width, height);
    const nodes = new Map([['', { item: page, cx: width / 2, cy: height / 2 }]]);
    const rects = new Map(groups.map(rect => [rect.id, rect]));
    function build(rect) {
        const { id, asset, style } = rect;
        if (nodes.has(id)) return nodes.get(id);
        const split = id.lastIndexOf('.');
        const parentPath = split < 0 ? '' : id.slice(0, split);
        const parent = nodes.get(parentPath) || build(rects.get(parentPath));
        const name = id.slice(split + 1);
        let { width: w, height: h } = rect;
        let cx = rect.x + w / 2, cy = rect.y + h / 2;
        // 设计图展示下载样例，首帧先隐藏没有真实数值的进度和下载信息。
        if (name === 'barFill') { w = parent.item.width; cx = parent.cx; }
        if (name === 'progressPin') cx = parent.cx - parent.item.width / 2;
        const x = cx - parent.cx, y = parent.cy - cy;
        let item;
        if (asset) {
            const alpha = Math.round((style?.opacity ?? 1) * 255).toString(16).padStart(2, '0');
            item = picture(name, asset, w, h, x, y, '#ffffff' + alpha);
        } else if (style) {
            const value = { percent: '', hint: '', confirmDesc: '', status: '正在检查更新…' }[name] ?? rect.text;
            item = text(name, value, w, h, x, y, parseFloat(style.fontSize), style.color, style);
            const label = item.components[1];
            label._horizontalAlign = { left: 0, center: 1, right: 2 }[style.textAlign];
            label._enableWrapText = name.endsWith('Desc');
        } else {
            item = element(name, w, h, x, y);
        }
        item.active = !['confirmCard','retryCard','promptShade','barFill','percent'].includes(name);
        parent.item.children.push(item);
        const record = { item, cx, cy };
        nodes.set(id, record);
        return record;
    }
    for (const layer of layers) {
        build(layer);
        // 竖屏稿没有弹窗遮罩。保留同一隐藏节点，由下载、确认和重试状态共同决定显隐。
        if (layer.id === 'shade' && promptShade) build({ ...promptShade, x: 0, y: 0, width, height });
    }
    return page;
}

async function main() {
    const design = loadPage('moontide', 'hotupdate');
    const frames = await importHotUpdate(design);
    const { images, pages } = design.manifest;
    const picture = pictureFactory(new Map(images.map(image => [image.id, image])), frames);
    const root = element('hotupdate', pages.portrait.width, pages.portrait.height);
    const promptShade = pages.landscape.layers.find(layer => layer.id === 'promptShade');
    const portrait = buildDirection(pages.portrait, picture, promptShade);
    const landscape = buildDirection(pages.landscape, picture);
    root.children = [adaptiveLayout(portrait, landscape)];
    savePrefab(root);
}

main().catch(error => { console.error(error); process.exitCode = 1; });

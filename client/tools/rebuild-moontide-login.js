'use strict';

const { element, pictureFactory, text, savePrefab } = require('./moontide-prefab');
const { adaptiveLayout } = require('./adaptive-layout');
const { importImages } = require('./import-moontide-images');
const { loadPage } = require('../../ui-design/tools/theme.cjs');

const design = loadPage('moontide', 'login');
const { images, pages } = design.manifest;
const assets = new Map(images.map(image => [image.id, image]));
const frames = importImages(design, 'login');
const picture = pictureFactory(assets, frames);

function page(name, { width, height, buttons, layers }) {
    const page = element(name, width, height);
    const hud = element('HUD', width, height);
    const restore = element('Restore', width, height);
    restore.active = false;
    const groups = new Map();
    const cx = rect => rect.x + rect.width / 2;
    const cy = rect => rect.y + rect.height / 2;
    for (const rect of buttons) {
        const group = element(rect.id, rect.width, rect.height, cx(rect) - width / 2, height / 2 - cy(rect));
        group.active = rect.active !== false;
        groups.set(rect.id, { group, rect });
    }
    for (const layer of layers) {
        const [id, child] = layer.id.split('.');
        const parent = child ? groups.get(id) : null;
        if (child && !parent) throw Error('找不到按钮 ' + id);
        if (parent && !parent.group.children.length) hud.children.push(parent.group);
        const target = parent ? parent.group : id === 'Background' ? page : hud;
        const x = cx(layer) - (parent ? cx(parent.rect) : width / 2);
        const y = (parent ? cy(parent.rect) : height / 2) - cy(layer);
        const { width: w, height: h, style } = layer;
        if (layer.asset) {
            target.children.push(picture(child || id, layer.asset, w, h, x, y, layer.tint));
        } else {
            const entry = text(child || id, layer.text, w, h, x, y, parseFloat(style.fontSize), style.color, style);
            if (style.textAlign === 'left') entry.components[1]._horizontalAlign = 0;
            target.children.push(entry);
        }
    }
    page.children.push(hud, restore);
    return page;
}

const root = element('login', pages.portrait.width, pages.portrait.height);
root.children = [adaptiveLayout(page('portrait', pages.portrait), page('landscape', pages.landscape))];
savePrefab(root);

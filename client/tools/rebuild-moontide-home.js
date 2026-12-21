'use strict';

// 根据月潮星愿的切图清单重建大厅，保留正式页面的 UUID 和根节点标识。
const { element, pictureFactory, text, savePrefab } = require('./moontide-prefab');
const { adaptiveLayout } = require('./adaptive-layout');
const { importImages } = require('./import-moontide-images');
const { loadPage } = require('../../ui-design/tools/theme.cjs');
const { buildCommonDialog } = require('./rebuild-moontide-dialog');
const design = loadPage('moontide', 'home');
const { manifest } = design;
const frames = importImages(design);
const assets = new Map(manifest.images.map(a => [a.id, a]));

const picture = pictureFactory(assets, frames);
const balances = new Set(['energy.label1', 'coin.label1', 'gem.label1', 'pack.label1']);

function page(name, design) {
    const { width, height, buttons, layers, alternates } = design;
    const root = element(name, width, height);
    const hud = element('HUD', width, height);
    const restore = element('Restore', width, height);
    restore.active = false;
    root.children.push(picture('Background', layers[0].asset, width, height), hud, restore);
    const centerX = r => r.x + r.width / 2;
    const centerY = r => r.y + r.height / 2;
    const groups = new Map();
    for (const rect of buttons) {
        const group = element(rect.id, rect.width, rect.height, centerX(rect)-width/2, height/2-centerY(rect));
        groups.set(rect.id, { group, rect });
    }
    for (const layer of layers.slice(1)) {
        const [prefix, key] = layer.id.split('.');
        if (prefix === 'vignette' || prefix === 'footer') {
            hud.children.push(picture(prefix, layer.asset, layer.width, layer.height,
                centerX(layer)-width/2, height/2-centerY(layer)));
            continue;
        }
        const id = prefix === 'player' ? 'profile' :
            /^page\d+$/.test(key) ? 'promo-page-' + key.slice(4) : prefix;
        const {group, rect} = groups.get(id);
        const x = centerX(layer)-centerX(rect), y = centerY(rect)-centerY(layer);
        if (layer.asset) {
            if (layer.id === 'promo.art') {
                alternates.forEach((item, index) => {
                    const banner = picture('art'+index, item.asset, layer.width, layer.height, x, y);
                    banner.active = index === 0;
                    group.children.push(banner);
                });
            } else {
                const image = picture(key, layer.asset, layer.width, layer.height, x, y);
                if (layer.id === 'player.progress' || layer.id === 'player.track') image.active = false;
                group.children.push(image);
            }
        } else {
            const style = layer.style;
            const ink = '#' + style.color.match(/\d+/g).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
            const size = parseFloat(style.fontSize);
            const left = layer.id === 'profile.label1';
            const w = left ? rect.width-(layer.x-rect.x) : layer.width + 6;
            const value = balances.has(layer.id) ? '—' : layer.text.trim();
            const entry = text(key, value, w, Math.max(layer.height, size*1.4),
                left ? x+(w-layer.width)/2 : x, y, size, ink, style);
            if (left) entry.components[1]._horizontalAlign = 0;
            group.children.push(entry);
            if (layer.id === 'profile.label2') {
                // 账号类型右侧使用原经验条区域，积分和昵称都限制在头像按钮内。
                const start = x + w / 2 + 12;
                const available = rect.width / 2 - start;
                const points = text('points', '积分 —', available, 60,
                    start + available / 2, y, size, ink, style);
                points.components[1]._horizontalAlign = 0;
                group.children.push(points);
            }
        }
    }
    for (const {group} of groups.values()) hud.children.push(group);
    return root;
}

// 六宫格入口属于大厅，运行时放入公共弹窗的内容区。
function moreMenu() {
    const menu = element('MoreMenu',558,246);
    menu.active = false;
    ['chat','heart','doll','trophy','event','book'].forEach((key,i)=>{
        const button = element(key,166,100,(i%3-1)*184,57-Math.floor(i/3)*114);
        button.children.push(picture('base','secondary',166,100), picture('icon',key,42,42,0,17),
            text('caption',assets.get(key).name,150,38,0,-24,22,'#ffffff'));
        menu.children.push(button);
    });
    return menu;
}

const root = element('home',750,1334);
root.children = [adaptiveLayout(page('portrait', manifest.pages.portrait),
    page('landscape', manifest.pages.landscape)), moreMenu()];
buildCommonDialog(picture);
savePrefab(root);

'use strict';

// 根据月潮星愿的切图清单重建大厅，保留正式页面的 UUID 和根节点标识。
const { element, pictureFactory, text, savePrefab } = require('./moontide-prefab');
const { importImages } = require('./import-moontide-images');
const { loadPage } = require('../../ui-design/tools/theme.cjs');
const design = loadPage('moontide', 'home');
const { manifest } = design;
const frames = importImages(design);
const assets = new Map(manifest.images.map(a => [a.id, a]));

const picture = pictureFactory(assets, frames);

function page(name, design) {
    const { width, height, buttons, layers, alternates } = design;
    const root = element(name, width, height);
    root.active = name === 'portrait';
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
                group.children.push(picture(key, layer.asset, layer.width, layer.height, x, y));
            }
        } else {
            const style = layer.style;
            const ink = '#' + style.color.match(/\d+/g).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
            const size = parseFloat(style.fontSize);
            const left = layer.id === 'profile.label1';
            const w = left ? rect.width-(layer.x-rect.x) : layer.width + 6;
            const entry = text(key, layer.text.trim(), w, Math.max(layer.height, size*1.4),
                left ? x+(w-layer.width)/2 : x, y, size, ink, style);
            if (left) entry.components[1]._horizontalAlign = 0;
            group.children.push(entry);
        }
    }
    for (const {group} of groups.values()) hud.children.push(group);
    return root;
}

function dialog() {
    const modal = element('Dialog', 620, 394);
    modal.active = false;
    modal.children.push(
        picture('shade','scrim',2400,2400),
        picture('panel','panel',620,394),
        picture('line','title-line',370,1,0,86),
        text('title','当前账号',450,62,0,131,36,'#ffe3a6'),
        text('body','星海旅人',540,132,0,6,27,'#edf6ff',{fontWeight:400}),
        picture('close','close',62,62,264,146)
    );
    for (const [key, caption, x, ink] of [
        ['primary','返回大厅',-128,'#0c2040'],['secondary','退出登录',128,'#ffffff'],
    ]) {
        const action = element(key,224,74,x,-115);
        action.children.push(picture('base',key,224,74),text('caption',caption,206,56,0,0,28,ink));
        modal.children.push(action);
    }
    const menu = element('menu',558,246,0,-50);
    menu.active = false;
    ['chat','heart','doll','trophy','event','book'].forEach((key,i)=>{
        const button = element(key,166,100,(i%3-1)*184,57-Math.floor(i/3)*114);
        button.children.push(picture('base','secondary',166,100), picture('icon',key,42,42,0,17),
            text('caption',assets.get(key).name,150,38,0,-24,22,'#ffffff'));
        menu.children.push(button);
    });
    modal.children.push(menu);
    return modal;
}

const root = element('home',750,1334);
root.children = [page('portrait',manifest.pages.portrait),page('landscape',manifest.pages.landscape),dialog()];
savePrefab(root);

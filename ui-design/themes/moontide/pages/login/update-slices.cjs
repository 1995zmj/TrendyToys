'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const layouts = require('./layout');
const { saveReview, readTheme } = require('../../../../tools/theme.cjs');
const { shared } = readTheme('moontide');
const ink = '#0c2040';

// 用同一份图层坐标输出离线拆图预览和 Cocos 节点。位置以画布左上角为原点。
function page(direction, d) {
    const { width, height, center, titleY, titleWidth, loginY, buttonWidth: w, buttonHeight: h,
        font, noteSize, eyeInset, versionInset } = d;
    const buttons = [], layers = [];
    const rect = (id, x, y, width, height) => ({ id, x: x - width / 2, y: y - height / 2, width, height });
    function image(id, asset, x, y, w, h, tint) {
        const layer = { ...rect(id, x, y, w, h), asset };
        if (tint) {
            layer.tint = tint;
            layer.style = { filter: 'brightness(0) saturate(100%) invert(10%) sepia(26%) saturate(2124%) hue-rotate(180deg)' };
        }
        layers.push(layer);
    }
    function label(id, text, x, y, w, h, size, color, spacing) {
        const style = { color, fontFamily: 'Arial, sans-serif', fontSize: size + 'px', fontWeight: 600,
            lineHeight: h + 'px', letterSpacing: spacing + 'px', textAlign: id === 'version' ? 'left' : 'center' };
        if (id === 'note') style.textShadow = '0 1px 3px #020617cc';
        layers.push({ ...rect(id, x, y, w, h), text, style });
    }

    image('Background', direction, width / 2, height / 2, width, height);
    label('version', 'Ver. 0.1.0', versionInset + 90, eyeInset, 180, 30, 21, '#c9d8f3', 1);
    buttons.push(rect('eye', width - eyeInset, eyeInset, 64, 64));
    image('eye.base', 'round', width - eyeInset, eyeInset, 64, 64);
    image('eye.icon', 'eye', width - eyeInset, eyeInset, 36, 36);
    image('brand', 'title', center, titleY, titleWidth, titleWidth / 3);
    for (const id of ['wechat', 'guest']) {
        const guest = id === 'guest';
        const y = loginY - (guest ? 0 : 56);
        buttons.push({ ...rect(id, center, y, w, h), active: guest });
        image(id + '.base', 'enter', center, y, w, h);
        if (guest) image('guest.bunny', 'doll', center - 2 * (font + 3) - 9, y, 40, 40, ink);
        label(id + '.Text', guest ? '游客登录' : '微信一键登录', center + (guest ? 29 : 0), y,
            w - 150, h - 20, font, ink, 3);
        image(id + '.arrow', 'arrows', center + w / 2 - 54, y, 40, 28);
    }
    label('note', '游客登录凭证仅保存在当前设备', center, loginY + 94, 560, 42, noteSize, '#e0eaff', 1);
    return { width, height, buttons, layers };
}

function updateLoginSlices() {
    const pages = Object.fromEntries(Object.entries(layouts).map(([id, design]) => [id, page(id, design)]));
    const images = [
        { id: 'portrait', file: 'login-portrait.png', name: '汐月 · 竖屏原画', group: 'art' },
        { id: 'landscape', file: 'login-landscape.png', name: '汐月 · 横屏原画', group: 'art' },
        { id: 'title', file: 'title.png', name: '潮玩造物屋 · 透明标题', group: 'decoration', mipmaps: true },
    ];
    const used = new Set(Object.values(pages).flatMap(p => p.layers.map(l => l.asset)).filter(Boolean));
    const files = new Map();
    for (const item of shared) {
        if (!used.has(item.id)) continue;
        images.push({ ...item, shared: true, name: item.id === 'enter' ? '登录按钮底图' : item.name });
    }
    assert.deepEqual(new Set(images.map(i => i.id)), used);
    for (const item of images) {
        const source = item.shared ? path.join(__dirname, '../../shared', item.file)
            : path.join(__dirname, 'art', item.id + '.png');
        const bytes = fs.readFileSync(source);
        assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a', item.file);
        const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
        if (item.shared) assert.deepEqual([width, height], [item.width, item.height], item.file);
        Object.assign(item, { width, height, padding: item.padding || 0, uses: [] });
        for (const [page, { layers }] of Object.entries(pages)) {
            for (const layer of layers.filter(layer => layer.asset === item.id)) {
                item.uses.push({ page, layer: layer.id, width: layer.width, height: layer.height });
            }
        }
        files.set(item.file, bytes);
    }

    saveReview('moontide', 'login', { images, pages }, files);
}

updateLoginSlices();

'use strict';

// 图层按绘制顺序排列。坐标相对设计画布左上角，分组名同时作为 Cocos 节点路径。
function updateLayout(portrait) {
    const width = portrait ? 750 : 1920, height = portrait ? 1334 : 1080;
    const mid = width / 2, column = portrait ? mid : 456;
    const layers = [], groups = [];
    const rect = (id, cx, cy, w, h) => ({ id, x: cx - w / 2, y: cy - h / 2, width: w, height: h });
    const group = (...args) => groups.push(rect(...args));
    const image = (id, asset, ...args) => layers.push({ ...rect(id, ...args), asset });
    function text(id, value, cx, cy, w, h, size, color, align = 'center', weight = 600) {
        const style = { textAlign: align, color, fontSize: size + 'px', lineHeight: h + 'px',
            fontFamily: 'Arial, "Microsoft YaHei", sans-serif', fontWeight: weight };
        if (color !== '#0c2040') style.textShadow = '0 2px 6px #030920';
        layers.push({ ...rect(id, cx, cy, w, h), text: value, style });
    }

    image('Background', portrait ? 'shore-tall' : 'shore-wide', mid, height / 2, width, height);
    // 星光跟随插画等比裁切，与进度条共用贴图。
    const glow = portrait ? 156 : 220;
    layers.push({ ...rect('Background.wishGlow', portrait ? 217 : 1046, portrait ? 575 : 390, glow, glow),
        asset: 'spark', style: { opacity: 0.44 } });
    image('shade', 'shade', mid, height / 2, width, height);
    if (!portrait) image('promptShade', 'veil', mid, height / 2, width, height);
    const logo = portrait ? 530 : 646;
    image('brand', 'logotype', column, portrait ? 197 : 286, logo, logo / 3);
    text('version', 'Ver. 0.1.0', portrait ? 121 : 138, portrait ? 48 : 60, 180, 32, 21, '#c5d6ee', 'left', 500);

    const barY = portrait ? 1176 : 950, barW = portrait ? 604 : 1432;
    const start = mid - barW / 2, progress = 0.68;
    group('downloadCard', mid, barY, barW, 176);
    text('downloadCard.status', '正在加载界面资源…', mid - 68, barY - 46, barW - 136, 44, 27, '#f0f7ff', 'left');
    text('downloadCard.percent', '68%', mid + barW / 2 - 65, barY - 46, 130, 44, 32, '#ffe1a2', 'right');
    image('downloadCard.barBg', 'rail', mid, barY, barW, 8);
    image('downloadCard.barBg.barFill', 'stream', start + barW * progress / 2, barY, barW * progress, 8);
    image('downloadCard.barBg.progressPin', 'spark', start + barW * progress, barY, 68, 68);
    text('downloadCard.hint', '更新期间请保持网络连接', mid, barY + 57, barW, 36, 22, '#c7d8ef', 'center', 400);

    const titleY = portrait ? 1020 : 503, btnY = portrait ? 1190 : 698;
    const w = portrait ? 430 : 404, h = 88;
    for (const offer of [true, false]) {
        const card = offer ? 'confirmCard' : 'retryCard';
        const btn = card + (offer ? '.updateBtn' : '.retryBtn');
        group(card, column, btnY - 84, 680, 320);
        group(btn, column, btnY, w, h);
        image(card + '.ornament', 'flourish', column, titleY, 426, 30);
        text(card + '.title', offer ? '发现新资源' : '加载失败', column, titleY, 256, 56, 38, '#fff1cc');
        text(card + (offer ? '.confirmDesc' : '.retryDesc'),
            offer ? '本次更新需要下载约 18.6 MB 资源' : '资源更新失败，请检查网络后重试',
            column, titleY + (portrait ? 64 : 76), 642, 80, 27, '#f0f6ff', 'center', 500);
        image(btn + '.base', 'enter', column, btnY, w, h);
        image(btn + '.arrow', 'arrows', column + w / 2 - 49, btnY, 38, 26.6);
        text(btn + '.Text', offer ? '立即更新' : '重新加载', column, btnY, w - 120, 52, 34, '#0c2040');
    }
    return { width, height, groups, buttons: [], layers, progress, states: {
        download: ['downloadCard'], confirm: ['promptShade','confirmCard'], retry: ['promptShade','retryCard']
    } };
}
if (typeof module !== 'undefined') module.exports = updateLayout;

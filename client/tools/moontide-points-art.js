'use strict';

// 仅导出时栅格化矢量底图，余额、时间和明细始终由独立的 Cocos Label 显示。
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('../../ui-design/node_modules/sharp');
const { imageMeta, meta } = require('./ui-meta');

function svg(width, height, body) {
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
        viewBox="0 0 ${width} ${height}">${body}</svg>`);
}

const star = 'M0 -10 Q1 -1 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -1 0 -10Z';
function spark(x, y, scale, color = '#fff3cb') {
    return `<path transform="translate(${x} ${y}) scale(${scale})" d="${star}" fill="${color}"/>`;
}

// 与大厅的月潮主题共用夜蓝、星金和冰蓝，横屏把星章移至竖卡上半部。
function card(w, h, x, y, scale) {
    const stars = Array.from({ length: 87 }, (_, i) => {
        const u = (i * 137.79 + i * i * 1.37) % w, v = (i * i * 0.59 + 31 * i) % h;
        return `<circle cx="${u}" cy="${v}" r="${i % 3 === 0 ? 1.6 : 0.85}" opacity="${0.16 + i % 5 / 10}" fill="white"/>`;
    }).join('');
    const waves = Array.from({ length: 7 }, (_, i) =>
        `<path d="M-10 ${h - 35 + i * 7} Q${w * .35} ${h + 48} ${w} ${h - 92 + i * 14}"
        fill="none" stroke="#9fdcff" stroke-opacity=".17"/>`).join('');
    return svg(w, h, `
    <defs>
      <linearGradient id="sky" x2="1" y2=".6"><stop stop-color="#192f58"/><stop offset=".6" stop-color="#2c5289"/>
        <stop offset="1" stop-color="#353575"/></linearGradient>
      <radialGradient id="light"><stop stop-color="#a5dfff" stop-opacity=".65"/><stop offset="1" stop-color="#668dff" stop-opacity="0"/></radialGradient>
      <linearGradient id="metal" x2=".4" y2="1"><stop stop-color="#fffbd9"/><stop offset=".45" stop-color="#f7c475"/>
        <stop offset=".7" stop-color="#d99451"/><stop offset="1" stop-color="#ffe49f"/></linearGradient>
      <linearGradient id="face" x2=".25" y2="1"><stop stop-color="#ffe9a5"/><stop offset="1" stop-color="#f7ae49"/></linearGradient>
      <clipPath id="edge"><rect width="${w}" height="${h}" rx="25"/></clipPath>
    </defs>
    <g clip-path="url(#edge)">
      <rect width="100%" height="100%" fill="url(#sky)"/>${stars}${waves}
      <g transform="translate(${x} ${y}) scale(${scale})">
        <circle r="178" fill="url(#light)"/>
        <g stroke="#cbe5ff" fill="none" opacity=".42">
          <circle r="84"/><circle r="94" stroke-dasharray="2 8"/><circle r="118" opacity=".52"/>
          <ellipse rx="125" ry="32" transform="rotate(-22)" stroke-width="2"/>
        </g>
        <g transform="rotate(13)">
          <circle cy="6" r="63" fill="#986036"/>
          <circle r="63" fill="url(#metal)" stroke="#fff4c7" stroke-width="2"/>
          <circle r="53" fill="url(#face)" stroke="#c78637" stroke-width="3"/>
          <circle r="49" fill="none" stroke="#fff7cf" stroke-width="2"/>
          <path d="M0 -43 L12 -11 L37 0 L12 11 L0 43 L-12 11 L-37 0 L-12 -11Z" fill="#fffbd9" stroke="#df9638" stroke-width="2"/>
          <path d="M0 -42 L0 0 L12 -11Z M0 0 L36 0 L12 11Z M0 0 L0 42 L-12 11Z M0 0 L-36 0 L-12 -11Z" fill="#f1b04e"/>
          ${spark(-24,-22,.7,'#fff')}${spark(24,22,.7,'#fff')}
        </g>
        <path d="M-116 42 C-115 97 131 -4 116 -49" fill="none" stroke="#ffecb2" stroke-width="3"/>
        ${spark(-83,-37,1.35)}${spark(80,-58,.85)}${spark(83,36,1.6)}${spark(-66,70,.8)}
      </g>
    </g>
    <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="24" fill="none" stroke="#b9dcff" stroke-opacity=".42" stroke-width="2"/>`);
}

function sign(credit) {
    const color = credit ? '#77efd2' : '#ffad98';
    return svg(72, 72, `<circle cx="36" cy="36" r="35" fill="${color}" fill-opacity=".115"/>
        <path d="M22 36H50 ${credit ? 'M36 22V50' : ''}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`);
}

function exportArt(dir) {
    return saveImages(dir, 'points', {
        wide: card(620, 208, 488, 103, .94),
        tall: card(452, 542, 226, 178, 1.5),
        credit: sign(true), debit: sign(false),
        refresh: svg(48, 48, '<path d="M39 18A16 16 0 1 0 40 29M39 7V19H27" fill="none" stroke="#9bdcff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'),
        accent: svg(132, 40, '<path d="M0 20H89" stroke="#ffe3a6" stroke-opacity=".54" stroke-width="2"/>' + spark(108, 20, 1.5, '#ffe3a6')),
    });
}

// 底板上的星光和物品图分开导出，光晕可根据物品类型单独着色。
function exportExchangeArt(dir) {
    const stars = Array.from({ length: 42 }, (_, i) =>
        `<circle cx="${10 + (i * 71.4) % 320}" cy="${13 + i * i * 1.67 % 136}" r="${.45 + i % 3 * .32}"
            opacity="${.18 + i % 5 / 11}" fill="#d8ecff"/>`).join('');
    return saveImages(dir, 'exchange', {
        ...require('./exchange-resource-art'),
        ...require('./exchange-bunny-art'),
        plate: svg(340, 264, `
            <defs>
              <linearGradient id="sky" x2="0" y2="1">
                <stop stop-color="#293d69"/><stop offset=".63" stop-color="#1a2d51"/>
                <stop offset="1" stop-color="#162744"/>
              </linearGradient>
              <linearGradient id="rim" x2="0" y2="1">
                <stop stop-color="#7899cb"/><stop offset=".6" stop-color="#3f5a86"/>
                <stop offset="1" stop-color="#334b71"/>
              </linearGradient>
            </defs>
            <rect x="1" y="1" width="338" height="262" rx="21" fill="url(#sky)" stroke="url(#rim)" stroke-width="1.6"/>
            ${stars}
            <path d="M21 181H319" stroke="#a0c5ff" opacity=".16"/>`),
        halo: svg(320, 192, `
            <defs><radialGradient id="glow">
              <stop stop-color="white" stop-opacity=".62"/><stop offset=".58" stop-color="white" stop-opacity=".18"/>
              <stop offset="1" stop-color="white" stop-opacity="0"/>
            </radialGradient></defs>
            <ellipse cx="160" cy="96" rx="160" ry="96" fill="url(#glow)"/>
            <g fill="none" stroke="white" opacity=".34" transform="translate(160 98) rotate(-14)">
              <ellipse rx="111" ry="33"/><ellipse rx="128" ry="40" stroke-dasharray="2 8"/>
            </g>
            ${spark(49,111,.85,'white')}${spark(257,103,.67,'white')}${spark(85,59,.5,'white')}`),
        tag: svg(88, 34, '<rect x="1" y="1" width="86" height="32" rx="16" fill="#0d1c38" fill-opacity=".8"/>'),
        more: svg(116, 54, '<rect x="1" y="1" width="114" height="52" rx="16" fill="#294971" stroke="#5685b3" stroke-width="1.5"/>'),
    });
}

async function saveImages(dir, page, images) {
    fs.mkdirSync(dir, { recursive: true });
    const write = (file, data) => {
        const bytes = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data, null, 2) + '\n');
        if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) fs.writeFileSync(file, bytes);
    };
    if (!fs.existsSync(dir + '.meta')) write(dir + '.meta', meta(page, 'directory', '1.2.0'));
    for (const [id, source] of Object.entries(images)) {
        const png = await sharp(source).png().toBuffer();
        const file = path.join(dir, id + '.png');
        write(file, png);
        write(file + '.meta', imageMeta(page + '/' + id + '.png', png));
    }
    return Object.keys(images);
}

module.exports = { exportArt, exportExchangeArt };

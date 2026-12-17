'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { readTheme, saveReview } = require('../../../../tools/theme.cjs');
const layout = require('./layout.js');
const runtime = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const sharp = require(require.resolve('sharp', { paths: [__dirname, runtime] }));

// 生成独立的透明控件，状态文字、百分比和按钮文案使用运行时标签。
function vector(w, h, content) {
    return sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
        '" viewBox="0 0 ' + w + ' ' + h + '">' + content + '</svg>')).png().toBuffer();
}
const star = '<path d="M0 -20 L4 -4 L20 0 L4 4 L0 20 L-4 4 L-20 0 L-4 -4Z"/>';
const gradient = (vertical, stops) => '<defs><linearGradient id="g" x2="' + (vertical ? '0' : '1') +
    '" y2="' + (vertical ? '1' : '0') + '">' + stops.map(([at, color, a=1]) =>
    '<stop offset="' + at + '" stop-color="' + color + '" stop-opacity="' + a + '"/>').join('') +
    '</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>';

async function build() {
    const pages = { portrait: layout(true), landscape: layout(false) };
    const images = [], files = new Map();
    function add(id, name, group, file, data, options = {}) {
        const uses = [];
        for (const [page, design] of Object.entries(pages)) {
            for (const layer of design.layers.filter(l => l.asset === id)) {
                uses.push({ page, layer: layer.id, width: layer.width, height: layer.height });
            }
        }
        images.push({ id, name, group, file, width: data.readUInt32BE(16), height: data.readUInt32BE(20),
            padding: 0, ...options, uses });
        files.set(file, data);
    }
    for (const [id, direction, name] of [['shore-tall','portrait','竖屏星海'],['shore-wide','landscape','横屏星海']]) {
        const file = 'art/' + direction + '.png';
        add(id, name, 'art', file, fs.readFileSync(path.join(__dirname, file)));
    }
    // 用登录标题母稿生成有调色板的首包纹理，避免把大尺寸透明母稿打进首包。
    const title = await sharp(path.join(__dirname, '../login/art/title.png')).resize(756,252)
        .png({ palette:true, colours:256, dither:0, effort:8 }).toBuffer();
    add('logotype', '潮玩造物屋 · 启动标志', 'decoration', 'decoration/brand.png', title, { mipmaps:true });
    add('shade', '底部夜色', 'overlay', 'overlay/shade.png', await vector(8,512,
        gradient(true, [[0.53,'#030d23',0],[0.7,'#030d23',0.14],[0.84,'#030d23',0.8],[1,'#030d23',0.91]])));
    add('veil', '横屏文字衬底', 'overlay', 'overlay/veil.png', await vector(512,8,
        gradient(false, [[0,'#041129',0.76],[0.28,'#041129',0.64],[0.53,'#041129',0]])));
    add('rail', '星轨底槽', 'controls', 'controls/rail.png', await vector(64,8,
        '<rect width="64" height="8" fill="#9fc8ee" fill-opacity=".35"/>'));
    add('stream', '星轨进度', 'controls', 'controls/stream.png', await vector(512,8,
        gradient(false, [[0,'#79bdff'],[0.6,'#a2eaff'],[0.88,'#f3f8fa'],[1,'#ffdc8b']])));
    add('spark', '进度指示星', 'decoration', 'decoration/spark.png', await vector(136,136,
        '<defs><radialGradient id="glow"><stop stop-color="#fffddd"/><stop offset=".3" stop-color="#ffb437" stop-opacity=".72"/><stop offset="1" stop-color="#f6a233" stop-opacity="0"/></radialGradient></defs>' +
        '<circle fill="url(#glow)" cx="68" cy="68" r="68"/><g transform="translate(68 68)" fill="#ffcf70">' +
        '<g transform="scale(2.5)">' + star + '</g><g transform="rotate(45) scale(1.18)">' + star +
        '</g><g transform="scale(1.75)" fill="white">' + star + '</g></g>'));
    add('flourish', '提示标题星饰', 'decoration', 'decoration/flourish.png', await vector(852,60,
        '<g fill="#ffdc94"><path d="M0 30L146 28V32Z M852 30L706 28V32Z"/>' +
        '<g transform="translate(176 30) scale(.92)">' + star + '</g><g transform="translate(676 30) scale(.92)">' + star + '</g></g>'));
    for (const item of readTheme('moontide').shared.filter(s => ['enter','arrows'].includes(s.id))) {
        const bytes = fs.readFileSync(path.join(__dirname, '../../shared', item.file));
        add(item.id, item.name, item.group, item.file, bytes, { ...item, shared:true });
    }
    saveReview('moontide', 'hotupdate', { images, pages }, files);
}
build().catch(error => { console.error(error); process.exitCode = 1; });

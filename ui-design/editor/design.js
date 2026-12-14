const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { catalog } = require('./catalog');
const pages = [...Object.keys(catalog.screens),...Object.keys(catalog.dialogs)];

function validateUpdate(cards) {
    function required(list, id) {
        const layer = list?.find(d => d.id === id);
        assert.ok(layer && !layer.hidden, '热更新缺少可见的 ' + id);
        return layer;
    }
    function caption(card, id) {
        const layer = required(card.children, id);
        assert.ok('text' in layer && !layer.fill && !layer.icon && !layer.stitch, id + ' 需要独立文字图层');
    }
    const download = required(cards, 'downloadCard');
    caption(download, 'status');
    caption(download, 'percent');
    const track = required(download.children, 'barBg');
    const fill = required(track.children, 'barFill');
    assert.ok(fill.x >= 0 && fill.x * 2 < track.w, '进度填充起点应在进度槽左半侧');
    required(track.children, 'progressPin');
    const confirm = required(cards, 'confirmCard');
    const retry = required(cards, 'retryCard');
    caption(confirm, 'confirmDesc');
    caption(retry, 'retryDesc');
    assert.equal(required(confirm.children, 'updateBtn').action, 'update', '缺少更新操作');
    assert.equal(required(retry.children, 'retryBtn').action, 'retry', '缺少重试操作');
}

function validate(layout) {
    assert.ok([layout.width, layout.height].every(n => Number.isFinite(n) && n > 0), '画布尺寸无效');
    const icons = new Set();
    for (const [key,[name,cols,rows]] of Object.entries(catalog.atlases)) {
        assert.ok(Array.isArray(layout[key]) && layout[key].length === cols*rows, name+' 图集数量错误');
        for (const icon of layout[key]) {
            assert.ok(typeof icon === 'string' && icon && !icons.has(icon),name+' 图标名称重复或缺失');
            icons.add(icon);
        }
    }
    for (const page of pages) {
        const ids = new Set();
        function check(d) {
            const label = page + '/' + d.id;
            assert.ok(typeof d.id === 'string' && d.id.trim() && !ids.has(d.id), label + ' 标识为空或重复');
            ids.add(d.id);
            assert.ok([d.x,d.y,d.w,d.h].every(Number.isFinite) && d.w > 0 && d.h > 0, label + ' 位置或尺寸无效');
            if ('icon' in d) assert.ok(icons.has(d.icon) && (!['home','login','hotupdate'].includes(page) || layout.icons.includes(d.icon)), label + ' 图标不存在');
            if ('action' in d) assert.ok([...catalog.actions,...Object.keys(catalog.dialogs)].includes(d.action), label + ' 操作无效');
            if ('view' in d) assert.ok(page === 'pack' && ['sealed','rabbit','bear','cat','reveal','album'].includes(d.view), label + ' 状态无效');
            if ('text' in d) assert.equal(typeof d.text, 'string', label + ' 文字无效');
            if ('hidden' in d) assert.equal(typeof d.hidden, 'boolean', label + ' 隐藏属性无效');
            if ('font' in d) assert.ok(Number.isFinite(d.font) && d.font > 0, label + ' 字号无效');
            if ('radius' in d) assert.ok(Number.isFinite(d.radius) && d.radius >= 0, label + ' 圆角无效');
            for (const key of ['fill','stitch','color']) {
                if (key in d) assert.ok(typeof d[key] === 'string' && /^#[0-9a-f]{6}$/i.test(d[key]), label + ' ' + key + ' 颜色无效');
            }
            if ('children' in d) {
                assert.ok(Array.isArray(d.children), label + ' 子层无效');
                d.children.forEach(check);
            }
        }
        assert.ok(Array.isArray(layout[page]) && layout[page].length, page + ' 页面为空');
        layout[page].forEach(check);
    }
    validateUpdate(layout.hotupdate);
    for (const id of ['sealed','rabbit','bear','cat','album']) {
        assert.ok(layout.pack.some(d => d.view === id), '开包缺少状态 ' + id);
    }
}

// 检查和交付使用同一份文件内容，保持原始 JSON 排版。
function readDesign(dir = path.resolve(__dirname, '../assets')) {
    const files = {};
    const read = name => files[name] = fs.readFileSync(path.join(dir, name));
    const layout = JSON.parse(read('layout.json').toString('utf8'));
    validate(layout);
    const grids = Object.values(catalog.atlases);
    for (const name of new Set([...Object.values(catalog.backgrounds),...grids.map(a=>a[0])])) {
        const png = read(name + '.png');
        assert.ok(png.length >= 33 && png.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
            png.toString('ascii', 12, 16) === 'IHDR', name + '.png 文件头无效');
        const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
        assert.ok(width && height, name + '.png 尺寸无效');
        const grid = grids.find(a=>a[0] === name);
        if (grid) assert.ok(width % grid[1] === 0 && height % grid[2] === 0,name + ' 图集无法等分');
    }
    return { layout, files };
}

module.exports = { readDesign, validate, pages };

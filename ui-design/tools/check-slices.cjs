'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { createHash } = require('node:crypto');
const { drawNineSlice } = require('./nine-slice.cjs');
const { loadPage, listThemes, readTheme } = require('./theme.cjs');
const runtime = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const { PNG } = require(require.resolve('pngjs', { paths: [__dirname, runtime] }));

const groups = ['icons', 'controls', 'decoration', 'overlay', 'art', 'dialog'];
const pages = ['landscape', 'portrait', 'dialog'];

function checkGrid(item, png) {
    const { file, padding, nineSlice: grid } = item;
    const { width, height, data } = png;
    assert.equal(padding, 16, file + ' 九宫格留白应为 16px');
    assert.ok(['x', 'both'].includes(grid.axis), file + ' 九宫格方向无效');
    assert.equal(grid.repeat, 'round', file);
    for (const key of ['left', 'top', 'right', 'bottom']) {
        assert.ok(Number.isInteger(grid[key]) && grid[key] >= padding, file + ' 无效边距 ' + key);
    }
    assert.ok(grid.left + grid.right < width && grid.top + grid.bottom < height, file + ' 缺少中段');
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (x >= padding && x < width - padding && y >= padding && y < height - padding) continue;
            if (data[(y * width + x) * 4 + 3]) assert.fail(`${file} 留白内有像素 (${x},${y})`);
        }
    }
}

// 使用预览页的分块算法。以整像素最近邻采样，避免半透明底图经预乘再还原时出现色差。
function checkRender(item, png, use) {
    const grid = item.nineSlice;
    const { left, right, top, bottom } = grid;
    const label = `${item.file} → ${use.page}/${use.layer}`;
    const width = Math.round(use.width) + 2 * item.padding;
    const height = Math.round(use.height) + 2 * item.padding;
    assert.ok(width > left + right && height > top + bottom, label + ' 目标尺寸不足');
    if (grid.axis === 'x') assert.equal(height, png.height, label + ' 仅允许横向平铺');

    const src = new Uint32Array(png.data.buffer, png.data.byteOffset, png.width * png.height);
    const dst = new Uint32Array(width * height);
    const alpha = new Uint8Array(dst.buffer);
    const coverage = new Uint8Array(width * height);
    const ctx = {
        clearRect() { dst.fill(0); coverage.fill(0); },
        drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
            assert.equal(image, png);
            assert.ok([sx, sy, sw, sh, dx, dy, dw, dh].every(Number.isInteger), label);
            assert.ok(sx >= 0 && sy >= 0 && sx + sw <= png.width && sy + sh <= png.height, label);
            assert.ok(dx >= 0 && dy >= 0 && dx + dw <= width && dy + dh <= height, label);
            for (let y = 0; y < dh; y++) {
                const row = (sy + Math.floor((y + .5) * sh / dh)) * png.width;
                for (let x = 0; x < dw; x++) {
                    const i = (dy + y) * width + dx + x;
                    dst[i] = src[row + sx + Math.floor((x + .5) * sw / dw)];
                    coverage[i]++;
                }
            }
        },
    };
    drawNineSlice({ width, height, getContext: () => ctx }, png, grid);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * width + x;
            if (coverage[i] !== 1) assert.fail(`${label} 拼接有遗漏或重叠 (${x},${y})`);
            const midX = x >= left && x < width - right;
            const midY = y >= top && y < height - bottom;
            if (midX && midY && !alpha[4 * i + 3]) assert.fail(`${label} 中段透明缝 (${x},${y})`);
            if (midX || midY) continue;
            const sx = x < left ? x : x - width + png.width;
            const sy = y < top ? y : y - height + png.height;
            if (dst[i] !== src[sy * png.width + sx]) assert.fail(`${label} 角像素改变 (${x},${y})`);
        }
    }
}

function verify(theme, page) {
    const { manifest: { images }, sources } = loadPage(theme, page);
    const ids = new Set(), files = new Set(), hashes = new Map();
    let references = 0, grids = 0, renders = 0;
    assert.ok(Array.isArray(images) && images.length, '清单 images 为空');
    for (const item of images) {
        const { id, file, group, uses, width, height } = item;
        assert.ok(typeof id === 'string' && id.trim() && !ids.has(id), '无效或重复 id ' + id);
        assert.ok(!files.has(file), '重复文件 ' + file);
        assert.ok(sources.has(file), '缺少 PNG ' + file);
        assert.ok(groups.includes(group), file + ' 未知分组 ' + group);
        assert.ok(Array.isArray(uses) && uses.length, file + ' 无引用');
        ids.add(id);
        files.add(file);

        const png = PNG.sync.read(fs.readFileSync(sources.get(file)));
        assert.deepEqual([png.width, png.height], [width, height], file + ' 尺寸不匹配');
        let visible = false, transparent = false;
        for (let i = 3; i < png.data.length && !(visible && transparent); i += 4) {
            if (png.data[i]) visible = true;
            else transparent = true;
        }
        assert.ok(visible, file + ' 全透明');
        if (group === 'icons') assert.ok(transparent, file + ' 图标缺少透明像素');
        const hash = createHash('sha256').update(`${width}x${height}:`).update(png.data).digest('hex');
        assert.ok(!hashes.has(hash), `${file} 与 ${hashes.get(hash)} 像素完全重复`);
        hashes.set(hash, file);
        if (item.nineSlice) {
            checkGrid(item, png);
            grids++;
        }
        for (const use of uses) {
            assert.ok(pages.includes(use.page) && typeof use.layer === 'string' && use.layer.trim(), file + ' 引用无效');
            assert.ok([use.width, use.height].every(n => Number.isFinite(n) && n > 0), file + ' 引用尺寸无效');
            references++;
            if (item.nineSlice) {
                checkRender(item, png, use);
                renders++;
            }
        }
    }
    console.log(`${theme}/${page} 检查通过，共 ${files.size} 张切图，${references} 条引用，${grids} 张九宫格，完成 ${renders} 次重绘。`);
}
for (const id of listThemes()) for (const page of readTheme(id).pages) verify(id, page.id);

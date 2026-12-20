'use strict';

const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');

// 源清单以竖屏为主。横屏数组的顺序就是绘制顺序，ref 复用同组的竖屏条目，id 代表横屏专有项。
const groups = ['buttons', 'layers', 'alternates'];
const nested = ['style', 'tagRect'];

function index(items) {
    const entries = new Map();
    for (const item of items) {
        assert(item.id && !entries.has(item.id), '布局条目编号缺失或重复 ' + item.id);
        entries.set(item.id, item);
    }
    return entries;
}

function differences(base, wide) {
    return Object.fromEntries(Object.entries(wide).filter(([key, value]) => !isDeepStrictEqual(base[key], value)));
}

function compactLayouts({ portrait, landscape }) {
    const wide = { extends: 'portrait', ...landscape };
    for (const key of groups) {
        if (!landscape[key]) continue;
        const base = index(portrait[key]);
        wide[key] = landscape[key].map(item => {
            const source = base.get(item.id);
            if (!source) return item;
            const patch = differences(source, item);
            for (const field of nested) {
                if (source[field] && patch[field]) patch[field] = differences(source[field], item[field]);
            }
            return { ref: item.id, ...patch };
        });
    }
    const result = { portrait, landscape: wide };
    assert.deepEqual(expandLayouts(result), { portrait, landscape }, '横屏差异无法还原设计稿');
    return result;
}

function expandLayouts(pages) {
    if (pages.landscape?.extends !== 'portrait') return pages;
    const { portrait } = pages;
    const { extends: _, ...landscape } = pages.landscape;
    for (const key of groups) {
        if (!landscape[key]) continue;
        const base = index(portrait[key]);
        landscape[key] = landscape[key].map(item => {
            if (!item.ref) return item;
            const { ref, ...patch } = item;
            const source = base.get(ref);
            assert(source && !item.id, '找不到唯一的竖屏布局条目 ' + key + '/' + ref);
            const result = { ...source, ...patch };
            for (const field of nested) {
                if (source[field] || patch[field]) result[field] = { ...source[field], ...patch[field] };
            }
            return result;
        });
        index(landscape[key]);
    }
    return { portrait, landscape };
}

module.exports = { compactLayouts, expandLayouts };

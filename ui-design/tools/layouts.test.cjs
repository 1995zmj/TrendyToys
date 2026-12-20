'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compactLayouts, expandLayouts } = require('./layouts.cjs');
const { loadPage } = require('./theme.cjs');

test('四个业务页面以竖屏为主，横屏差异可无损往返，热更新仍独立', () => {
    for (const id of ['login', 'home', 'gacha', 'book']) {
        const { pages } = require('../themes/moontide/pages/' + id + '/manifest.json');
        const { manifest } = loadPage('moontide', id);
        assert.equal(pages.landscape.extends, 'portrait');
        assert.ok(pages.landscape.buttons.some(item => item.ref));
        assert.deepEqual(compactLayouts(manifest.pages), pages);
        assert.deepEqual(manifest.pages.portrait, pages.portrait);
        for (const dir of ['portrait', 'landscape']) {
            for (const layer of manifest.pages[dir].layers) {
                assert.ok(layer.id && !layer.ref);
                assert.ok(layer.width > 0 && layer.height > 0, id + '/' + layer.id);
            }
        }
    }
    const { pages } = require('../themes/moontide/pages/hotupdate/manifest.json');
    assert.equal(expandLayouts(pages), pages);
});

test('竖屏修改通用文字或颜色后横屏自动继承，保留独立排版、专有图层与绘制顺序', () => {
    const text = { id: 'title', text: '标题', x: 50, style: { fontSize: 30, color: '#fff' } };
    const layouts = compactLayouts({
        portrait: { layers: [text, { id: 'backdrop' }] },
        landscape: { layers: [{ id: 'veil' }, { ...text, x: 300, style: { ...text.style, fontSize: 24 } }] },
    });
    assert.deepEqual(layouts.landscape.layers[1], { ref: 'title', x: 300, style: { fontSize: 24 } });
    text.text = '新标题';
    text.style.color = '#ffe';
    assert.deepEqual(expandLayouts(layouts).landscape.layers, [
        { id: 'veil' }, { id: 'title', text: '新标题', x: 300, style: { fontSize: 24, color: '#ffe' } },
    ]);
    text.id = 'renamed';
    assert.throws(() => expandLayouts(layouts), /title/);
});

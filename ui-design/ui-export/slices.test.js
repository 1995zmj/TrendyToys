const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { pages, readDesign } = require('../editor/design');
const { drawNineSlice } = require('../editor/nine-slice');
const { buildSlices } = require('./slices');

test('清单覆盖全部图标与底图，九宫格可按每个图层的尺寸拼接', async () => {
    const design = readDesign();
    const files = await buildSlices(design);
    const { images } = JSON.parse(files.get('manifest.json'));
    const expected = [], actual = [];
    for (const page of pages) {
        function visit(d) {
            if (d.icon) expected.push([page,d.id,'icon',d.w,d.h]);
            if (d.fill || d.stitch) expected.push([page,d.id,'panel',d.w,d.h]);
            d.children?.forEach(visit);
        }
        design.layout[page].forEach(visit);
    }
    for (const item of images) {
        const png = await loadImage(files.get(item.file));
        assert.deepEqual([png.width,png.height],[item.width,item.height]);
        if (item.file.startsWith('pack/icon-')) {
            assert.ok(item.uses.length && item.uses.every(u => u.page === 'pack'));
            assert.equal(item.nineSlice, null);
        } else if (item.file.endsWith('/icon-workshop.png') || item.file.endsWith('/icon-orders.png')) {
            assert.equal(png.width,2*png.height);
            assert.equal(item.uses.length,1);
        } else if (!item.padding || item.uses.length > 1) assert.match(item.file, /^common\//);
        for (const u of item.uses) {
            actual.push([u.page,u.layer,item.padding ? 'panel' : 'icon',u.width,u.height]);
            if (!item.nineSlice) continue;
            const w = Math.round(u.width) + item.padding*2, h = Math.round(u.height) + item.padding*2;
            assert.ok(w >= png.width && h >= png.height);
            if (item.nineSlice.axis === 'x') assert.equal(h,png.height);
            const canvas = createCanvas(w,h);
            drawNineSlice(canvas,png,item.nineSlice);
            if (!u.fill) continue;
            const ctx = canvas.getContext('2d');
            const { left, right, top, bottom } = item.nineSlice;
            const pixels = ctx.getImageData(left, top, w-left-right, h-top-bottom).data;
            for (let i = 3; i < pixels.length; i+=4) assert.equal(pixels[i],255,item.file);
        }
    }
    assert.deepEqual(actual.sort(),expected.sort());
});

test('不同尺寸共用底图，改色和圆形图层保持独立', async () => {
    const design = readDesign();
    const base = { id:'sample', w:200, h:100, radius:24, fill:'#334455', stitch:'#eeccaa' };
    design.layout.home.push(base, { ...base, id:'tinted', fill:'#334456' },
        { ...base, id:'circle', w:48, h:48 });
    design.layout.login.push({ ...base, id:'wide', w:460, h:240 });
    const files = await buildSlices(design);
    const { images } = JSON.parse(files.get('manifest.json'));
    const get = id => images.find(i => i.uses.some(u => u.layer === id));
    assert.equal(get('sample'),get('wide'));
    assert.equal(get('wide').nineSlice.axis,'both');
    assert.notEqual(get('sample'),get('tinted'));
    assert.equal(get('circle').nineSlice,null);
});

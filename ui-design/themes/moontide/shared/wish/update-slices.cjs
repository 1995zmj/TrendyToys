'use strict';

// 两页共用设计源。重建只更新使用记录与图层，不再渲染、复制或压缩定稿原画。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTheme, readWishTables, wishPreviewData, saveReview } = require('../../../../tools/theme.cjs');
const { wishLayout, wishFiles } = require('./layout.js');
const { createWishPreview } = require('./pool.js');

function build(page, data = readWishTables()) {
    const preview = createWishPreview(wishPreviewData(data)).at();
    const pages = { landscape:wishLayout(page, false, preview), portrait:wishLayout(page, true, preview) };
    const theme = readTheme('moontide');
    const images = Object.entries(wishFiles).map(([id,file]) => {
        const item = theme.shared.find(image => image.id === id);
        assert.equal(item?.file, file, '请核对共享切图 ' + id);
        const uses = [];
        for (const [direction, layout] of Object.entries(pages)) {
            for (const layer of [...layout.layers, ...layout.alternates]) {
                if (layer.asset === id) uses.push({ page:direction, layer:layer.id, width:layer.width, height:layer.height });
            }
        }
        assert(uses.length, '未使用切图 ' + id);
        return { ...item, shared:true, uses };
    });
    return { images, pages };
}

if (require.main === module) {
    const tables = readWishTables();
    for (const page of ['gacha', 'book']) {
        const data = build(page, tables);
        const files = new Map(data.images.map(({file}) => [file, fs.readFileSync(path.join(__dirname,'..',file))]));
        saveReview('moontide',page,data,files);
    }
}
module.exports = { build };

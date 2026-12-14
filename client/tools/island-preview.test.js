const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { compressUuid } = require('./prefab-builder');
const read = name => JSON.parse(readFileSync(resolve(__dirname, '../assets', name), 'utf8'));

test('预览场景的脚本、JSON 和三张纹理引用均可解析', () => {
    const meta = f => read('island-ui/' + f + '.meta');
    const type = compressUuid(meta('IslandPreview.ts').uuid);
    const scene = read('scenes/island-preview.scene');
    const view = scene.find(node => node.__type__ === type);
    assert.ok(scene[view.node.__id__]._components.some(ref => scene[ref.__id__] === view));
    assert.equal(view.layoutAsset.__uuid__, meta('layout.json').uuid);
    for (const image of ['login','home','icons']) {
        const texture = meta(image + '.png').subMetas['6c48a'];
        assert.equal(view[image].__uuid__, texture.uuid);
    }
});

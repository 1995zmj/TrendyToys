'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { custom } = require('./prefab-builder');
const { element, pictureFactory, text, savePrefab } = require('./moontide-prefab');

function buildCommonDialog(picture) {
    const script = name => {
        const meta = path.resolve(__dirname, '../assets/script/game/ui', name + '.ts.meta');
        return JSON.parse(fs.readFileSync(meta, 'utf8')).uuid;
    };
    const button = script('GameButton');
    const block = () => ({ __type__: 'cc.BlockInputEvents', _enabled: true, _id: '' });
    const modal = element('CommonDialog', 620, 394);
    modal.components.push(block(), custom(script('CommonDialog')));
    const shade = picture('shade','scrim',2400,2400);
    shade.components.push(block());
    const close = picture('close','close',62,62,264,146);
    close.components.push(custom(button));
    modal.children.push(
        shade,
        picture('panel','panel',620,394),
        picture('line','title-line',370,1,0,86),
        text('title','提示',450,62,0,131,36,'#ffe3a6'),
        text('body','是否继续当前操作？',540,132,0,6,27,'#edf6ff',{fontWeight:400}),
        element('content', 558, 246, 0, -50),
        close
    );
    for (const [key, caption, x, ink] of [
        ['primary','确定',-128,'#0c2040'],['secondary','取消',128,'#ffffff'],
    ]) {
        const action = element(key,224,74,x,-115);
        action.components.push(custom(button));
        action.children.push(picture('base',key,224,74),text('caption',caption,206,56,0,0,28,ink));
        modal.children.push(action);
    }
    savePrefab(modal, 'shared/dialog');
}

// 单独重建弹窗时直接读取主题登记，无需依赖使用它的页面。
if (require.main === module) {
    const { readTheme, root } = require('../../ui-design/tools/theme.cjs');
    const { importImages } = require('./import-moontide-images');
    const theme = readTheme('moontide');
    const images = theme.shared.filter(item => item.component === 'CommonDialog').map(item => ({ ...item, shared: true }));
    const sources = new Map(images.map(item => [item.file, path.join(root, 'themes', theme.id, 'shared', item.file)]));
    const frames = importImages({ manifest: { images }, sources }, 'shared');
    buildCommonDialog(pictureFactory(new Map(images.map(item => [item.id, item])), frames));
}

module.exports = { buildCommonDialog };

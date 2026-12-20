'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { node, buildPrefab, label, sprite, uiTransform, color } = require('./prefab-builder');
const { fileId, meta } = require('./ui-meta');
const { bindOnExport } = require('./ui-bindings.cjs');

function element(name, width, height, x = 0, y = 0, render = null) {
    const components = [uiTransform(width, height)];
    if (render) components.push(render);
    return node(name, { width, height, pos: [x, y], components });
}

function pictureFactory(assets, frames) {
    return function picture(name, asset, w, h, x = 0, y = 0, tint = '#ffffff') {
        const image = assets.get(asset);
        if (!image || !frames.get(asset)) throw Error('未登记切图 ' + asset);
        const s = sprite(tint);
        s._spriteFrame.__uuid__ = frames.get(asset);
        s._type = image.nineSlice ? 1 : 0;
        const bleed = 2 * (image.padding || 0);
        return element(name, w + bleed, h + bleed, x, y, s);
    };
}

function text(name, value, w, h, x, y, size, ink, style = {}) {
    const fontSize = Math.round(size);
    const l = label(value, fontSize, ink, {
        lineHeight: Math.round(fontSize * 1.22), bold: Number(style.fontWeight || 600) >= 550,
    });
    l._overflow = 2; // SHRINK，长昵称和多位数不超出各自的控件
    l._fontFamily = style.fontFamily?.includes('Serif') ? 'serif' : 'Arial';
    l._spacingX = parseFloat(style.letterSpacing) || 0;
    if (style.textShadow && style.textShadow !== 'none') {
        l._enableShadow = true;
        l._shadowColor = color('#020617cc');
        l._shadowOffset = { __type__: 'cc.Vec2', x: 0, y: -1 };
        l._shadowBlur = 3;
    }
    return element(name, w, h, x, y, l);
}

function savePrefab(root, directory = root.name, base = root.name === 'hotupdate' ? '../assets/resources/ui' : '../assets/bundle/game/ui') {
    const target = path.resolve(__dirname, base, directory, root.name + '.prefab');
    function mark(n, prefix) {
        n.key = prefix+'/'+n.name;
        for (const child of n.children) mark(child, n.key);
    }
    mark(root,'');
    const data = buildPrefab(root.name,root,(n,type) =>
        fileId(root.name,n === root ? [null,'root'] : ['moontide',n.key],type));
    bindOnExport(target, data);
    const json = JSON.stringify(data,null,2)+'\n';
    const old = fs.existsSync(target) ? fs.readFileSync(target,'utf8') : '';
    if (old !== json) {
        if (old) {
            const backup = path.resolve(__dirname,'../../ui-design/dist/backups', root.name+'-'+Date.now());
            fs.mkdirSync(backup,{recursive:true});
            fs.copyFileSync(target,path.join(backup,root.name+'.prefab'));
            console.log('已备份旧预制体到',backup);
        }
        fs.writeFileSync(target,json);
    }
    if (!fs.existsSync(target + '.meta')) {
        const info = meta(directory + '/' + root.name + '.prefab', 'prefab', '1.1.50', { syncNodeName: root.name });
        fs.writeFileSync(target + '.meta', JSON.stringify(info, null, 2) + '\n');
    }
    console.log('预制体', target, '节点数',data.filter(x=>x.__type__==='cc.Node').length);
}

module.exports = { element, pictureFactory, text, savePrefab };

const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { node, uiTransform, label, sprite, buildPrefab } = require('../../client/tools/prefab-builder');
const { fileId, meta, imageMeta } = require('./meta');
// 只处理已配置交付的页面，设计器新增的草稿不参与生成。
const pages = ['hotupdate', 'login', 'home'];

const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const { padding, panel, slice } = require('./artwork');

// 仅使用安全的文件名片段，节点仍显示设计稿中的原始名称。
function filename(id) {
    return /^[a-zA-Z0-9_-]{1,80}$/.test(id) ? id : fileId('image', id, 'name');
}

function pageFiles(page, design, atlas, cover) {
    const { layout, files: source } = design;
    const files = {};
    const frames = new Map();
    const paths = new Set();
    const owners = new Map();
    function image(name, makeImage, extension = '.png') {
        if (frames.has(name)) return frames.get(name);
        const path = page + '/images/' + name + extension;
        if (paths.has(path.toLowerCase())) throw new Error('图片文件名冲突 ' + path);
        paths.add(path.toLowerCase());
        const bytes = makeImage();
        // UUID 只跟随设计页和资源名，调整导出目录时保持不变。
        const info = imageMeta(path, bytes, extension === '.jpg' ? cover : null);
        files[path] = bytes;
        files[path + '.meta'] = json(info);
        const frame = info.subMetas.f9941.uuid;
        frames.set(name, frame);
        return frame;
    }
    function picture(frame) {
        const component = sprite('#ffffff');
        component._spriteFrame.__uuid__ = frame;
        return component;
    }
    function element(name, owner, role, w, h, component) {
        const desc = node(name, { width:w, height:h, components:[uiTransform(w,h)] });
        if (component) desc.components.push(component);
        owners.set(desc, [owner, role]);
        return desc;
    }
    function layer(d, parentW, parentH) {
        const desc = element(d.id, d.id, 'layer', d.w, d.h);
        desc.pos = [d.x + (d.w-parentW)/2, (parentH-d.h)/2 - d.y];
        desc.active = !d.hidden && !(page === 'hotupdate' && ['confirmCard','retryCard'].includes(d.id));
        // 底图单独留出阴影边距，不改变图层尺寸及子节点坐标。
        if (d.fill || d.stitch) {
            const frame = image('panel-' + filename(d.id), () => panel(d));
            desc.children.push(element('Panel', d.id, 'panel', d.w+padding*2, d.h+padding*2, picture(frame)));
        }
        if (d.icon) {
            const frame = image('icon-' + filename(d.icon), () => slice(atlas, layout.icons.indexOf(d.icon), page === 'hotupdate'));
            const component = picture(frame);
            if (desc.children.length) desc.children.push(element('Icon', d.id, 'icon', d.w, d.h, component));
            else desc.components.push(component);
        }
        if ('text' in d) {
            const size = d.font || 24;
            const text = label(d.text, size, d.color || '#263c36', { lineHeight:Math.round(size*1.2) });
            text._overflow = 1; // CLAMP 保留设计稿的文本框尺寸。
            if (d.icon || desc.children.length) desc.children.push(element('Text', d.id, 'text', d.w, d.h, text));
            else desc.components.push(text);
        }
        for (const child of d.children || []) desc.children.push(layer(child, d.w, d.h));
        return desc;
    }

    const { width, height } = layout;
    const root = element(page, null, 'root', width, height);
    const bg = page === 'hotupdate'
        ? image('background', () => cover.toBuffer('image/jpeg', 86), '.jpg')
        : image('background', () => source[page + '.png']);
    root.children.push(element('Background', null, 'background', width, height, picture(bg)));
    for (const d of layout[page]) root.children.push(layer(d, width, height));

    const prefab = buildPrefab(page, root, (desc, type) => fileId(page, owners.get(desc), type));
    const key = page + '/' + page + '.prefab';
    files[key] = json(prefab);
    files[key + '.meta'] = json(meta(key, 'prefab', '1.1.50', { syncNodeName:page }));
    for (const suffix of ['', '/images']) files[page + suffix + '.meta'] = json(meta(page + suffix, 'directory', '1.2.0'));
    return files;
}

module.exports = async function buildPages(design) {
    const atlas = await loadImage(design.files['icons.png']);
    // 首包复用登录插画，按设计尺寸压缩，避免带入整张高清图集。
    const cover = createCanvas(design.layout.width, design.layout.height);
    const bg = await loadImage(design.files['login.png']);
    cover.getContext('2d').drawImage(bg, 0, 0, cover.width, cover.height);
    return Object.assign({}, ...pages.map(page => pageFiles(page, design, atlas, cover)));
};

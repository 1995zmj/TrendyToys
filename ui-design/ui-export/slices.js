// 独立生成设计切图，只读取设计稿，不加载客户端或任何引擎模块。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { loadImage } = require('@napi-rs/canvas');
const { panel, slice, padding } = require('./artwork');
const { pages, readDesign } = require('../editor/design');
const { drawNineSlice } = require('../editor/nine-slice');

const output = path.resolve(__dirname, '../assets/slices');
const { catalog } = require('../editor/catalog');
const titles = { ...catalog.screens,...catalog.dialogs };
const hash = data => createHash('sha256').update(data).digest('hex');
const slug = id => /^[a-zA-Z0-9_-]{1,80}$/.test(id) ? id : hash(id).slice(0,16);

// 缝线周期 18 px，斜纹周期 6 px。只平铺中段，圆角、阴影和两端的高光保持原尺寸。
function panelTemplate(layer) {
    const { w, h } = layer;
    const r = Math.ceil(layer.radius || 0);
    const x = r + 10, y = r + 3, tile = 18;
    if (w < 2*x + tile || h < 4 || !Number.isInteger(h)) {
        return { bytes:panel(layer), nineSlice:null };
    }
    const repeatY = h >= 2*y + tile;
    const height = repeatY ? 2*y + tile : h;
    const top = repeatY ? y : Math.floor((h-1)/2);
    const left = padding + x;
    const nineSlice = {
        left, right:left, top:padding + top, bottom:padding + top,
        axis:repeatY ? 'both' : 'x', repeat:'round',
    };
    const bytes = panel({ ...layer, w:2*x + tile, h:height }, repeatY);
    return { bytes, nineSlice };
}

async function buildSlices({ layout, files }) {
    const icons = new Map();
    const images = new Map();
    const paths = new Set();
    function register(file, bytes, inset, nineSlice = null) {
        const digest = hash(bytes) + JSON.stringify(nineSlice);
        if (images.has(digest)) return images.get(digest);
        const image = { file, width:bytes.readUInt32BE(16), height:bytes.readUInt32BE(20), padding:inset, nineSlice, uses:[], bytes };
        images.set(digest, image);
        return image;
    }
    for (const [key,[source,cols,rows,folder]] of Object.entries(catalog.atlases)) {
        const atlas = await loadImage(files[source+'.png']);
        layout[key].forEach((name,index) => {
            const dir = key === 'sceneIcons' ? name : folder;
            icons.set(name, register(slug(dir)+'/icon-'+slug(name)+'.png', slice(atlas,index,false,cols,rows), 0));
        });
    }
    for (const page of pages) {
        function visit(layer) {
            const use = { page, layer:layer.id, width:layer.w, height:layer.h };
            if (layer.icon) icons.get(layer.icon).uses.push(use);
            if (layer.fill || layer.stitch) {
                const { bytes, nineSlice } = panelTemplate(layer);
                const name = (nineSlice ? 'nine-' : 'panel-') + slug(layer.id) + '.png';
                const image = register(page + '/' + name, bytes, padding, nineSlice);
                image.uses.push({ ...use, fill:layer.fill, stitch:layer.stitch, radius:layer.radius });
            }
            layer.children?.forEach(visit);
        }
        layout[page].forEach(visit);
    }
    const result = new Map();
    const manifest = {
        backgrounds:Object.fromEntries(pages.map(p=>[p,'../'+(catalog.backgrounds[p] || 'home')+'.png'])),
        images:Array.from(images.values(), ({ bytes, ...image }) => {
            if (image.uses.length > 1 && image.padding) {
                const [page, name] = image.file.split('/');
                image.file = 'common/' + name;
                if (paths.has(image.file.toLowerCase())) image.file = 'common/' + page + '-' + name;
            }
            if (paths.has(image.file.toLowerCase())) throw new Error('切图文件重名 ' + image.file);
            paths.add(image.file.toLowerCase());
            result.set(image.file, bytes);
            return image;
        }),
    };
    result.set('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
    result.set('index.html', Buffer.from(gallery(manifest.images)));
    return result;
}

function gallery(images) {
    const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const groups = { common:'公共资源', ...titles };
    function preview(item) {
        const grid = item.nineSlice;
        if (!grid) return '';
        const borders = [grid.top,grid.right,grid.bottom,grid.left];
        const sizes = new Map(item.uses.map(u => [u.width+' × '+u.height,u]));
        return `<button onclick="preview(this)">九宫格 · ${grid.axis === 'x' ? '横向' : '双向'} · 查看实际尺寸</button>
        <dialog data-grid='${JSON.stringify(grid)}'><form method="dialog"><button>关闭</button></form><b>${item.file}</b>
        <p>上、右、下、左边距为 ${borders.join(' / ')} px，含阴影留白。中段平铺。</p>
        ${Array.from(sizes, ([size,u]) => `<small>${size} px</small><canvas width="${Math.round(u.width)+2*item.padding}" height="${Math.round(u.height)+2*item.padding}"></canvas>`).join('')}
        </dialog>`;
    }
    return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>界面工坊 · 切图一览</title>
<style>
body{max-width:1200px;margin:36px auto;padding:0 20px 60px;font:15px/1.6 "Microsoft YaHei",sans-serif;color:#253e39;background:#f6f8f6}
h1{margin:0}h2{font-size:18px;margin:28px 0 12px}p,small{color:#516a63}p{margin:4px 0 20px}
section{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px}
article{background:white;padding:12px;border-radius:14px;border:1px solid #d7e4df;overflow-wrap:anywhere}
a{color:inherit;text-decoration:none}article:hover{border-color:#168471}img{display:block;width:100%;height:142px;object-fit:scale-down;border-radius:8px;margin-bottom:8px;background:repeating-conic-gradient(#e7ece9 0 25%,#f8faf9 0 50%) 0 0/20px 20px}
button{background:#e1f3eb;color:#096953;border:0;border-radius:8px;cursor:pointer;padding:8px 10px;margin-top:8px}
dialog{border:0;border-radius:16px;padding:24px;color:inherit;max-width:90vw;max-height:80vh}dialog::backdrop{background:#183e3966}form{float:right}
canvas{display:block}
b,small{display:block}small{font-size:12px}
</style>
<h1>界面工坊 · 切图一览</h1><p>共 ${images.length} 张透明 PNG，其中 ${images.filter(i => i.nineSlice).length} 张九宫格。点击缩略图查看原图。面板四周各含 ${padding} px 阴影留白，文字单独编辑。</p>
${Object.entries(groups).map(([key,title]) => {
    const group = images.filter(item => item.file.startsWith(key+'/'));
    if (!group.length) return '';
    return `<h2>${title} · ${group.length}</h2><section>` + group.map(item => {
        const name = item.file.split('/').pop();
        const uses = item.uses.map(u => titles[u.page] + ' / ' + escape(u.layer)).join('  ·  ');
        return `<article><a href="${item.file}"><img src="${item.file}" alt="${name}"><b>${name}</b><small>${item.width} × ${item.height} px</small></a><small>${uses}</small>${preview(item)}</article>`;
    }).join('\n') + '</section>';
}).join('\n')}
<script>
${drawNineSlice.toString()}
async function preview(button) {
    const dialog = button.nextElementSibling;
    const png = new Image();
    png.src = button.parentElement.querySelector('img').src;
    await png.decode();
    for (const canvas of dialog.querySelectorAll('canvas')) drawNineSlice(canvas, png, JSON.parse(dialog.dataset.grid));
    dialog.showModal();
}
</script>
</html>\n`;
}

async function refresh() {
    const files = await buildSlices(readDesign());
    let updated = 0;
    for (const [name, bytes] of files) {
        const file = path.join(output, name);
        if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) continue;
        fs.mkdirSync(path.dirname(file), { recursive:true });
        fs.writeFileSync(file, bytes);
        updated++;
    }
    console.log('设计切图共 ' + (files.size - 2) + ' 张，更新 ' + updated + ' 个文件。\n' + output);
}

if (require.main === module) refresh().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
module.exports = { buildSlices };

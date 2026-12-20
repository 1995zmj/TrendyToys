'use strict';

// 只渲染一套主立绘的待机首帧。默认写入 work，确认构图后用 --install 更新客户端。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { PNG } = require('./png.cjs');
const { root, write, json } = require('./theme.cjs');
const { imageMeta } = require('../../client/tools/ui-meta.js');
const charRoot = path.resolve(root, '../client/assets/bundle/Char');
const usage = 'node ui-design/tools/wish-avatar.cjs charXXXXYY [--x=-9] [--y=214] [--width=200] [--eye=0.53] [--install]';
const size = 256, scale = 4, side = size * scale;

async function loadRuntime() {
    const version = require('../../client/package.json').creator.version;
    const editor = process.env.COCOS_CREATOR || path.join(process.env.ProgramData || 'C:/ProgramData', 'cocos/editors/Creator', version);
    const dir = /\.exe$/i.test(editor) ? path.dirname(editor) : editor;
    const wasm = path.join(dir, 'resources/resources/3d/engine/native/external/emscripten/spine/4.2/spine.wasm');
    assert(fs.existsSync(wasm) && fs.existsSync(wasm + '.js'),
        '找不到 ' + wasm + '，请将 COCOS_CREATOR 指向 CocosCreator.exe 或该文件所在目录');
    const source = fs.readFileSync(wasm + '.js').toString('base64');
    const factory = (await import('data:text/javascript;base64,' + source)).default;
    const runtime = await factory({ wasmBinary: fs.readFileSync(wasm) });
    runtime.SpineWasmUtil.spineWasmInit();
    return runtime;
}

async function render(skin, crop) {
    const file = path.join(charRoot, skin.skeleton);
    const binary = fs.readFileSync(file);
    const atlas = fs.readFileSync(file.replace(/\.skel$/, '.atlas'), 'utf8').trim();
    const page = atlas.split(/\r?\n/, 1)[0].trim();
    assert(!/\n\s*\n/.test(atlas) && /^[^/\\:]+\.png$/i.test(page), '仅支持同目录单页 PNG 图集 ' + file);
    const texture = PNG.sync.read(fs.readFileSync(path.join(path.dirname(file), page)));
    const runtime = await loadRuntime();
    const util = runtime.SpineWasmUtil;
    const address = util.createStoreMemory(binary.length);
    let skeleton;
    try {
        runtime.HEAPU8.set(binary, address);
        skeleton = util.createSpineSkeletonDataWithBinary(binary.length, atlas, [page], ['avatar']);
    } finally {
        util.freeStoreMemory();
    }
    assert(skeleton, '无法读取 Spine 4.2 骨骼 ' + file);
    const names = list => Array.from({ length: list.size() }, (_, i) => list.get(i).name);
    assert(names(skeleton.getSkins()).includes(skin.skin), '找不到 Spine 皮肤 ' + skin.skin);
    assert(names(skeleton.getAnimations()).includes(skin.idle), '找不到待机动作 ' + skin.idle);
    const instance = new runtime.SkeletonInstance();
    try {
        instance.initSkeleton(skeleton);
        instance.setPremultipliedAlpha(false);
        instance.setSkin(skin.skin);
        instance.setAnimation(0, skin.idle, false);
        instance.updateAnimation(0);
        const mesh = instance.updateRenderData();
        return rasterize(runtime.HEAPU8, mesh, texture, crop);
    } finally {
        instance.destroy();
    }
}

// Creator 无双色着色的顶点格式为 position.xyz、uv.xy、RGBA8。按引擎提交顺序绘制三角形。
function rasterize(heap, mesh, { data, width, height }, crop) {
    const coords = new Float32Array(heap.buffer, mesh.vPtr, mesh.vCount * 6);
    const indices = new Uint16Array(heap.buffer, mesh.iPtr, mesh.iCount);
    const vertices = Array.from({ length: mesh.vCount }, (_, i) => {
        const p = i * 6;
        const color = mesh.vPtr + i * 24 + 20;
        return {
            x: side * (0.5 + (coords[p] - crop.x) / crop.width),
            y: side * (crop.eye - (coords[p + 1] - crop.y) / crop.width),
            u: coords[p + 3] * width - 0.5, v: coords[p + 4] * height - 0.5,
            rgba: heap.subarray(color, color + 4),
        };
    });
    const pixels = new Float32Array(side * side * 4);
    for (let i = 0; i < indices.length; i += 3) {
        const a = vertices[indices[i]], b = vertices[indices[i + 1]], c = vertices[indices[i + 2]];
        const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))), x1 = Math.min(side, Math.max(a.x, b.x, c.x));
        const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))), y1 = Math.min(side, Math.max(a.y, b.y, c.y));
        const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - a.x, vy = c.y - a.y;
        const det = ux * vy - uy * vx;
        if (Math.abs(det) < 1e-8) continue;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const dx = x + 0.5 - a.x, dy = y + 0.5 - a.y;
            const wb = (dx * vy - dy * vx) / det, wc = (dy * ux - dx * uy) / det, wa = 1 - wb - wc;
            if (wa < 0 || wb < 0 || wc < 0) continue;
            const u = Math.max(0, Math.min(width - 1.00001, wa * a.u + wb * b.u + wc * c.u));
            const v = Math.max(0, Math.min(height - 1.00001, wa * a.v + wb * b.v + wc * c.v));
            const s = u % 1, t = v % 1, src = (Math.floor(v) * width + Math.floor(u)) * 4;
            const dst = (y * side + x) * 4;
            // 双线性采样，先取透明度再混合 RGB。缓冲区保留预乘颜色，避免缩小时产生黑边。
            let alpha;
            for (let ch = 3; ch >= 0; ch--) {
                const p = src + ch, q = p + width * 4;
                const top = (1 - s) * data[p] + s * data[p + 4], bottom = (1 - s) * data[q] + s * data[q + 4];
                const color = ((1 - t) * top + t * bottom) * (wa * a.rgba[ch] + wb * b.rgba[ch] + wc * c.rgba[ch]) / 255;
                if (ch === 3) alpha = color / 255;
                pixels[dst + ch] = (ch === 3 ? 1 : color) * alpha + pixels[dst + ch] * (1 - alpha);
            }
        }
    }
    const image = new PNG({ width: size, height: size });
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const sum = [0, 0, 0, 0], dst = (y * size + x) * 4;
        for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) {
            const src = ((y * scale + j) * side + x * scale + i) * 4;
            for (let ch = 0; ch < 4; ch++) sum[ch] += pixels[src + ch];
        }
        if (!sum[3]) continue;
        for (let ch = 0; ch < 3; ch++) image.data[dst + ch] = Math.round(sum[ch] / sum[3]);
        image.data[dst + 3] = Math.round(255 * sum[3] / (scale * scale));
    }
    assert(image.data.some((v, i) => i % 4 === 3 && v), '取景范围没有可见像素，请检查 face 和裁切参数');
    return PNG.sync.write(image);
}

async function main() {
    const number = { type: 'string' };
    const { positionals, values } = parseArgs({ allowPositionals: true, options: {
        x: number, y: number, width: number, eye: number, install: { type: 'boolean' }, help: { type: 'boolean' },
    } });
    if (values.help) return console.log(usage);
    const [id] = positionals;
    assert(positionals.length === 1 && /^char\d{6}$/.test(id), usage);
    // 新装扮在首次正式导表前还没有头像，只读取插件的临时导出结果。
    const { withTables } = require('../../client/tools/run-excel-to-json');
    const { readWishRoster } = require('../../client/tools/wish-roster');
    const roster = await withTables(dirs => readWishRoster(dirs.PathJsonClient));
    const skin = roster.find(c => c.id === id.slice(0, -2))?.skins.find(s => s.id === id.slice(-2));
    assert(skin, '请先在 config/tables/WishSkin.xlsx 登记并启用 ' + id);
    assert(skin.skeleton === id + '/' + id + '.skel', '主骨骼路径不匹配 ' + id);
    assert(skin.avatar === id + '/avatar.png', '头像路径应为 ' + id + '/avatar.png');
    const crop = {
        x: Number(values.x ?? skin.face?.x), y: Number(values.y ?? skin.face?.y),
        width: Number(values.width ?? 200), eye: Number(values.eye ?? 0.53),
    };
    assert(Object.values(crop).every(Number.isFinite) && crop.width > 0 && crop.eye >= 0 && crop.eye <= 1,
        '坐标必须是数值，--width 必须大于 0，--eye 范围为 0 到 1');
    const bytes = await render(skin, crop);
    const target = values.install ? path.join(charRoot, skin.avatar) : path.join(root, 'work/moontide/avatars', id + '.png');
    if (values.install) {
        const meta = target + '.meta';
        // 已导入的头像保留其 UUID、子资源引用和导入设置。
        if (!fs.existsSync(meta)) write(meta, json(imageMeta('Char/' + skin.avatar, bytes)));
    }
    write(target, bytes);
    console.log(values.install ? '已安装' : '预览', target, crop);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });

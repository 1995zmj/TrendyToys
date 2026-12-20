'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { isDeepStrictEqual } = require('node:util');
const { imageMeta, meta } = require('./ui-meta');

const runtime = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const sharp = require(require.resolve('sharp', { paths: [path.resolve(__dirname, '../../ui-design'), runtime] }));
const root = 'resources/ui/hotupdate/moontide';
const target = path.resolve(__dirname, '../assets', root);

// 旧资源可能由 Creator 分配过 UUID。保留该身份和扩展设置，更新关联引用和图片规格。
function keepIdentity(info, old, file) {
    assert.equal(old.importer, info.importer, file);
    assert.match(old.uuid, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i, file);
    if (info.importer === 'directory') return old;
    info.uuid = old.uuid;
    // Creator 可能将 JPG 排在 JSON 之前，文件集合没变时沿用编辑器顺序。
    if (old.files && isDeepStrictEqual([...old.files].sort(), [...info.files].sort())) info.files = old.files;
    info.userData.redirect = old.uuid + '@6c48a';
    info.userData = { ...old.userData, ...info.userData };
    for (const [id, sub] of Object.entries(info.subMetas)) {
        const existing = old.subMetas?.[id];
        sub.uuid = old.uuid + '@' + id;
        assert.equal(existing?.uuid, sub.uuid, file + ' 子资源 UUID 不匹配');
        sub.userData.imageUuidOrDatabaseUri = id === '6c48a' ? old.uuid : info.userData.redirect;
        sub.userData = { ...existing.userData, ...sub.userData };
        info.subMetas[id] = { ...existing, ...sub };
    }
    info.subMetas = { ...old.subMetas, ...info.subMetas };
    return { ...old, ...info };
}

async function importHotUpdate({ manifest, sources }) {
    const frames = new Map(), changes = new Map();
    const folders = new Set(['']), files = new Set(), uuids = new Set();

    function stageMeta(file, info) {
        const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : null;
        if (old) info = keepIdentity(info, old, file);
        assert.ok(!uuids.has(info.uuid), file + ' UUID 冲突');
        uuids.add(info.uuid);
        if (!isDeepStrictEqual(info, old)) changes.set(file, JSON.stringify(info, null, 2) + '\n');
        return info;
    }

    // 热更新早于 game 包加载。即便设计源图共享，首包内的图片与 UUID 也须独立。
    for (const { id, file, width, height, nineSlice, mipmaps } of manifest.images) {
        assert.match(file, /^(?:[a-z][a-z-]*\/)?[\w-]+\.png$/, '切图路径无效');
        assert.ok(id && !frames.has(id) && !files.has(file.toLowerCase()), '重复切图 ' + file);
        files.add(file.toLowerCase());
        const png = fs.readFileSync(sources.get(file));
        assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', file);
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], file + ' 与清单尺寸不符');

        const background = /^art\/(portrait|landscape)\.png$/.test(file);
        const name = background ? file.replace(/\.png$/, '.jpg') : file;
        const bytes = background ? await sharp(png).jpeg({ quality: 85, mozjpeg: true }).toBuffer() : png;
        const info = imageMeta(root + '/' + name, bytes, background ? { width, height } : null);
        if (mipmaps) info.subMetas['6c48a'].userData.mipfilter = 'linear';
        const frame = info.subMetas.f9941.userData;
        frame.packable = !background && Math.max(width, height) < 1024;
        if (nineSlice) {
            const { left, right, top, bottom } = nineSlice;
            assert.ok([left, right, top, bottom].every(n => Number.isInteger(n) && n >= 0) &&
                left + right < width && top + bottom < height, file + ' 九宫格边距无效');
            Object.assign(frame, { borderLeft: left, borderRight: right, borderTop: top, borderBottom: bottom });
        }

        if (name.includes('/')) folders.add(path.posix.dirname(name));
        const dest = path.join(target, name);
        const image = stageMeta(dest + '.meta', info);
        frames.set(id, image.subMetas.f9941.uuid);
        if (!fs.existsSync(dest) || !bytes.equals(fs.readFileSync(dest))) changes.set(dest, bytes);
    }

    // 所有图片和目录检查通过后再写入，重复同步不改文件时间。
    for (const folder of folders) {
        const key = path.posix.join(root, folder);
        stageMeta(path.join(target, folder) + '.meta', meta(key, 'directory', '1.2.0'));
    }
    for (const folder of folders) fs.mkdirSync(path.join(target, folder), { recursive: true });
    for (const [file, data] of changes) fs.writeFileSync(file, data);
    return frames;
}

module.exports = { importHotUpdate };

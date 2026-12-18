'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { imageMeta, meta } = require('./ui-meta');

const { loadPage } = require('../../ui-design/tools/theme.cjs');
const ui = path.resolve(__dirname, '../assets/bundle/game/ui');
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
// 只作为 UUID 种子，不访问旧目录。迁移后任意一页从零导入也能恢复原 SpriteFrame 引用。
const legacyNamespace = 'home/moontide/common';
const oldSharedKeys = new Set([
    'buttons/controls-round.png', 'buttons/nine-enter.png',
    'icons/icon-gem.png', 'icons/icon-eye.png', 'icons/icon-doll.png', 'decorations/decoration-arrows.png',
]);

function importImages({ manifest, sources }, page = 'home') {
    assert.ok(page === 'home' || page === 'login' || page === 'shared');
    const pageDir = page + '/moontide';
    const validPath = page === 'home' ? /^(controls|decoration|icons|art|overlay)\/[\w-]+\.png$/ : /^[\w-]+\.png$/;
    const frames = new Map(), changes = new Map(), uuids = new Set();
    const folders = new Set(), files = new Set();

    function addMeta(file, info) {
        const old = fs.existsSync(file) ? readJSON(file) : null;
        if (old) {
            assert.equal(old.importer, info.importer, file + ' 资源类型不符');
            assert.match(old.uuid, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i, file);
            info.uuid = old.uuid;
            if (info.importer === 'image') {
                // Creator 可能重新分配过 UUID。保持图片、纹理和 SpriteFrame 的引用关系。
                const texture = info.subMetas['6c48a'], sprite = info.subMetas.f9941;
                texture.uuid = old.uuid + '@6c48a';
                sprite.uuid = old.uuid + '@f9941';
                assert.equal(old.subMetas?.['6c48a']?.uuid, texture.uuid, file);
                assert.equal(old.subMetas?.f9941?.uuid, sprite.uuid, file);
                texture.userData.imageUuidOrDatabaseUri = old.uuid;
                sprite.userData.imageUuidOrDatabaseUri = info.userData.redirect = texture.uuid;
            }
            info.userData = { ...old.userData, ...info.userData };
        }
        assert.ok(!uuids.has(info.uuid), file + ' UUID 冲突');
        uuids.add(info.uuid);
        if (!isDeepStrictEqual(old, info)) changes.set(file, JSON.stringify(info, null, 2) + '\n');
    }

    // 先核对全套图片和 .meta，避免清单有误时写出半套资源。
    for (const { id, file, shared, width, height, nineSlice, mipmaps } of manifest.images) {
        if (page === 'shared') assert.ok(shared, '组件只允许引用共享贴图 ' + file);
        assert.match(file, shared ? /^[a-z][a-z-]*\/[\w-]+\.png$/ : validPath, '切图路径无效');
        assert.ok(id && !frames.has(id) && !files.has(file.toLowerCase()), '重复切图 ' + file);
        files.add(file.toLowerCase());
        const dir = shared ? 'shared' : pageDir;
        const relative = dir + '/' + file;
        folders.add(dir);
        folders.add(path.posix.dirname(relative));
        const bytes = fs.readFileSync(sources.get(file));
        assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a', file);
        const migrated = shared ? oldSharedKeys.has(file) : /^(controls|icons|decoration)\//.test(file);
        // 弹窗沿用迁移前的 UUID 种子，从零导入时也能恢复已有引用。
        const key = file.startsWith('dialog/') ? 'home/moontide/' + file
            : migrated ? legacyNamespace + '/' + path.posix.basename(file) : relative;
        const info = imageMeta(key, bytes);
        if (mipmaps) info.subMetas['6c48a'].userData.mipfilter = 'linear';
        const frame = info.subMetas.f9941.userData;
        assert.deepEqual([frame.width, frame.height], [width, height], file + ' 与清单尺寸不符');
        frame.packable = Math.max(frame.width, frame.height) < 1024;
        if (nineSlice) {
            // 清单已从原图外沿计入 16px 留白，直接作为 Cocos 边距。
            const { left, right, top, bottom } = nineSlice;
            assert.ok([left, right, top, bottom].every(n => Number.isInteger(n) && n >= 0) &&
                left + right < width && top + bottom < height, file + ' 九宫格边距无效');
            Object.assign(frame, { borderLeft:left, borderRight:right, borderTop:top, borderBottom:bottom });
        }
        const dest = path.join(ui, relative);
        addMeta(dest + '.meta', info);
        if (!fs.existsSync(dest) || !bytes.equals(fs.readFileSync(dest))) changes.set(dest, bytes);
        frames.set(id, info.subMetas.f9941.uuid);
    }
    for (const folder of folders) {
        const key = folder === 'shared/dialog' ? 'home/moontide/dialog'
            : folder === 'home/moontide/controls' ? legacyNamespace : folder;
        addMeta(path.join(ui, folder) + '.meta', meta(key, 'directory', '1.2.0'));
    }
    for (const folder of folders) fs.mkdirSync(path.join(ui, folder), { recursive:true });
    for (const [file, data] of changes) fs.writeFileSync(file, data);
    return frames;
}

if (require.main === module) {
    const frames = importImages(loadPage('moontide', 'home'));
    console.log(`月潮星愿已同步大厅及公共切图共 ${frames.size} 张至 ${ui}`);
}

module.exports = { importImages };

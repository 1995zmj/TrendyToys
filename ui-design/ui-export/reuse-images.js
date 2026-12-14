const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

// 仅合并同一目录下的同级页面。首包和单独标为 Bundle 的页面只在页内复用。
function scope(page, folder) {
    if (page === 'hotupdate') return folder;
    const meta = folder + '.meta';
    if (fs.existsSync(meta) && readJson(meta).userData?.isBundle) return folder;
    return path.dirname(folder);
}

function signature(info) {
    const texture = info.subMetas['6c48a'];
    const sprite = info.subMetas.f9941;
    if (!texture || !sprite || sprite.userData.imageUuidOrDatabaseUri !== texture.uuid ||
        texture.userData.imageUuidOrDatabaseUri !== info.uuid) {
        throw new Error('图片缺少有效的纹理或 SpriteFrame 引用 ' + info.uuid);
    }
    // 相同像素但裁边、九宫格、锚点或纹理过滤参数不同的图不能共用。
    const settings = userData => ({ ...userData, imageUuidOrDatabaseUri:undefined });
    return JSON.stringify([{ ...info.userData, redirect:undefined }, settings(texture.userData), settings(sprite.userData)]);
}

// 在合并手工组件之前处理设计器生成的 Sprite，避免改动脚本中的手动绑定。
function reuseImages(target, files) {
    const groups = new Map();
    const refs = new Map();
    const aliases = [];
    const pages = Object.keys(target.folders).sort();
    for (const page of pages) {
        const folder = path.resolve(target.dir, target.folders[page]);
        const group = scope(page, folder);
        const images = Object.keys(files).filter(name => name.startsWith(page + '/images/') && !name.endsWith('.meta'));
        const prefab = path.join(folder, page + '.prefab');
        let priorRefs;
        for (const name of images.sort()) {
            const bytes = files[name];
            const key = name + '.meta';
            const generated = JSON.parse(files[key]);
            const id = generated.subMetas.f9941.uuid;
            const file = path.join(folder, name.slice(page.length + 1));
            const info = fs.existsSync(file + '.meta') ? readJson(file + '.meta') : generated;
            const settings = signature(info);
            const local = info.subMetas.f9941.uuid;
            if (local !== id) {
                // Creator 在复制目录后可能重新分配 UUID。只认内容相同或本页已引用的资源。
                priorRefs ??= new Set(fs.existsSync(prefab) ? readJson(prefab)
                    .filter(o => o.__type__ === 'cc.Sprite').map(o => o._spriteFrame?.__uuid__) : []);
                if (!priorRefs.has(local) && !(fs.existsSync(file) && fs.readFileSync(file).equals(bytes))) {
                    throw new Error('同名图片身份不明，未覆盖 ' + file);
                }
                files[key] = Buffer.from(JSON.stringify(info));
            }
            const hash = createHash('sha256').update(bytes).digest('hex');
            const identity = JSON.stringify([group, hash, settings]);
            const canonical = groups.get(identity);
            if (target.reuseImages && canonical) {
                refs.set(id, canonical.uuid);
                aliases.push({ name, from:canonical.name, size:bytes.length });
                delete files[name];
                delete files[key];
            } else {
                groups.set(identity, { name, uuid:local });
                refs.set(id, local);
            }
        }
    }
    for (const page of pages) {
        const key = page + '/' + page + '.prefab';
        const objects = JSON.parse(files[key]);
        for (const obj of objects) {
            if (obj.__type__ !== 'cc.Sprite') continue;
            const id = obj._spriteFrame.__uuid__;
            if (!refs.has(id)) throw new Error('找不到设计图片 ' + id);
            obj._spriteFrame.__uuid__ = refs.get(id);
        }
        files[key] = Buffer.from(JSON.stringify(objects, null, 2) + '\n');
    }
    return aliases;
}

module.exports = { reuseImages };

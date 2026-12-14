const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { mergePrefab } = require('./merge-prefab');

const parse = data => JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
const read = file => fs.existsSync(file) ? fs.readFileSync(file) : null;
const same = (a, b) => a === b || (a && b && a.equals(b));

function prepare(name, previous, data, target) {
    if (!previous || previous.equals(data)) return data;
    if (name.endsWith('.meta')) {
        const existing = parse(previous);
        const generated = parse(data);
        if (existing.importer !== generated.importer) throw new Error('资源类型不匹配');
        if (generated.importer === 'image') {
            if (!existing.subMetas?.f9941 || existing.subMetas.f9941.uuid !== generated.subMetas.f9941.uuid) {
                throw new Error('图片 SpriteFrame UUID 不匹配，请检查目标目录和原始 .meta');
            }
        }
        // 保留项目内的 UUID、导入参数和自定义设置。图片重新导入时由 Creator 更新尺寸。
        return previous;
    }
    if (name.endsWith('.prefab') && target.mode !== 'REBUILD') {
        const old = parse(previous);
        const merged = mergePrefab(path.basename(name, '.prefab'), old, parse(data));
        return isDeepStrictEqual(old, merged)
            ? previous : Buffer.from(JSON.stringify(merged, null, 2) + '\n');
    }
    return data;
}

function replace(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive:true });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
        fs.writeFileSync(temp, data, { flag:'wx' });
        fs.renameSync(temp, file);
    } finally {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
}

function updateAssets(target, files) {
    const { dir, autoBackup = true, backupRoot = path.join(__dirname, 'dist/backups') } = target;
    const changes = [];
    // 全部页面都通过检查后才备份和写入。所有图片先于引用它们的 Prefab 落盘。
    for (const [name, data] of Object.entries(files)) {
        // 资源键和备份始终按界面 ID 分组，实际目录可以分布在不同磁盘。
        const [first, ...parts] = name.split('/');
        const page = parts.length ? first : path.basename(first, '.meta');
        const folder = path.resolve(dir, target.folders[page]);
        const file = parts.length ? path.join(folder, ...parts) : folder + '.meta';
        const previous = read(file);
        try {
            const next = prepare(name, previous, data, target);
            if (!same(next, previous)) changes.push({ name, file, previous, next });
        } catch (error) {
            throw new Error('未写入任何文件。' + name + ' 合并冲突，' + error.message);
        }
    }
    if (!changes.length) return [];
    changes.sort((a, b) => Number(a.name.endsWith('.prefab')) - Number(b.name.endsWith('.prefab')));
    if (autoBackup && changes.some(change => change.previous)) {
        fs.mkdirSync(backupRoot, { recursive:true });
        const backup = fs.mkdtempSync(path.join(backupRoot, new Date().toISOString().replace(/[:.]/g, '-') + '-'));
        const destinations = {};
        for (const { name, previous, file:original } of changes) {
            if (!previous) continue;
            destinations[name] = original;
            const file = path.join(backup, name);
            fs.mkdirSync(path.dirname(file), { recursive:true });
            fs.writeFileSync(file, previous);
        }
        fs.writeFileSync(path.join(backup, 'destinations.json'), JSON.stringify(destinations, null, 2) + '\n');
        console.log('已备份将被修改的文件  ' + backup);
    }
    const written = [];
    try {
        for (const change of changes) {
            if (!same(read(change.file), change.previous)) throw new Error('文件在导出过程中已变化 ' + change.name);
            replace(change.file, change.next);
            written.push(change);
        }
    } catch (error) {
        for (const { file, previous, next } of written.reverse()) {
            if (!same(read(file), next)) continue;
            if (previous) replace(file, previous);
            else fs.unlinkSync(file);
        }
        throw error;
    }
    return changes.map(change => change.name);
}

module.exports = { updateAssets };

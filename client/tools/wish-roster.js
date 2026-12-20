'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buildRoster } = require('../assets/script/game/wish/WishRoster.ts');

const charRoot = path.resolve(__dirname, '../assets/bundle/Char');

// 导表校验可传入临时目录，同一进程重新导表时始终读取最新文件。
function readTable(name, dir = path.resolve(__dirname, '../assets/bundle/game/config/game')) {
    return JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
}

function readWishRoster(dir, skins = readTable('WishSkin', dir)) {
    return buildRoster(readTable('WishRole', dir), skins, readTable('WishScene', dir));
}

function readWishTables(dir) {
    const skins = readTable('WishSkin', dir);
    return { skins, roster: readWishRoster(dir, skins), pools: readTable('WishPool', dir), rewards: readTable('WishReward', dir) };
}

function resource(file, type, root = charRoot) {
    const source = path.resolve(root, file);
    if (!source.startsWith(root + path.sep) || !fs.existsSync(source)) throw Error('找不到人物资源 ' + file);
    const meta = JSON.parse(fs.readFileSync(source + '.meta', 'utf8'));
    const importer = {
        'sp.SkeletonData': 'spine-data', 'cc.Prefab': 'prefab', 'cc.SpriteFrame': 'sprite-frame', 'cc.JsonAsset': 'json',
    }[type];
    const asset = type === 'cc.SpriteFrame' ? meta.subMetas?.f9941 : meta;
    const uuid = importer && asset?.importer === importer && asset.uuid;
    if (!uuid) throw Error(file + ' 导入类型应为 ' + type);
    return { __uuid__: uuid, __expectedType__: type };
}

// 只登记与目录同名的主立绘。过场动画、分镜以及待补齐的空目录不参与祈愿。
function validateRoster(roster, root = charRoot, { requireAll = false } = {}) {
    const assets = new Map();
    function register(file, type) {
        if (!assets.has(file)) assets.set(file, resource(file, type, root));
    }
    const available = new Set();
    for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
        if (!dir.isDirectory() || !/^char\d{6}$/.test(dir.name)) continue;
        const file = `${dir.name}/${dir.name}.skel`;
        if (fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile()) available.add(file);
    }

    if (!Array.isArray(roster)) throw Error('角色配置须为数组');
    const characters = new Set();
    for (const character of roster) {
        const id = character?.id;
        if (typeof id !== 'string' || !/^char\d{4}$/.test(id)) throw Error('角色 ID 应为 char 加四位数字 ' + id);
        if (characters.has(id)) throw Error('角色 ID 重复 ' + id);
        characters.add(id);
        if (!Array.isArray(character.skins) || !character.skins.length) throw Error('角色缺少皮肤 ' + id);
        const skins = new Set();
        for (const skin of character.skins) {
            const code = skin?.id;
            if (typeof code !== 'string' || !/^\d{2}$/.test(code)) {
                throw Error('皮肤 ID 应为两位数字字符串 ' + id + '/' + code);
            }
            const key = id + code;
            if (skins.has(code)) throw Error('角色皮肤 ID 重复 ' + key);
            skins.add(code);
            const file = `${key}/${key}.skel`;
            if (skin.skeleton !== file) throw Error(`${id}/${code} 应使用 ${file}，当前为 ${skin.skeleton}`);
            if (!available.delete(file)) throw Error('找不到主立绘 ' + file);
            if (typeof skin.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(skin.color)) {
                throw Error('皮肤颜色应为 #rrggbb ' + key);
            }
            if (typeof skin.avatar !== 'string' || !skin.avatar.trim()) throw Error('皮肤缺少头像 ' + key);
            if (!Number.isFinite(skin.face?.x) || !Number.isFinite(skin.face?.y)) throw Error('皮肤面部坐标无效 ' + key);
            register(file, 'sp.SkeletonData');
            register(skin.avatar, 'cc.SpriteFrame');
            if (skin.scene) {
                if (skin.scene !== 'cutscene_' + key) throw Error('场景与装扮不匹配 ' + key);
                const scene = key + '/' + skin.scene + '.skel';
                if (skin.preview) {
                    register(scene, 'sp.SkeletonData');
                    if (skin.preview.background) register(key + '/' + skin.preview.background, 'cc.SpriteFrame');
                } else {
                    // 独立时间轴的资源依赖由专用预制体持有。
                    resource(scene, 'sp.SkeletonData', root);
                }
            }
        }
        register(character.avatar, 'cc.SpriteFrame');
    }
    // 表格中停用的皮肤可以保留在资源目录。盘点全部资源时才检查遗漏。
    if (requireAll && available.size) throw Error('以下主立绘尚未登记到图鉴：' + [...available].sort().join('、'));
    if (!roster.length) throw Error('角色配置为空');
    return assets;
}

module.exports = { resource, validateRoster, readTable, readWishTables, readWishRoster };

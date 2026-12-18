'use strict';

const fs = require('node:fs');
const path = require('node:path');

// 只登记与目录同名的主立绘。过场动画、分镜以及待补齐的空目录不参与祈愿。
function validateRoster(roster, charRoot) {
    const available = new Set();
    for (const dir of fs.readdirSync(charRoot, { withFileTypes: true })) {
        if (!dir.isDirectory() || !/^char\d{6}$/.test(dir.name)) continue;
        const file = `${dir.name}/${dir.name}.skel`;
        if (fs.statSync(path.join(charRoot, file), { throwIfNoEntry: false })?.isFile()) available.add(file);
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
        }
    }
    if (available.size) throw Error('以下主立绘尚未登记到 config/wish-characters.json：' + [...available].sort().join('、'));
    if (!roster.length) throw Error('角色配置为空');
}

module.exports = { validateRoster };

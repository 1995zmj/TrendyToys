'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readExcel = require('read-excel-file/node');
const { validateRoster } = require('./wish-roster');

const source = path.resolve(__dirname, '../../config/tables/Wish.xlsx');
const target = path.resolve(__dirname, '../../config/wish-characters.json');
const timelineSkins = new Set(['char001004', 'char000708']);

// 与 Cards 表共用五行表头。读取字段名，允许策划调整列顺序。
const columns = {
    角色: ['id', 'name', 'title', 'story'],
    皮肤: ['id', 'name', 'enabled', 'weight', 'color', 'skin', 'idle', 'motion',
        'faceX', 'faceY', 'width', 'height', 'centerX', 'centerY'],
    场景: ['id', 'enabled', 'clip', 'background', 'cx', 'cy', 'height', 'zoom'],
};

function records(sheet, rows) {
    const keys = rows[1] || [];
    for (const key of columns[sheet]) {
        if (!keys.includes(key) || keys.indexOf(key) !== keys.lastIndexOf(key)) {
            throw Error(sheet + '表字段缺失或重复 ' + key);
        }
    }
    const result = new Map();
    rows.slice(5).forEach((cells, i) => {
        if (cells.every(value => value == null || value === '')) return;
        const row = Object.fromEntries(columns[sheet].map(key => [key, cells[keys.indexOf(key)]]));
        const pattern = sheet === '角色' ? /^char\d{4}$/ : /^char\d{6}$/;
        if (!pattern.test(row.id)) throw Error(sheet + '表第 ' + (i + 6) + ' 行编号无效 ' + row.id);
        if (result.has(row.id)) throw Error(sheet + '表编号重复 ' + row.id);
        // Excel 下拉框在部分客户端保存为文本，空白仍按错误处理。
        if (row.enabled === '0' || row.enabled === '1') row.enabled = Number(row.enabled);
        if ('enabled' in row && ![0, 1].includes(row.enabled)) throw Error(sheet + '表启用值须为 0 或 1 ' + row.id);
        result.set(row.id, row);
    });
    return result;
}

function requireText(row, ...keys) {
    for (const field of keys) {
        if (typeof row[field] !== 'string' || !row[field].trim()) throw Error(row.id + ' 缺少 ' + field);
    }
}

function buildRoster(sheets) {
    const roles = records('角色', sheets.角色);
    const skins = records('皮肤', sheets.皮肤);
    const scenes = records('场景', sheets.场景);
    for (const role of roles.values()) {
        requireText(role, 'name', 'title', 'story');
        role.skins = [];
    }
    for (const id of scenes.keys()) {
        if (!skins.has(id)) throw Error('场景未关联皮肤 ' + id);
    }
    for (const row of skins.values()) {
        const { id, name, color, weight, skin, idle, motion, faceX, faceY, width, height, centerX, centerY } = row;
        const role = roles.get(id.slice(0, -2));
        if (!role) throw Error('皮肤未关联角色 ' + id);
        if (!row.enabled) continue;
        requireText(row, 'name', 'skin', 'idle', 'color');
        if (motion != null) requireText(row, 'motion');
        if (!Number.isFinite(weight) || weight < 0) throw Error('皮肤权重无效 ' + id);
        if (![width, height, centerX, centerY].every(Number.isFinite) || width <= 0 || height <= 0) {
            throw Error('立绘显示范围无效 ' + id);
        }
        const item = {
            id: id.slice(-2), name, color, weight, avatar: id + '/avatar.png', skeleton: id + '/' + id + '.skel',
            skin, idle, ...(motion && { motion }), face: { x: faceX, y: faceY }, bounds: { width, height, centerX, centerY },
        };
        const scene = scenes.get(id);
        if (scene?.enabled) {
            requireText(scene, 'clip');
            item.scene = 'cutscene_' + id;
            if (scene.clip === 'timeline') {
                if (!timelineSkins.has(id)) throw Error('尚未配置时间轴 ' + id);
            } else {
                const { clip, cx, cy, height, background, zoom } = scene;
                if (![cx, cy, height].every(Number.isFinite) || height <= 0) throw Error('场景取景无效 ' + id);
                if (!Number.isFinite(zoom) || zoom < 1) throw Error('场景背景倍率须不小于 1 ' + id);
                if (background != null && !/^[^/\\:]+\.png$/i.test(background)) throw Error('场景背景文件名无效 ' + id);
                item.preview = { clip, background: background || '', cx, cy, height, zoom };
            }
        }
        role.avatar ??= item.avatar;
        role.skins.push(item);
    }
    const roster = [...roles.values()].filter(role => role.skins.length);
    if (!roster.some(role => role.skins.some(skin => skin.weight > 0))) throw Error('请至少启用一套正权重皮肤');
    return roster;
}

async function readSheets(file = source) {
    const bytes = fs.readFileSync(file);
    const entries = await Promise.all(Object.keys(columns).map(async sheet => [sheet, await readExcel(bytes, { sheet })]));
    return Object.fromEntries(entries);
}

async function sync() {
    const roster = buildRoster(await readSheets());
    validateRoster(roster);
    const json = JSON.stringify(roster, null, 2) + '\n';
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== json) fs.writeFileSync(target, json);
    const { write, wishCatalogPath, wishCatalog } = require('../../ui-design/tools/theme.cjs');
    write(wishCatalogPath, wishCatalog());
    const skins = roster.flatMap(role => role.skins);
    console.log('已导出图鉴', roster.length, '位角色', skins.length, '套皮肤', skins.filter(s => s.scene).length, '个场景');
}

if (require.main === module) sync().catch(error => {
    console.error('[Wish.xlsx]', error.message);
    process.exitCode = 1;
});
module.exports = { readSheets, buildRoster };

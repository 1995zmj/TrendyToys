'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const plugin = 'oops-plugin-excel-to-json';

// 初始化、命令行及 Creator 菜单都使用项目中保存的路径。
function tablePaths() {
    const settings = path.join(root, 'settings/v2/extensions', plugin + '.json');
    const profile = JSON.parse(fs.readFileSync(settings, 'utf8'));
    function resolve(key, base) {
        const value = profile[key];
        if (!value?.startsWith('project://')) throw Error(`配表路径 ${key} 应以 project:// 开头`);
        const dir = path.resolve(root, value.slice('project://'.length));
        const relative = path.relative(path.resolve(root, base), dir);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
            throw Error(`配表路径 ${key} 必须位于 ${base} 目录内`);
        }
        return dir;
    }
    const input = resolve('PathExcel', '../config');
    for (const name of ['WishRole', 'WishSkin', 'WishScene', 'WishPool', 'WishReward', 'PlayerInit', 'Resource', 'PointsExchange']) {
        const file = path.join(input, name + '.xlsx');
        if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw Error('缺少配表 ' + file);
    }
    const outputs = {
        PathJsonClient: resolve('PathJsonClient', 'assets'),
        PathTsClient: resolve('PathTsClient', 'assets'),
        PathJsonServer: resolve('PathJsonServer', '../backend'),
    };
    if (profile.PathTsServer) outputs.PathTsServer = resolve('PathTsServer', '../backend');
    if (outputs.PathJsonClient !== path.join(root, 'assets/bundle/game/config/game')) {
        throw Error('PathJsonClient 与 Oops JsonUtil 的 game 包配表目录不一致');
    }
    if (outputs.PathTsClient !== path.join(root, 'assets/script/config')) {
        throw Error('PathTsClient 与 GameTables 引用的表类目录不一致');
    }
    if (outputs.PathJsonServer !== path.resolve(root, '../backend/src/config/tables')) {
        throw Error('PathJsonServer 必须指向 project://../backend/src/config/tables');
    }
    return { profile, outputs };
}

module.exports = { plugin, tablePaths };

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { core, forScene, sceneIds, source, skinDirectory } = require('./bridge.cjs');

// 只导出播放器需要的字段。轨道按场景定义排序，备注等编辑信息留在工程文件中。
function buildAsset(data, sceneId) {
    const { profile, validateTimeline } = forScene(sceneId);
    validateTimeline(data);
    const { fps, duration, loopStart } = data;
    const tracks = {};
    for (const id of Object.keys(profile.clips)) {
        tracks[id] = data.tracks[id].map(({ frame, clip, fit }) =>
            fit && clip ? { frame, clip, fit } : { frame, clip });
    }
    for (const id of Object.keys(profile.limits)) {
        tracks[id] = data.tracks[id].map(({ frame, ease, values }) => ({ frame, ease, values }));
    }
    const asset = { version: core.timelineVersion, profile: profile.id, fps, duration, loopStart, tracks };
    core.validateAsset(asset, profile);
    return asset;
}

function writeAsset(asset, directory) {
    const { name, skinDirectory } = forScene(asset.profile);
    const contents = JSON.stringify(asset) + '\n';
    const file = path.join(directory ?? skinDirectory, name);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === contents) return [name];

    // 同目录原子替换。客户端 .meta 和预制体的 UUID 绑定始终保留。
    const temp = path.join(path.dirname(file), '.' + name + '.tmp');
    const fd = fs.openSync(temp, 'wx');
    try {
        try { fs.writeFileSync(fd, contents); fs.fsyncSync(fd); }
        finally { fs.closeSync(fd); }
        fs.renameSync(temp, file);
    } catch (error) {
        fs.unlinkSync(temp);
        throw error;
    }
    return [name];
}

function exportRuntime(data, directory, sceneId) {
    return writeAsset(buildAsset(data, sceneId), directory);
}

// 命令行和编辑器共用导出入口，向用户显示相对仓库根目录的文件路径。
function publish(asset, write = writeAsset) {
    const { skinPath, skinDirectory } = forScene(asset.profile);
    return write(asset, skinDirectory).map(file => skinPath + '/' + file);
}

function exportToClient(data, sceneId) {
    return publish(buildAsset(data, sceneId));
}

function exportSaved(args, write = writeAsset) {
    const { values } = parseArgs({ args, options: { scene: { type: 'string', multiple: true } } });
    if (values.scene?.length > 1) throw Error('--scene 只能指定一个场景');
    // 批量导出先校验全部工程，避免某个工程填错后仅更新部分角色。
    const assets = (values.scene ?? sceneIds).map(id => {
        const data = JSON.parse(fs.readFileSync(forScene(id).source, 'utf8'));
        return buildAsset(data, id);
    });
    return assets.flatMap(asset => publish(asset, write));
}

if (require.main === module) {
    try {
        for (const file of exportSaved(process.argv.slice(2))) console.log('已导出 ' + file);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
module.exports = { buildAsset, exportRuntime, exportToClient, exportSaved, source, skinDirectory };

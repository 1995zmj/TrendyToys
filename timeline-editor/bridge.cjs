'use strict';

// 编辑器单向复用客户端的纯数据模块。这里不加载 cc、预制体或游戏组件。
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const coreFile = require.resolve('../client/extensions/timeline-runtime/assets/Timeline.ts');
const core = require(coreFile);
// 只允许加载登记过的场景，路径和脚本均由服务端决定。
const modules = new Map([
    ['char001004', { file: 'FleetTimeline.ts', profile: 'fleet', project: 'projectFleet' }],
    ['char000708', { file: 'RoseTimeline.ts', profile: 'rose', project: 'projectRose' }],
]);
const sceneIds = Object.freeze([...modules.keys()]);
const cache = new Map();

function bind(runtime, profile, project, clouds = []) {
    const { id: sceneId, clips, limits } = profile;
    const { validateTracks, sampleTimeline, keyIndex, timelineFrame, valuesAt } = runtime;
    const validateTimeline = data => {
        if (data?.profile !== undefined && data.profile !== sceneId) throw Error('时间轴场景不匹配 ' + sceneId);
        validateTracks(data, profile);
        if (data.duration > 3600) throw Error('当前编辑器最多支持 3600 帧');
    };
    const sampleScene = (data, frame, width, height) =>
        project(sampleTimeline(data, profile, frame), width, height);
    return { sceneId, profile, validateTimeline, sampleScene, sampleFleet: sampleScene,
        keyIndex, timelineFrame, valuesAt, clips, limits, clouds };
}

// 同一套采样器及场景适配供浏览器预览，和服务端校验使用同一版本。
function moduleUrl(file) {
    const js = stripTypeScriptTypes(fs.readFileSync(file, 'utf8'));
    return 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
}

function forScene(id = sceneIds[0]) {
    if (!modules.has(id)) throw Error('未知场景 ' + id);
    if (cache.has(id)) return cache.get(id);
    const spec = modules.get(id);
    const file = require.resolve('../client/assets/script/game/' + spec.file);
    const adapter = require(file);
    const api = bind(core, adapter[spec.profile], adapter[spec.project], adapter.clouds);
    if (api.sceneId !== id || typeof adapter[spec.project] !== 'function') throw Error('场景配置与编号不匹配 ' + id);
    const name = id + '.timeline.json';
    const skinPath = 'client/assets/bundle/Char/' + id;
    const scene = { ...api, name, skinPath, skinDirectory: path.resolve(__dirname, '..', skinPath),
        source: path.join(__dirname, 'scenes', name),
        browserModule: [
            "import * as runtime from '" + moduleUrl(coreFile) + "';",
            "import * as scene from '" + moduleUrl(file) + "';",
            'export const { ' + Object.keys(api).join(', ') + ' } = (' + bind + ')' +
                '(runtime, scene.' + spec.profile + ', scene.' + spec.project + ', scene.clouds);',
        ].join('\n'),
    };
    cache.set(id, scene);
    return scene;
}

const script = id => forScene(id).browserModule;

// 工程文件按关键帧分行，便于查看 AI 和人工所做的改动。
function encode(data) {
    return JSON.stringify(data, null, 2).replace(/^ {6}\{[^{}]*\}/gm, key =>
        key.replace(/\[\n +/g, '[').replace(/\n +\]/g, ']').replace(/\n +/g, ' ')) + '\n';
}

module.exports = { ...forScene(), core, fleet: forScene().profile, sceneIds, forScene, script, encode };

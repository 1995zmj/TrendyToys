'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { buildAsset, exportRuntime, exportSaved, source: projectFile, skinDirectory } = require('./export-runtime.cjs');
const { core, fleet, sampleFleet, forScene } = require('./bridge.cjs');
const source = require('./scenes/char001004.timeline.json');

test('源工程保留在编辑器中，客户端导出目录与皮肤场景预制体一致', () => {
    const name = fleet.id + '.timeline.json';
    assert.equal(projectFile, path.join(__dirname, 'scenes', name));
    assert.equal(skinDirectory, path.resolve(__dirname, '../client/assets/bundle/Char', fleet.id));
    assert.ok(fs.existsSync(path.join(skinDirectory, 'cutscene_' + fleet.id + '.prefab')));
    const runtime = JSON.parse(fs.readFileSync(path.join(skinDirectory, name), 'utf8'));
    core.validateAsset(runtime, fleet);
});

test('命令行默认导出两个工程，--scene 只选择对应皮肤，非法参数不触发写入', () => {
    const written = [];
    const capture = (asset, directory) => {
        const scene = forScene(asset.profile);
        core.validateAsset(asset, scene.profile);
        assert.equal(scene.source, path.join(__dirname, 'scenes', asset.profile + '.timeline.json'));
        assert.equal(directory, path.resolve(__dirname, '../client/assets/bundle/Char', asset.profile));
        written.push(asset.profile);
        return [scene.name];
    };
    const fleetFile = 'client/assets/bundle/Char/char001004/char001004.timeline.json';
    const roseFile = 'client/assets/bundle/Char/char000708/char000708.timeline.json';
    assert.deepEqual(exportSaved([], capture), [fleetFile, roseFile]);
    assert.deepEqual(exportSaved(['--scene', 'char000708'], capture), [roseFile]);
    for (const args of [['--scene', '../char000708'], ['--scene', 'unknown'], ['--scene'],
        ['--scene', 'char001004', '--scene', 'char000708']]) {
        assert.throws(() => exportSaved(args, capture));
    }
    assert.deepEqual(written, ['char001004', 'char000708', 'char000708']);
});

test('白蔷誓约按自身轨道校验，导出后横竖屏逐帧采样一致，拒绝串用舰队工程', () => {
    const scene = forScene('char000708');
    const project = JSON.parse(fs.readFileSync(scene.source, 'utf8'));
    project.notes = '草稿';
    project.tracks.actor[0].note = '首镜';
    const asset = buildAsset(project, scene.sceneId);
    assert.equal(asset.profile, scene.sceneId);
    assert.equal(asset.notes, undefined);
    assert.equal(asset.tracks.actor[0].note, undefined);
    assert.throws(() => buildAsset(project, fleet.id));
    assert.throws(() => buildAsset(source, scene.sceneId));
    assert.throws(() => buildAsset({ ...project, profile: fleet.id }, scene.sceneId));
    for (const change of [
        data => data.duration = 3601,
        data => data.tracks.actor[0].clip = 'A_cut',
        data => data.tracks.veil[0].values[0] = 101,
        data => delete data.tracks.rose,
    ]) {
        const bad = structuredClone(project);
        change(bad);
        assert.throws(() => buildAsset(bad, scene.sceneId), String(change));
    }
    for (const [width, height] of [[1280, 720], [750, 1334]]) {
        for (let i = 0; i <= project.duration; i++) {
            assert.deepEqual(scene.sampleScene(asset, i, width, height), scene.sampleScene(project, i, width, height));
        }
    }
});

test('导出丢弃编辑器字段，播放结果逐帧匹配，错误版本或场景被拒绝', () => {
    const project = structuredClone(source);
    project.notes = '草稿';
    project.tracks.captain[0].note = '动作';
    project.tracks.landscape[0].note = '构图';
    const asset = buildAsset(project);
    assert.deepEqual(asset, buildAsset(source));
    assert.equal(project.tracks.landscape[0].note, '构图');
    assert.throws(() => core.validateAsset({ ...asset, profile: 'other' }, fleet));
    assert.throws(() => core.validateAsset({ ...asset, version: 999 }, fleet));
    for (const [w, h] of [[1280, 720], [750, 1334]]) {
        for (let frame = 0; frame <= source.duration; frame++) {
            assert.deepEqual(sampleFleet(asset, frame, w, h), sampleFleet(project, frame, w, h));
        }
    }
});

test('重复导出不改文件，错误数据不能覆盖上次有效输出及其 .meta', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'timeline-export-'));
    const file = path.join(directory, 'char001004.timeline.json');
    const meta = file + '.meta';
    t.after(() => {
        for (const item of [file, meta]) if (fs.existsSync(item)) fs.unlinkSync(item);
        fs.rmdirSync(directory);
    });
    fs.writeFileSync(meta, 'creator-uuid');
    assert.deepEqual(exportRuntime(source, directory), [path.basename(file)]);
    const before = fs.readFileSync(file);
    const modified = fs.statSync(file).mtimeMs;
    const draft = structuredClone(source);
    draft.tracks.captain[0].clip = 'unknown';
    assert.throws(() => exportRuntime(draft, directory));
    assert.deepEqual(fs.readFileSync(file), before);
    exportRuntime(source, directory);
    assert.equal(fs.statSync(file).mtimeMs, modified);
    draft.tracks.captain[0].clip = 'A_cut_idle';
    exportRuntime(draft, directory);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), buildAsset(draft));
    assert.equal(fs.readFileSync(meta, 'utf8'), 'creator-uuid');
});

test('通用运行时可独立采样其他场景的数值和动作轨道', () => {
    const profile = { id: 'test', fps: 30, clips: { door: ['', 'open'] },
        limits: { fade: [[0, 1]] }, clipSeconds: { open: 1 } };
    const asset = { profile: profile.id, version: core.timelineVersion, fps: 30, duration: 90, loopStart: 30,
        tracks: {
            door: [{ frame: 0, clip: '' }, { frame: 30, clip: 'open' }],
            fade: [{ frame: 0, values: [0], ease: 'linear' }, { frame: 30, values: [1], ease: 'hold' }],
        } };
    core.validateAsset(asset, profile);
    assert.deepEqual(core.sampleTimeline(asset, profile, 15).values.fade, [.5]);
    assert.equal(core.sampleTimeline(asset, profile, 15).poses.door, null);
    assert.deepEqual(core.sampleTimeline(asset, profile, 105).poses.door, { clip: 'open', time: .5 });
});

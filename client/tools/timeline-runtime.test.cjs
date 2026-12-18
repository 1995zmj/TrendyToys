'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const plugin = path.resolve(__dirname, '../extensions/timeline-runtime');
const { validateAsset, sampleTimeline } = require(path.join(plugin, 'assets/Timeline.ts'));
const { applySpinePose } = require(path.join(plugin, 'assets/SpinePose.ts'));
const pulse = require(path.join(plugin, 'examples/pulse.timeline.json'));
const profile = { id: 'pulse', fps: 30, limits: { scale: [[.1, 3]] }, clips: {}, clipSeconds: {} };

test('Creator 扩展只挂载插件脚本，资源 UUID 齐全且与现有播放器兼容', () => {
    const manifest = require(path.join(plugin, 'package.json'));
    assert.equal(manifest.name, 'timeline-runtime');
    const root = path.resolve(plugin, manifest.contributions['asset-db'].mount.path);
    const ids = new Set();
    for (const file of fs.readdirSync(root).filter(f => f.endsWith('.ts'))) {
        const meta = JSON.parse(fs.readFileSync(path.join(root, file + '.meta')));
        assert.ok(meta.uuid && !ids.has(meta.uuid));
        ids.add(meta.uuid);
        if (file === 'TimelinePlayer.ts') assert.equal(meta.uuid, '56fd531b-1848-89b7-ab48-baff7616865b');
        const source = fs.readFileSync(path.join(root, file), 'utf8');
        for (const [, name] of source.matchAll(/from ['"]([^'"]+)['"]/g)) {
            if (name === 'cc') continue;
            const target = path.resolve(root, name + '.ts');
            assert.ok(target.startsWith(root + path.sep) && fs.existsSync(target), file + ' 引用了外部文件 ' + name);
        }
    }
    assert.ok(ids.size >= 4);
});

test('发布示例的 30 FPS 缩放轨道可独立运行，采样结果不会改动源数据', () => {
    validateAsset(pulse, profile);
    const sample = f => sampleTimeline(pulse, profile, f).values.scale;
    assert.deepEqual([0, 15, 30, 45, 60].map(f => sample(f)[0]), [1, 1.1, 1.2, 1.1, 1]);
    sample(0)[0] = 9;
    assert.equal(sample(0)[0], 1);
    assert.throws(() => sample(Infinity));
});

test('校验第三方配置的轨道冲突、范围、帧率和动作时长', () => {
    assert.throws(() => validateAsset(pulse, { ...profile, clips: { scale: [''] } }));
    assert.throws(() => validateAsset(pulse, { ...profile, limits: { scale: [[3, 1]] } }));
    assert.throws(() => validateAsset({ ...pulse, fps: 0 }, { ...profile, fps: 0 }));
    const data = { ...pulse, tracks: { actor: [{ frame: 0, clip: 'open' }] } };
    const scene = { ...profile, clips: { actor: ['open'] }, limits: {} };
    assert.throws(() => validateAsset(data, scene));
    validateAsset(data, { ...scene, clipSeconds: { open: .5 } });
    const long = { ...pulse, duration: 5400 };
    validateAsset(long, profile);
    assert.equal(sampleTimeline(long, profile, 5415).frame, 15);
});

test('Spine 适配只需骨骼接口，同动作倒拖复用条目，空动作隐藏，采样异常后恢复暂停', () => {
    let current = null, resets = 0;
    const actor = {
        node: { active: false }, paused: true, getCurrent: () => current,
        clearAnimations() { current = null; resets++; },
        setAnimation(track, name, loop) {
            assert.deepEqual([track, loop], [0, false]);
            return current = { animation: { name } };
        },
        updateAnimation(dt) { assert.equal(dt, 0); assert.ok(!this.paused); },
    };
    applySpinePose(actor, { clip: 'wave', time: .8 });
    applySpinePose(actor, { clip: 'wave', time: .2 });
    assert.equal(resets, 1);
    assert.equal(current.trackTime, .2);
    assert.ok(actor.paused && actor.node.active);
    applySpinePose(actor, null);
    assert.ok(!actor.node.active);
    actor.updateAnimation = () => { throw Error('sample'); };
    assert.throws(() => applySpinePose(actor, { clip: 'idle', time: 0 }), /sample/);
    assert.equal(resets, 2);
    assert.ok(actor.paused);
});

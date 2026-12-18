'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sampleFleet, timelineFrame, validateTimeline, valuesAt } = require('./bridge.cjs');
const timeline = require('./scenes/char001004.timeline.json');
const sample = (frame, data = timeline) => sampleFleet(data, frame, 1280, 720);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const cut = Object.fromEntries([...timeline.tracks.captain, ...timeline.tracks.funnel]
    .filter(key => key.clip).map(key => [key.clip, key.frame]));

test('原时间轴有效，拒绝不完整、乱序、越界或类型不符的关键帧', () => {
    validateTimeline(timeline);
    for (const edit of [
        d => d.fps = 0, d => d.loopStart = d.duration, d => delete d.tracks.ship,
        d => d.tracks.clouds.shift(), d => d.tracks.ship[1].frame = 0,
        d => d.tracks.ship[2].frame = 1, d => d.tracks.flash.at(-1).frame = d.duration,
        d => d.tracks.light[1].frame = 1.5, d => d.tracks.mist[0].ease = 'invalid',
        d => d.tracks.landscape[0].values.pop(), d => d.tracks.portrait[0].values[2] = NaN,
        d => d.tracks.flash[0].values[0] = 101, d => d.tracks.captain[0].clip = 'B_cut_02',
        d => d.tracks.funnel[0].clip = 'C_cut', d => d.tracks.captain[0].fit = 'false',
    ]) {
        const copy = structuredClone(timeline);
        edit(copy);
        assert.throws(() => validateTimeline(copy), String(edit));
    }
});

test('插值使用左侧关键帧的曲线，到达右侧时精确切换', () => {
    const copy = structuredClone(timeline);
    for (const [ease, expected] of Object.entries({ linear: 16, smooth: 10, in: 4, out: 28, hold: 0 })) {
        copy.tracks.flash = [{ frame: 0, ease, values: [0] }, { frame: 8, ease: 'hold', values: [64] }];
        assert.deepEqual(valuesAt(copy, 'flash', 2), [expected], ease);
        assert.deepEqual(valuesAt(copy, 'flash', 8), [64], ease);
    }
});

test('炮组原速装配后保持末帧，交接时隐藏，浮点累积误差不推迟切镜', () => {
    const { B_cut_02: start, C_cut: fire } = cut;
    assert.equal(sample(start - .5).poses[0], null);
    assert.deepEqual(sample(start).poses[0], { clip: 'B_cut_02', time: 0 });
    near(sample(start + .5).poses[0].time, .5 / timeline.fps);
    const [funnel, captain] = sample(fire - .5).poses;
    assert.equal(captain.clip, 'B_cut_idle');
    near(funnel.time, 26 / 30);
    assert.deepEqual(sample(fire - 1e-9).poses, [null, { clip: 'C_cut', time: 0 }]);
    assert.deepEqual(sample(timeline.loopStart).poses, [null, { clip: 'loop', time: 0 }]);
});

test('乱序、倒播、低帧率跨切点与重播均能按绝对帧定位', () => {
    const frames = Array.from({ length: timeline.duration }, (_, i) => sample(i));
    const { B_cut_01: open, B_cut_02: load, B_cut_idle: hold, C_cut: fire, loop } = cut;
    for (const f of [loop, hold, open, 0, load - 1, fire + 5, fire, fire - 1, load, 0]) {
        assert.deepEqual(sample(f), frames[f]);
    }
    assert.deepEqual(sample(-1), frames[0]);
    assert.deepEqual(sample(fire + 5).poses, [null, { clip: 'C_cut', time: 5 / timeline.fps }]);
});

test('横竖屏和极端比例都将角色左、下裁边留在画外', () => {
    for (const [w, h] of [[1280, 720], [540, 960], [900, 900], [1920, 540], [360, 1100]]) {
        for (let f = 0; f < timeline.duration; f += .5) {
            const { camera: { x, y, scale } } = sampleFleet(timeline, f, w, h);
            assert.ok(scale > 0 && x - 722 * scale <= -w / 2 + 1e-6 && y - 710 * scale <= -h / 2 + 1e-6,
                `${w}×${h} 第 ${f} 帧`);
        }
    }
});

test('末帧连续回接待机段，多轮循环保留亚帧', () => {
    const { duration, loopStart, tracks } = timeline;
    assert.equal(timelineFrame(timeline, duration), loopStart);
    assert.deepEqual(sample(duration + 27 * (duration - loopStart) + .25), sample(loopStart + .25));
    for (const [id, keys] of Object.entries(tracks)) {
        if (!keys[0].values) continue;
        const start = valuesAt(timeline, id, loopStart);
        valuesAt(timeline, id, duration - .001).forEach((v, i) => near(v, start[i]));
    }
    near(sample(duration - .001).poses[1].time, 4 - .001 / timeline.fps);
});

test('启用适配时拖动切点拉伸动作，镜头与闪光编辑不改变背景或竖屏取景', () => {
    const copy = structuredClone(timeline);
    copy.tracks.captain[0].fit = true;
    copy.tracks.captain[1].frame = Math.floor(cut.B_cut_01 / 2);
    copy.tracks.landscape[0].values[0] += 10;
    copy.tracks.flash[0].values[0] = 80;
    validateTimeline(copy);
    assert.deepEqual(sample(copy.tracks.captain[1].frame / 2, copy).poses[1], { clip: 'A_cut', time: .5 });
    const before = sample(0), after = sample(0, copy);
    near(after.camera.x, before.camera.x - 10 * before.camera.scale);
    assert.equal(after.flash, .8);
    assert.deepEqual(after.layers, before.layers);
    assert.deepEqual(sampleFleet(copy, 0, 720, 1280).camera, sampleFleet(timeline, 0, 720, 1280).camera);
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { forScene } = require('./bridge.cjs');
const { sampleScene } = forScene('char000708');
const project = require('./scenes/char000708.timeline.json');

test('白蔷誓约按镜头轨道拉远，转屏时留住发饰、双手和抬腿动作', () => {
    // Spine 4.2 对应帧的身体网格边界。左右只量肢体，保留竖屏裁掉两侧发梢的空间。
    const poses = [
        [120, -598, 596, -1775, 1106],
        [216, -599, 608, -1803, 1112],
        [270, -700, 745, -1561, 1073],
        [540, -692, 403, -1240, 681],
        [855, -598, 598, -1775, 1081],
    ];
    for (const [w, h] of [[1280, 720], [750, 1334], [2400, 1080], [1080, 2400], [1000, 1000], [1024, 1366]]) {
        for (const [frame, left, right, bottom, top] of poses) {
            const { x, y, scale } = sampleScene(project, frame, w, h).camera;
            assert.ok(left * scale + x >= -w / 2 && right * scale + x <= w / 2, '手臂出画 ' + frame);
            assert.ok(bottom * scale + y >= -h / 2 && top * scale + y <= h / 2, '上下裁切 ' + frame);
        }
    }
});

test('白蔷誓约横竖屏和超长屏背景铺满，来回定位与整轮循环保持同一画面', () => {
    const { loopStart, duration } = project;
    for (const [w, h] of [[1280, 720], [750, 1334], [2400, 1080], [1080, 2400]]) {
        const at = frame => sampleScene(project, frame, w, h);
        for (let i = 0; i < duration; i += 3) {
            const shot = at(i);
            for (const layer of [shot.room, shot.pillow]) {
                assert.ok(layer.width >= w + 2 * Math.abs(layer.x) - 1e-6);
                assert.ok(layer.height >= h + 2 * Math.abs(layer.y) - 1e-6);
            }
            assert.ok(shot.petals.every(p => p.opacity >= 0 && p.opacity <= 1));
        }
        const start = at(loopStart);
        assert.deepEqual(at(duration), start);
        assert.deepEqual(at(duration + 42.5), at(loopStart + 42.5));
        const last = at(duration - .001);
        for (const key of ['room', 'pillow', 'flower', 'camera', 'glow', 'shadow']) {
            for (const field of Object.keys(start[key])) {
                assert.ok(Math.abs(start[key][field] - last[key][field]) < .01, key + '.' + field);
            }
        }
    }
});

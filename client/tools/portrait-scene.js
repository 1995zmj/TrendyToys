'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { element } = require('./moontide-prefab');
const { custom } = require('./prefab-builder');

// 所有普通循环特写共用一个模板。未配专属背景时沿用图鉴背景。
module.exports = function portraitScene({ group, flat, fade, caption, picture }) {
    const bg = picture('Background', 'wish-station', 1280, 720);
    const actor = element('Actor', 1, 1);
    actor.components.push({
        __type__: 'sp.Skeleton', _enabled: true, _cacheMode: 0, _premultipliedAlpha: false,
        loop: true,
    });
    const controls = group('Controls', 0, 0, 0, 0,
        fade('Shade', 154, 1280, '#041536bd', 0, 0, -90),
        group('Back', 0, 0, 150, 80, caption('Text', '‹  返回', 0, 0, 26, 140, '#ffffff', true)));
    const scene = group('PortraitScene', 0, 0, 1280, 720, flat('Base', 1, 1, '#142b47'),
        bg, actor, element('Tap', 1, 1), controls);
    const script = path.resolve(__dirname, '../assets/script/game/view/PortraitScene.ts.meta');
    scene.components.push(custom(JSON.parse(fs.readFileSync(script, 'utf8')).uuid));
    return scene;
};

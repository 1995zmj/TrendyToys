'use strict';

const { element } = require('./moontide-prefab');
const { sprite, custom } = require('./prefab-builder');
const fs = require('node:fs');
const path = require('node:path');

const builders = {
    char001004: { script: 'FleetScene', build: require('./fleet-scene') },
    char000708: { script: 'RoseScene', build: require('./rose-scene') },
};

// 独立分镜共用播放控件和 JSON 绑定。皮肤只定义自己的画面层级。
module.exports = function timelineScene({ name, skin, resource, group, flat, fade, caption }) {
    const spec = builders[name];
    if (!spec) throw Error('未登记时间轴场景 ' + name);
    const script = path.resolve(__dirname, '../assets/script/game/view/' + spec.script + '.ts.meta');
    const player = path.resolve(__dirname, '../extensions/timeline-runtime/assets/TimelinePlayer.ts.meta');
    const data = resource(name + '/' + skin.scene + '.skel', 'sp.SkeletonData');
    function picture(id, file, opacity = 'ff') {
        const image = sprite('#ffffff' + opacity);
        image._spriteFrame = resource(name + '/' + file, 'cc.SpriteFrame');
        return element(id, 1, 1, 0, 0, image);
    }
    function rig(id) {
        const actor = element(id, 1, 1);
        actor.components.push({
            __type__: 'sp.Skeleton', _enabled: true, _cacheMode: 0, _premultipliedAlpha: false,
            _skeletonData: data, defaultSkin: skin.skin, defaultAnimation: '', loop: false,
        });
        return actor;
    }
    const controls = group('Controls', 0, 0, 0, 0,
        fade('Shade', 154, 1280, '#041536bd', 0, 0, -90),
        group('Back', 0, 0, 150, 80, caption('Text', '‹  返回', 0, 0, 26, 140, '#ffffff', true)),
        group('Replay', 0, 0, 150, 80, caption('Text', '重播', 0, 0, 26, 140, '#ffffff', true)));
    const scene = group(skin.scene, 0, 0, 1280, 720,
        ...spec.build({ name, picture, rig, group, flat, fade }),
        element('Tap', 1, 1), controls);
    scene.components.push(custom(JSON.parse(fs.readFileSync(player, 'utf8')).uuid, {
        timeline: resource(name + '/' + name + '.timeline.json', 'cc.JsonAsset'),
    }), custom(JSON.parse(fs.readFileSync(script, 'utf8')).uuid));
    return scene;
};

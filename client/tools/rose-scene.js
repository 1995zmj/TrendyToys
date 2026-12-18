'use strict';

const { element } = require('./moontide-prefab');

module.exports = function roseScene({ name, picture, rig, group, flat, fade }) {
    const image = (id, part) => picture(id, name + '_bg_' + part + '.png');
    const petals = Array.from({ length: 16 }, (_, i) => image('Petal' + i, 'flower_02'));
    return [
        flat('Base', 1, 1, '#311b48'), image('Room', '01'), image('Pillow', '02'),
        group('Far', 0, 0, 0, 0, ...petals.slice(0, 10)),
        group('Camera', 0, 0, 0, 0, rig('Actor')),
        element('Moonlight', 1, 1), fade('Shadow', 100, 1280, '#251232', 0, -310, 90),
        image('Rose', 'flower'),
        group('Near', 0, 0, 0, 0, ...petals.slice(10)), element('Stars', 1, 1),
        flat('Flash', 1, 1, '#ffedf900'),
    ];
};

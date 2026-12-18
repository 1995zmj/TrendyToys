'use strict';

const { element } = require('./moontide-prefab');

module.exports = function fleetScene({ name, picture, rig, group, flat }) {
    const layer = (id, key, opacity) => picture(id, name + ' back' + key + '.png', opacity);
    const clouds = [3, 1, 2, 7, 5, 11, 8, 6, 4, 9, 10].map(i => layer('Cloud' + i, '2-' + i));
    return [
        flat('Base', 1, 1, '#468bc4'), layer('Sky', '2'),
        group('Clouds', 0, 0, 0, 0, ...clouds), layer('Haze', '3', 'af'),
        layer('Guns', '1'), layer('Ship', '1-1'), layer('Flyby', '4'),
        group('Camera', 0, 0, 0, 0, rig('Funnel'), rig('Captain')),
        element('Light', 0, 0), layer('Mist', '3-1', '00'), flat('Flash', 1, 1, '#e0faff00'),
    ];
};

// 用独立的小奖池测试抽取，不依赖线上档期、价格或奖品顺序。
function skin(id, stars = 3) {
    return { id, stars, name: id, skeleton: 'test/actor', skin: 'default', idle: 'idle',
        color: '#5cB6FF', avatar: 'avatars/' + id + '.png', face: { x: -10, y: 260 },
        bounds: { width: 670, height: 1166, centerX: -63, centerY: 153 } };
}

function character(id, skins = [skin('default')]) {
    return { id, name: '角色' + id, avatar: 'avatars/' + id, title: '旅人', story: '乘夜车去看海。', skins };
}

function tables(roster = [character('a', [skin('01'), skin('02', 4), skin('03', 5)])], weights, options) {
    const entries = roster.flatMap(role => role.skins.map(item => role.id + item.id));
    const pool = { name: '测试池', enabled: 1, costId: 'gem', unitCost: 160, pityCount: 0, ...options };
    return { roster, pools: { trial: pool }, rewards: { trial: Object.fromEntries(entries
        .filter(id => !weights || Object.hasOwn(weights, id))
        .map(id => [id, { weight: weights ? weights[id] : 1 }])) } };
}

module.exports = { tables, character, skin };

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');

const assets = resolve(__dirname, '../assets');
const read = path => JSON.parse(readFileSync(resolve(assets, path), 'utf8'));

// 这些路径由页面控制器在运行时绑定，需要在美术重新导出后保持可用。
const pages = {
    hotupdate: {
        base: 'resources/ui',
        nodes: ['downloadCard/barBg/barFill', 'downloadCard/barBg/progressPin',
            'confirmCard/updateBtn', 'retryCard/retryBtn'],
        labels: ['downloadCard/status', 'downloadCard/percent', 'confirmCard/confirmDesc', 'retryCard/retryDesc'],
    },
    login: {
        base: 'bundle/game/ui',
        nodes: ['agreement/check', 'agreement/terms', 'agreement/privacy'],
        labels: ['guest/Text', 'wechat/Text', 'agreement/consent'],
    },
    home: {
        base: 'bundle/game/ui',
        nodes: ['profile/track', 'profile/progress', 'settings', 'daily', 'quests/dot', 'inbox/badge',
            'enter', 'dock/workshop', 'dock/orders', 'dock/packs', 'dock/album', 'order/product',
            'order/count', 'order/rewardCoin', 'order/reward', 'order/rewardPack', 'order/deliver'],
        labels: ['profile/level', 'stamina/energyValue', 'wallet/balance', 'order/orderTitle'],
    },
};

const frames = new Map();
for (const [page, { base }] of Object.entries(pages)) {
    const dir = base + '/' + page + '/images';
    for (const file of readdirSync(resolve(assets, dir)).filter(name => name.endsWith('.meta'))) {
        const meta = read(dir + '/' + file);
        for (const sub of Object.values(meta.subMetas)) {
            if (sub.importer !== 'sprite-frame') continue;
            assert.ok(!frames.has(sub.uuid), '重复的 SpriteFrame UUID ' + sub.uuid);
            frames.set(sub.uuid, base);
        }
    }
}

for (const [page, { base, nodes, labels }] of Object.entries(pages)) {
    test(page + ' 正式页面的节点和图片可在所属资源包内解析', () => {
        const data = read(base + '/' + page + '/' + page + '.prefab');
        const deref = ref => data[ref.__id__];
        function check(path, type) {
            let node = deref(data[0].data);
            for (const name of path.split('/')) {
                const matches = node._children.map(deref).filter(child => child._name === name);
                assert.equal(matches.length, 1, path + ' 路径缺失或重名 ' + name);
                node = matches[0];
            }
            assert.ok(node._components.map(deref).some(c => c.__type__ === type), path + ' 缺少 ' + type);
        }
        check('Background', 'cc.Sprite');
        for (const path of nodes) check(path, 'cc.UITransform');
        for (const path of labels) check(path, 'cc.Label');
        for (const sprite of data.filter(entry => entry.__type__ === 'cc.Sprite')) {
            assert.equal(frames.get(sprite._spriteFrame?.__uuid__), base, deref(sprite.node)._name);
        }
    });
}

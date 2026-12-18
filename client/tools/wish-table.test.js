'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readSheets, buildRoster } = require('./wish-table');
const { WishState } = require('../assets/script/game/WishState.ts');

test('Excel 导出的角色、皮肤、独立场景和离线索引均与客户端一致', async () => {
    const roster = buildRoster(await readSheets());
    assert.deepEqual(roster, require('../../config/wish-characters.json'));
    const state = new WishState({ gem: 0 }, roster);
    assert.deepEqual(state.rates.map(r => r.skin), roster.flatMap(c => c.skins).filter(s => s.weight > 0));
    const { wishCatalogPath, wishCatalog } = require('../../ui-design/tools/theme.cjs');
    assert.equal(require('node:fs').readFileSync(wishCatalogPath, 'utf8').replace(/\r\n/g, '\n'), wishCatalog());
});

// 用固定样例测试策划改表，正式表增删角色和调整顺序时不必改测试。
function fixture() {
    const sheet = (header, ...rows) => [[], header.split(' '), [], [], [], ...rows];
    const skin = (id, on, weight) => [id, id, on, weight, '#ffaaff', 'default', 'rest', null, 0, 0, 160, 290, 0, -5];
    return {
        角色: sheet('name id title story', ['甲','char0002','称号','简介'], ['乙','char0001','称号','简介']),
        皮肤: sheet('id name enabled weight color skin idle motion faceX faceY width height centerX centerY',
            skin('char000109', 1, 1), skin('char000201', 0, 1), skin('char000207', 1, 0), skin('char000202', 1, 1)),
        场景: sheet('id enabled clip background cx cy height zoom',
            ['char000202', 0], ['char000207', 1, 'loop_2', 'bg.png', 0, -5, 42, 1.1]),
    };
}

test('按表格行顺序选择角色和皮肤，保留前导零，单独控制互动、场景与抽取', () => {
    const sheets = fixture();
    const roster = buildRoster(sheets);
    const state = new WishState({ gem: 0 }, roster);
    assert.deepEqual(roster.map(c => c.id), ['char0002', 'char0001']);
    assert.deepEqual(roster[0].skins.map(s => s.id), ['07', '02']);
    assert.equal(roster[0].avatar, 'char000207/avatar.png');
    const focused = state.skinFor('char0002');
    assert.equal(focused.scene, 'cutscene_char000207');
    assert.equal(focused.preview.clip, 'loop_2');
    assert.equal(focused.motion, undefined);
    assert.equal(roster[0].skins[1].scene, undefined);
    assert.deepEqual(state.rates.map(r => r.skin.id), ['02', '09']);
    sheets.皮肤[7][2] = '0';
    assert.equal(buildRoster(sheets)[0].avatar, 'char000202/avatar.png');
    sheets.皮肤[8][2] = 0;
    assert.deepEqual(buildRoster(sheets).map(c => c.id), ['char0001']);
});

test('舰队与白蔷誓约使用各自的时间轴，无需填写循环场景取景', () => {
    const sheets = fixture();
    const ids = ['char001004', 'char000708'];
    for (const id of ids) {
        sheets.角色.push([id, id.slice(0, -2), '称号', '简介']);
        sheets.皮肤.push([id, ...sheets.皮肤[5].slice(1)]);
        sheets.场景.push([id, 1, 'timeline']);
    }
    const roster = buildRoster(sheets);
    for (const id of ids) {
        const role = roster.find(c => c.id === id.slice(0, -2));
        const skin = role.skins.find(s => s.id === id.slice(-2));
        assert.equal(skin.scene, 'cutscene_' + id);
        assert.equal(skin.preview, undefined);
    }
});

test('拒绝重复编号、无效取景、缺失权重和没有资源归属的场景', () => {
    function rejects(change, error) {
        const sheets = fixture();
        change(sheets);
        assert.throws(() => buildRoster(sheets), error);
    }
    rejects(s => s.角色.push(s.角色[5]), /角色表编号重复/);
    rejects(s => s.皮肤.push(s.皮肤[5]), /皮肤表编号重复/);
    rejects(s => s.场景[5][0] = 'char000399', /场景未关联皮肤/);
    rejects(s => s.场景[6][2] = 'timeline', /尚未配置时间轴 char000207/);
    rejects(s => s.皮肤[5][0] = 'char000399', /皮肤未关联角色/);
    rejects(s => s.皮肤[5][2] = 2, /启用值/);
    rejects(s => s.皮肤[5][3] = null, /权重无效/);
    rejects(s => s.皮肤.slice(5).forEach(row => row[3] = 0), /正权重/);
    rejects(s => s.场景[6][3] = '../bg.png', /背景文件名/);
    rejects(s => s.场景[6][6] = 0, /取景无效/);
    rejects(s => s.场景[6][7] = 0.5, /背景倍率/);
});

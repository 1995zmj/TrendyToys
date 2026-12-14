const { test } = require('node:test');
const assert = require('node:assert/strict');
const { format } = require('./server');
const { readDesign, validate } = require('./design');
const { PackPreview } = require('./pack');
const { IslandPreview } = require('./island');

test('两条材料链合成到玩偶，满盘和体力用尽时不消耗资源', () => {
    const {layout}=readDesign();
    const initial=JSON.stringify(layout);
    const island=new IslandPreview(layout);
    assert.equal(island.board.length,20);
    for (const chain of island.chains) {
        for (const [i,item] of chain.entries()) {
            island.board[0]=island.board[1]=item;
            island.move(0,1);
            assert.equal(island.board[1],chain[i+1] || item);
            assert.equal(island.board[0],chain[i+1]?null:item);
        }
    }
    assert.equal(island.points[1],6);
    island.board.fill('cotton');
    const before=island.energy;
    assert.match(island.produce('yarn'),/满/);
    assert.equal(island.energy,before);
    island.move(0,1);
    island.energy=0;
    assert.equal(island.produce('yarn'),'energy');
    assert.equal(island.board[0],null);
    assert.equal(JSON.stringify(layout),initial);
});

test('订单交付扣除实物，奖励、任务和签到不能重复领取', () => {
    const island=new IslandPreview(readDesign().layout);
    const before=island.coins;
    assert.equal(island.submit(1),'workshop');
    assert.equal(island.submit(0),'reward');
    assert.equal(island.board.includes('toy'),false);
    assert.equal(island.submit(0),'已交付');
    assert.equal(island.coins,before+120);
    island.energy=40;
    for (const kind of ['claim','refill','sign']) {
        assert.equal(island.receive(kind,2),'reward');
        const balance=island.energy;
        assert.notEqual(island.receive(kind,2),'reward');
        assert.equal(island.energy,balance);
    }
    assert.equal(island.energy,70);
});

test('额外卡包允许开重复卡，图鉴总数不越界', () => {
    const p=new PackPreview();
    p.bonus=1;
    for (let i=0;i<4;i++) {
        p.act('packs');
        p.act('open');
        p.act('collect');
        assert.equal(p.remaining,3-i);
    }
    assert.equal(p.collected,3);
    assert.equal(p.repeats,1);
    assert.equal(p.act('next'),'home');
});

test('大厅开包入口与三张样卡可用，收集和回看不会重复扣包', () => {
    const {layout} = readDesign();
    const find = (list,id) => list.find(i => i.id === id);
    assert.equal(find(layout.home,'inbox').action,'packs');
    assert.equal(find(find(layout.home,'dock').children,'packs').action,'packs');
    const p = new PackPreview();
    for (const [index,card] of p.cards.entries()) {
        const art = find(layout.pack,card+'Group').children[0];
        const slot = find(find(layout.pack,'collection').children,card+'Slot');
        assert.equal(art.icon,slot.children[0].icon);
        p.act('open');
        p.act('open');
        assert.equal(p.remaining,2-index);
        assert.equal(p.view,card);
        p.act('album');
        p.act('next');
        assert.equal(p.view,card);
        p.act('collect');
        assert.equal(p.collected,index+1);
        p.act(card);
        assert.ok(p.reviewing);
        p.act('collect');
        assert.equal(p.collected,index+1);
        assert.equal(p.act('next'),index===2?'home':'pack');
    }
    assert.equal(p.remaining,0);
    assert.equal(new PackPreview().remaining,3);
});

test('查看旧卡时保留待入册的新卡', () => {
    const p = new PackPreview('bear');
    p.act('album');
    p.act('rabbit');
    p.act('collect');
    p.act('packs');
    assert.equal(p.view,'bear');
    assert.equal(p.collected,1);
    assert.equal(p.remaining,1);
});

test('布局和插画通过检查，保存后可还原每个图层', () => {
    const { layout, files } = readDesign();
    assert.deepEqual(JSON.parse(format(layout)), layout);
    assert.deepEqual(Object.keys(files).sort(), ['craft.png','home.png','icons.png','layout.json','login.png','pack-art.png','pack.png','shops.png']);
});

test('热更新必须保留确认、进度和重试所需的控件', () => {
    const { layout } = readDesign();
    for (const id of ['downloadCard','confirmCard','retryCard']) {
        const copy = structuredClone(layout);
        copy.hotupdate.find(d => d.id === id).children = [];
        assert.throws(() => validate(copy), /热更新缺少/);
    }
});

test('拒绝重复图层、缺失图标和错误属性', () => {
    const { layout } = readDesign();
    for (const [field, value] of Object.entries({
        id: layout.login[0].id, icon: 'missing-icon', w: 0, color: '#xx', action: 'other',
    })) {
        const copy = structuredClone(layout);
        copy.login[1][field] = value;
        assert.throws(() => validate(copy), /login\//);
    }
});

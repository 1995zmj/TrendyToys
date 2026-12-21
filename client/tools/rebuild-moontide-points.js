'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadPage } = require('../../ui-design/tools/theme.cjs');
const { element, pictureFactory, text, savePrefab } = require('./moontide-prefab');
const { nodeRef } = require('./prefab-builder');
const { exportArt, exportExchangeArt } = require('./moontide-points-art');
const { adaptiveLayout } = require('./adaptive-layout');
const { ExchangeBinding } = require('./bindings/pages.cjs');

const white = '#f4f8ff', gold = '#ffe3a6', blue = '#9bdcff', muted = '#a6b9d4';
const block = () => ({ __type__: 'cc.BlockInputEvents', _enabled: true, _id: '' });

function group(name, w, h, x, y, ...children) {
    const entry = element(name, w, h, x, y);
    entry.children = children;
    return entry;
}

function caption(name, value, width, x, y, size, ink, align = 1, bold = true) {
    const node = text(name, value, width, Math.ceil(size * 1.53), x, y, size, ink, { fontWeight: bold ? 700 : 400 });
    node.components[1]._horizontalAlign = align;
    return node;
}

// 原因最长 500 字，独立滚动区保留字号，返回时复用原来的明细和页码。
function transactionDetail(picture, records, header, portrait) {
    const { width } = records;
    const edge = width / 2;
    const body = text('body', '', width, 240, 0, 120, 27, white, { fontWeight: 400 });
    body.components[0]._anchorPoint.y = 1;
    Object.assign(body.components[1], {
        _horizontalAlign: 0, _verticalAlign: 0, _enableWrapText: true, _overflow: 3, _lineHeight: 40,
    });
    const viewport = group('viewport', width, 240, 0, -218, body);
    viewport.components.push(
        { __type__: 'cc.Mask', _enabled: true, _id: '' },
        { __type__: 'cc.ScrollView', _enabled: true, _id: '', horizontal: false, _content: nodeRef(body) });
    const info = (key, label, y) => [
        caption(key + 'Label', label, 144, 72 - edge, y, 25, muted, 0, false),
        caption(key, '', width - 160, 80, y, 26, white, 2, false),
    ];
    const detail = group('detail', width, 750, ...records.pos,
        caption('heading', '变动详情', 220, 110 - edge, header, 31, white, 0),
        picture('credit', 'credit', 64, 64, 32 - edge, 222),
        picture('debit', 'debit', 64, 64, 32 - edge, 222),
        caption('title', '', 194, 181 - edge, 222, 31, white, 0),
        caption('change', '', width - 290, 145, 222, 41, white, 2),
        ...info('time', '变动时间', 144),
        ...info('balance', '余额变化', 89),
        ...info('id', '流水号', 34),
        picture('line', 'line', width, 2, 0, -10, '#58729188'),
        caption('reasonLabel', '变动原因', 200, 100 - edge, -57, 27, gold, 0),
        caption('hint', '上下滑动查看全文', 250, edge - 125, -57, 22, muted, 2, false),
        viewport,
        group('back', 180, 76, edge - (portrait ? 88 : 165), header,
            caption('text', '‹ 返回明细', 180, 0, 0, 27, blue)));
    detail.active = false;
    return detail;
}

function refreshButton(picture, x, y) {
    return group('refresh', 132, 76, x, y, picture('icon', 'refresh', 34, 34, -38, 0),
        caption('text', '刷新', 80, 23, 0, 26, blue));
}

function pageButtons(picture, width, x, y) {
    const edge = width / 2;
    const pager = group('pager', width, 78, x, y,
        group('previous', 176, 80, 88 - edge, 0, picture('base', 'secondary', 176, 72),
            caption('text', '上一页', 152, 0, 0, 27, white)),
        caption('number', '第 1 页', 236, 0, 0, 25, muted, 1, false),
        group('next', 176, 80, edge - 88, 0, picture('base', 'secondary', 176, 72),
            caption('text', '下一页', 152, 0, 0, 27, white)));
    pager.active = false;
    return pager;
}

function prizeCard(picture, portrait, index) {
    const columns = portrait ? 2 : 3;
    const width = portrait ? 310 : 402;
    const edge = width / 2;
    const x = (index % columns - (columns - 1) / 2) * (width + (portrait ? 18 : 22));
    const y = (portrait ? 251 : 128) - Math.floor(index / columns) * (portrait ? 280 : 282);
    const card = group('row' + index, width, 264, x, y,
        picture('base', 'plate', width, 264),
        picture('halo', 'halo', width - 10, 139, 0, 60),
        picture('icon', 'gift', 128, 128, 0, 65),
        picture('tag', 'tag', 82, 34, edge - 50, 101),
        caption('quantity', '', 74, edge - 50, 101, 21, white),
        caption('name', '', width - 30, 0, -23, 29, white),
        caption('price', '', width - 164, -60, -70, 26, gold, 0),
        caption('state', '', width - 164, -60, -103, 21, muted, 0, false),
        group('details', 118, 66, edge - 76, -87,
            picture('base', 'more', 110, 54),
            caption('text', '详情  ›', 99, 0, 0, 24, '#cdeaff')));
    card.active = false;
    return card;
}

function prizeDetail(picture, portrait) {
    const width = portrait ? 636 : 1248;
    const x = portrait ? 0 : 234, artX = portrait ? 0 : -355, artY = portrait ? 259 : 45;
    const image = portrait ? 294 : 362;
    const bodyWidth = portrait ? 580 : 624, bodyHeight = portrait ? 154 : 148;
    const body = text('body', '', bodyWidth, bodyHeight, 0, bodyHeight / 2, 26, '#d2e2fa', { fontWeight: 400 });
    body.components[0]._anchorPoint.y = 1;
    Object.assign(body.components[1], {
        _horizontalAlign: 0, _verticalAlign: 0, _enableWrapText: true, _overflow: 3, _lineHeight: 39,
    });
    const viewport = group('viewport', bodyWidth, bodyHeight, x, portrait ? -212 : -67, body);
    viewport.components.push(
        { __type__: 'cc.Mask', _enabled: true, _id: '' },
        { __type__: 'cc.ScrollView', _enabled: true, _id: '', horizontal: false, _content: nodeRef(body) });
    const controlsY = portrait ? -363 : -222;
    const step = (id, title, side) => group(id, 166, 78, side * (portrait ? 213 : 274), controlsY,
        caption('text', title, 155, 0, 0, 26, blue));
    const priceY = portrait ? -39 : 103;
    const detail = group('detail', width, portrait ? 824 : 546, 0, portrait ? -29 : -13,
        picture('halo', 'halo', portrait ? 574 : 520, portrait ? 315 : 410, artX, artY),
        picture('icon', 'gift', image, image, artX, artY),
        caption('name', '', bodyWidth, x, portrait ? 77 : 213, 39, white),
        caption('quantity', '', bodyWidth, x, portrait ? 22 : 159, 26, '#c6dbf7', 1, false),
        caption('price', '', 322, x + 161 - bodyWidth / 2, priceY, 29, gold, 0),
        caption('state', '', 218, x + bodyWidth / 2 - 109, priceY, 25, muted, 2),
        caption('label', '奖品介绍', 170, x + 85 - bodyWidth / 2, portrait ? -101 : 41, 27, white, 0),
        caption('hint', '上下滑动查看全文', 248, x + bodyWidth / 2 - 124, portrait ? -101 : 41, 21, muted, 2, false),
        viewport, step('previous', '‹  上一件', -1), step('next', '下一件  ›', 1),
        group('back', 224, 80, 0, controlsY, picture('base', 'secondary', 224, 76),
            caption('text', '收起详情', 204, 0, 0, 28, white)));
    detail.active = false;
    return detail;
}

function exchangePage(picture, portrait) {
    const { layout, close } = frame(picture, portrait, true);
    const rowY = portrait ? 436 : 320;
    const hero = group('hero', 285, 62, portrait ? -176 : -480, rowY,
        picture('coin', 'coin', 37, 37, -123, 0),
        caption('label', '当前积分', 108, -42, 0, 24, '#d7eaff', 0, false),
        caption('amount', '—', 128, 82, 0, 33, gold, 0));
    const summary = group('summary', 170, 54, portrait ? 70 : 353, rowY,
        caption('text', '', 170, 0, 0, 22, muted, 1, false));
    const icons = group('icons', 0, 0, 0, 0,
        picture('gift', 'gift', 48, 48, 0, 0, gold),
        ...['energy', 'coin', 'gem', 'cards', 'packs', 'toys'].map(id => picture(id, 'prize-' + id, 48, 48)));
    icons.active = false;
    const list = group('exchange', portrait ? 638 : 1250, portrait ? 824 : 546, 0, 0, icons,
        caption('empty', '暂无可兑换奖品', 540, 0, 0, 29, muted, 1, false),
        ...ExchangeBinding.offers.map((_, i) => prizeCard(picture, portrait, i)));
    const bottom = portrait ? -504 : -337;
    const note = caption('note', '仅供查看，不扣除积分', 320, 0, bottom, 22, muted, 1, false);
    const right = picture('right', 'accent', 78, 25, 198, 0, '#ffffff99');
    right.angle = 180;
    note.children.push(picture('left', 'accent', 78, 25, -198, 0, '#ffffff99'), right);
    layout.children.push(hero, summary, refreshButton(picture, portrait ? 251 : 504, rowY), list,
        pageButtons(picture, 610, 0, bottom), prizeDetail(picture, portrait), note, close);
    return layout;
}

function frame(picture, portrait, exchange) {
    const title = exchange ? '积分兑换清单' : '我的积分';
    const layout = element('Layout', portrait ? 750 : 1440, portrait ? 1200 : 840);
    const shade = picture('shade', 'scrim', 2400, 2400);
    shade.components.push(block());
    const panel = exchange ? picture('panel', 'panel', portrait ? 704 : 1350, portrait ? 1156 : 784)
        : picture('panel', 'panel', portrait ? 686 : 1350, portrait ? 1120 : 770);
    panel.components.push(block());
    const center = portrait || exchange ? 0 : -410;
    const titleY = exchange ? (portrait ? 518 : 320) : (portrait ? 502 : 306);
    const offset = 87 + title.length * 20;
    const rightMark = picture('right', 'accent', 93, 30, offset, 0);
    rightMark.angle = 180;
    const heading = group('heading', 530, 72, center, titleY,
        picture('left', 'accent', 93, 30, -offset, 0),
        caption('title', title, 272, 0, 0, 40, gold), rightMark);
    layout.children.push(shade, panel, heading);
    const close = group('close', 86, 86, portrait ? 286 : 618, exchange ? titleY : (portrait ? 502 : 307),
        picture('icon', 'close', 60, 60));
    return { layout, close };
}

function historyPage(picture, portrait) {
    const { layout, close } = frame(picture, portrait, false);
    const width = portrait ? 604 : 726;
    const x = portrait ? 0 : 242, y = portrait ? -140 : 0;
    const header = portrait ? 318 : 307, bottom = portrait ? -344 : -320;
    const refreshX = width / 2 - (portrait ? 60 : 145);
    const hero = portrait
        ? group('hero', 620, 208, 0, 346, picture('card', 'wide', 620, 208),
            caption('label', '当前积分', 320, -118, 42, 28, '#d7eaff', 1, false),
            caption('amount', '—', 350, -118, -28, 68, '#fff1bf'))
        : group('hero', 452, 542, -410, -38, picture('card', 'tall', 452, 542),
            caption('label', '当前积分', 320, 0, -114, 30, '#d7eaff', 1, false),
            caption('amount', '—', 380, 0, -182, 68, '#fff1bf'));
    layout.children.push(hero);
    const edge = width / 2;
    const records = group('records', width, 750, x, y,
        caption('title', '积分明细', 156, 78 - edge, header, 31, white, 0),
        group('openExchange', 220, 76, 290 - edge, header,
            picture('base', 'secondary', 216, 62),
            picture('icon', 'gift', 34, 34, -74, 0, gold),
            caption('text', '兑换清单  ›', 148, 23, 0, 26, gold)),
        caption('status', '', 236, 0, bottom, 22, '#ffbfa8', 1, false),
        refreshButton(picture, refreshX, header));
    for (let i = 0; i < 5; i++) {
        const row = group('entry' + i, width, 106, 0, portrait ? 220 - i * 110 : 202 - i * 106,
            picture('credit', 'credit', 64, 64, 32 - edge, 0),
            picture('debit', 'debit', 64, 64, 32 - edge, 0),
            caption('description', '', 208, 188 - edge, 18, 28, white, 0),
            caption('time', '', 208, 188 - edge, -20, 22, muted, 0, false),
            caption('change', '', width - 448, 80, 0, 32, white, 2),
            group('details', 124, 82, edge - 62, 0, picture('base', 'secondary', 112, 60),
                caption('text', '详情', 96, 0, 0, 25, blue)),
            picture('divider', 'line', width, 1.5, 0, 53, '#58729188'));
        row.active = false;
        records.children.push(row);
    }
    const empty = group('empty', width, 240, 0, 0,
        picture('symbol', 'accent', 176, 54, -56, 43),
        picture('other', 'accent', 176, 54, 56, 43),
        caption('message', '正在加载积分明细…', width, 0, -18, 27, muted, 1, false));
    empty.children[1].angle = 180;
    records.children.push(empty, pageButtons(picture, width, 0, bottom));
    layout.children.push(records, transactionDetail(picture, records, header, portrait), close);
    return layout;
}

async function build() {
    const ui = path.resolve(__dirname, '../assets/bundle/game/ui');
    const assets = new Map(), frames = new Map();
    function add(id, file, config = {}) {
        const meta = JSON.parse(fs.readFileSync(path.join(ui, file + '.meta'), 'utf8'));
        frames.set(id, meta.subMetas.f9941.uuid);
        assets.set(id, config);
    }
    for (const id of await exportArt(path.join(ui, 'points'))) add(id, 'points/' + id + '.png');
    for (const id of await exportExchangeArt(path.join(ui, 'exchange'))) {
        add(['plate', 'halo', 'tag', 'more'].includes(id) ? id : 'prize-' + id, 'exchange/' + id + '.png');
    }
    for (const item of loadPage('moontide', 'home').manifest.images) {
        if (['panel', 'scrim', 'close', 'secondary', 'gift', 'coin'].includes(item.id)) {
            add(item.id, (item.shared ? 'shared/' : 'home/moontide/') + item.file, item);
        }
    }
    add('line', 'shared/wish/prayer-flat.png');
    const picture = pictureFactory(assets, frames);
    for (const [name, page] of [['points', historyPage], ['exchange', exchangePage]]) {
        const root = element(name, 750, 1200);
        root.children.push(adaptiveLayout(page(picture, true), page(picture, false)));
        savePrefab(root);
    }
}

build().catch(error => { console.error(error); process.exitCode = 1; });

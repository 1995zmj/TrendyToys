/*
 * 生成 Oops GUI 窗口预制体（一次性工具，不参与构建）。
 *
 * 每个窗口 prefab 都包含可编辑的节点树（背景、标题、按钮、内容容器），
 * 窗口脚本只负责绑定数据/回调；机台、玩具等强动态内容仍由代码绘制。
 *
 * 用法：node tools/gen-prefabs.js
 */
const fs = require('fs');
const path = require('path');
const {
    uiTransform,
    widget,
    label,
    sprite,
    custom,
    node,
    buildPrefab,
} = require('./prefab-builder');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets/bundle/game/gui/prefab');
const SCRIPT = 'assets/script/game/view';
const UI = 'assets/script/game/ui';

function scriptUuid(tsPath) {
    const meta = JSON.parse(fs.readFileSync(path.join(ROOT, tsPath + '.meta'), 'utf8'));
    return meta.uuid;
}

const UUID = {
    LoginView: scriptUuid(`${SCRIPT}/LoginView.ts`),
    GameView: scriptUuid(`${SCRIPT}/GameView.ts`),
    CollectionView: scriptUuid(`${SCRIPT}/CollectionView.ts`),
    RefillView: scriptUuid(`${SCRIPT}/RefillView.ts`),
    CompleteView: scriptUuid(`${SCRIPT}/CompleteView.ts`),
    GmView: scriptUuid(`${SCRIPT}/GmView.ts`),
    PrefabButton: scriptUuid(`${UI}/PrefabButton.ts`),
    PrefabPanel: scriptUuid(`${UI}/PrefabPanel.ts`),
};

/** 标签节点 */
function labelNode(name, text, fontSize, color, width, height, pos, opts = {}) {
    return node(name, {
        pos,
        width,
        height,
        components: [uiTransform(width, height), label(text, fontSize, color, opts)],
    });
}

/** 空容器节点 */
function container(name, width, height, pos, children = [], components = [], opts = {}) {
    return node(name, {
        pos,
        width,
        height,
        active: opts.active !== false,
        components: [uiTransform(width, height), ...components],
        children,
    });
}

/** 预制体按钮 */
function buttonNode(name, width, height, pos, text, fontSize, opts = {}) {
    const labelWidth = Math.max(20, width - 24);
    const labelHeight = Math.max(20, height - 8);
    return node(name, {
        pos,
        width,
        height,
        active: opts.active !== false,
        components: [uiTransform(width, height), custom(UUID.PrefabButton)],
        children: [
            container('depth', width, height, [0, 0]),
            container('face', width, height, [0, 0], [
                labelNode('label', text, fontSize, opts.labelColor ?? '#FFFFFF', labelWidth, labelHeight, [0, 6], {
                    bold: true,
                }),
            ]),
        ],
    });
}

/** 弹窗面板 */
function panelNode(name, width, height, pos, children) {
    return node(name, {
        pos,
        width,
        height,
        components: [uiTransform(width, height), custom(UUID.PrefabPanel)],
        children: [container('bg', width, height, [0, 0]), ...children],
    });
}

// ---------------------------------------------------------------- 登录

function loginPrefab() {
    const W = 750;
    const H = 1334;
    return node('login', {
        width: W,
        height: H,
        components: [uiTransform(W, H), widget(), custom(UUID.LoginView)],
        children: [
            node('bg', {
                width: W,
                height: H,
                components: [uiTransform(W, H), widget(), sprite('#FFF6E5')],
            }),
            container('decor', W, H, [0, 0]),
            container('hero', W, H, [0, 0]),
            node('title', {
                pos: [0, 539],
                width: 620,
                height: 112,
                components: [uiTransform(620, 112)],
                children: [
                    labelNode('titleLabel', '潮玩抓抓乐', 62, '#FFFFFF', 600, 100, [0, 2], { bold: true }),
                ],
            }),
            labelNode('subtitle', 'T R E N D Y   T O Y S', 21, '#2B2A33', 600, 50, [0, 465], {
                bold: true,
            }),
            node('tag', {
                pos: [0, 417],
                width: 380,
                height: 48,
                components: [uiTransform(380, 48)],
                children: [
                    labelNode('tagLabel', '抓娃娃 · 集图鉴 · 赢金币', 20, '#2B2A33', 360, 44, [0, 1], {
                        bold: false,
                    }),
                ],
            }),
            node('card', {
                pos: [0, -387],
                width: 666,
                height: 430,
                components: [uiTransform(666, 430)],
                children: [
                    labelNode('cardTitle', '开始收集', 36, '#2B2A33', 600, 70, [0, 160]),
                    labelNode('cardSub', '登录后保存图鉴与金币进度', 21, '#6E6A78', 600, 50, [0, 122], {
                        bold: false,
                    }),
                    buttonNode('loginBtn', 540, 92, [0, 48], '微信一键登录', 30),
                    buttonNode('guestBtn', 540, 84, [0, -52], '游客试玩', 28),
                    labelNode('error', '', 18, '#E8503F', 600, 40, [0, -120], { bold: false }),
                    labelNode('agreement', '登录即表示同意《用户协议》与《隐私政策》', 15, '#6E6A78', 640, 36, [0, -178], {
                        bold: false,
                    }),
                ],
            }),
        ],
    });
}

// ---------------------------------------------------------------- 图鉴

function collectionPrefab() {
    const W = 660;
    const H = 880;
    return node('collection', {
        width: 750,
        height: 1334,
        components: [uiTransform(750, 1334), widget(), custom(UUID.CollectionView)],
        children: [
            panelNode('panel', W, H, [0, 12], [
                labelNode('title', '潮玩图鉴', 42, '#2B2A33', 600, 80, [0, 368]),
                labelNode('subtitle', '第 1 轮 · 已收集 0/8', 22, '#6E6A78', 600, 50, [0, 304], { bold: false }),
                container('grid', 620, 460, [0, 0]),
                container('progress', 500, 22, [0, -238]),
                labelNode('hint', '集齐 8 款奖励 200 金币', 21, '#6E6A78', 600, 50, [0, -270], { bold: false }),
                buttonNode('startBtn', 340, 84, [0, -330], '开启新图鉴', 32, {
                    active: false,
                }),
                labelNode('tip', '重复款回收 5 金币 · 金币可在机台继续抓取', 21, '#6E6A78', 620, 50, [0, -316], {
                    bold: false,
                }),
                labelNode('account', '账号：', 19, '#6E6A78', 420, 40, [-96, -405], { bold: false }),
                buttonNode('switchBtn', 190, 48, [206, -405], '切换账号', 20),
                buttonNode('closeBtn', 62, 62, [276, 386], '', 1, { labelColor: '#2B2A33' }),
            ]),
        ],
    });
}

// ---------------------------------------------------------------- 补给

function refillPrefab() {
    const W = 600;
    const H = 460;
    return node('refill', {
        width: 750,
        height: 1334,
        components: [uiTransform(750, 1334), widget(), custom(UUID.RefillView)],
        children: [
            panelNode('panel', W, H, [0, 12], [
                labelNode('title', '金币用完啦', 40, '#2B2A33', 560, 60, [0, 108]),
                labelNode('subtitle', '领取 80 金币，继续抓潮玩', 23, '#6E6A78', 560, 50, [0, 58], {
                    bold: false,
                }),
                container('coin', 160, 160, [0, -28]),
                buttonNode('claimBtn', 330, 92, [0, -158], '领取 80 金币', 30),
                buttonNode('closeBtn', 56, 56, [250, 180], '', 1, { labelColor: '#2B2A33' }),
            ]),
        ],
    });
}

// ---------------------------------------------------------------- 集齐

function completePrefab() {
    const W = 620;
    const H = 700;
    return node('complete', {
        width: 750,
        height: 1334,
        components: [uiTransform(750, 1334), widget(), custom(UUID.CompleteView)],
        children: [
            panelNode('panel', W, H, [0, 12], [
                labelNode('title', '图鉴集齐！', 46, '#2B2A33', 580, 70, [0, 258]),
                container('star', 220, 220, [0, 80]),
                labelNode('subtitle', '第 1 轮全部收集完成', 24, '#6E6A78', 560, 50, [0, -44], {
                    bold: false,
                }),
                labelNode('reward', '图鉴奖励 +200 金币', 28, '#D94F45', 560, 50, [0, -88]),
                buttonNode('newBtn', 340, 90, [0, -166], '开启新图鉴', 30),
                buttonNode('continueBtn', 260, 62, [0, -262], '继续抓', 24, {
                    labelColor: '#2B2A33',
                }),
            ]),
        ],
    });
}

// ---------------------------------------------------------------- GM

function gmPrefab() {
    const W = 620;
    const H = 620;
    return node('gm', {
        width: 750,
        height: 1334,
        components: [uiTransform(750, 1334), widget(), custom(UUID.GmView)],
        children: [
            panelNode('panel', W, H, [0, 12], [
                container('main', W, H, [0, 0], [
                    labelNode('title', 'GM 调试', 38, '#2B2A33', 580, 70, [0, 232]),
                    labelNode('account', '账号：', 20, '#6E6A78', 580, 40, [0, 182], { bold: false }),
                    labelNode('type', '游客账号', 18, '#6E6A78', 580, 36, [0, 152], { bold: false }),
                    labelNode('coin', '当前金币：0', 26, '#2B2A33', 580, 50, [0, 100]),
                    labelNode('error', '', 17, '#6E6A78', 580, 40, [0, -210], { bold: false }),
                    buttonNode('addBtn', 460, 88, [0, 25], '+1000 积分', 30, {
                        labelColor: '#2B2A33',
                    }),
                    buttonNode('deleteBtn', 460, 88, [0, -80], '删除自己的账号', 28),
                    labelNode('hint', '平台账号同时加云端积分；游客只加本机金币。', 16, '#6E6A78', 580, 40, [0, -170], {
                        bold: false,
                    }),
                    buttonNode('closeBtn', 62, 62, [256, 256], '', 1, { labelColor: '#2B2A33' }),
                ]),
                container('confirm', 600, 480, [0, 0], [
                    labelNode('cTitle', '删除账号？', 38, '#2B2A33', 560, 60, [0, 232]),
                    labelNode('cDesc', '会删除云端玩家、身份、余额、流水，并清除本机存档。', 19, '#6E6A78', 540, 60, [0, 150], {
                        bold: false,
                        wrap: true,
                    }),
                    labelNode('cWarn', '此操作不可恢复。', 19, '#E8503F', 560, 40, [0, 112]),
                    labelNode('cError', '', 18, '#E8503F', 560, 40, [0, 30], { bold: false }),
                    buttonNode('confirmBtn', 420, 84, [0, -70], '确认删除', 28),
                    buttonNode('cancelBtn', 420, 72, [0, -165], '取消', 24, {
                        labelColor: '#2B2A33',
                    }),
                ], [], { active: false }),
            ]),
        ],
    });
}

// ---------------------------------------------------------------- 抓娃娃（暂保留运行时 UI）

function gamePrefab() {
    const W = 750;
    const H = 1334;
    const grabBtn = buttonNode('grabBtn', 194, 112, [0, -603], '抓取', 40);
    grabBtn.children.push(
        labelNode('cost', '15 金币', 18, '#FFFFFF', 180, 30, [0, -26], { bold: false })
    );
    return node('game', {
        width: W,
        height: H,
        components: [uiTransform(W, H), widget(), custom(UUID.GameView)],
        children: [
            node('bg', {
                width: W,
                height: H,
                components: [uiTransform(W, H), widget(), sprite('#FFF6E5')],
            }),
            container('decor', W, H, [0, 0]),
            container('machine', W, H, [0, 0]),
            container('hud', W, H, [0, 0], [
                node('title', {
                    pos: [0, 609],
                    width: 380,
                    height: 76,
                    components: [uiTransform(380, 76)],
                    children: [
                        labelNode('titleLabel', '潮玩抓抓乐', 38, '#FFFFFF', 372, 70, [0, 4]),
                    ],
                }),
                node('coinPill', {
                    pos: [-228, 535],
                    width: 230,
                    height: 64,
                    components: [uiTransform(230, 64)],
                    children: [
                        labelNode('coinLabel', '0', 30, '#2B2A33', 140, 50, [8, 8]),
                        labelNode('coinCaption', '金币', 16, '#6E6A78', 100, 30, [28, -18], {
                            bold: false,
                        }),
                    ],
                }),
                node('albumPill', {
                    pos: [210, 535],
                    width: 260,
                    height: 64,
                    components: [uiTransform(260, 64)],
                    children: [
                        labelNode('albumLabel', '图鉴 0/8', 26, '#2B2A33', 200, 50, [22, 1]),
                    ],
                }),
                buttonNode('gmBtn', 78, 50, [325, 623], 'GM', 20, { labelColor: '#FFD166' }),
            ]),
            container('controls', W, H, [0, 0], [
                buttonNode('leftBtn', 150, 96, [-260, -599], '', 1),
                buttonNode('rightBtn', 150, 96, [260, -599], '', 1),
                grabBtn,
            ]),
            container('toast', W, H, [0, 0]),
        ],
    });
}

const WINDOWS = [
    { name: 'login', uuid: 'b1000001-0000-4000-8000-000000000001', root: loginPrefab() },
    { name: 'game', uuid: 'b1000002-0000-4000-8000-000000000002', root: gamePrefab() },
    { name: 'collection', uuid: 'b1000003-0000-4000-8000-000000000003', root: collectionPrefab() },
    { name: 'refill', uuid: 'b1000004-0000-4000-8000-000000000004', root: refillPrefab() },
    { name: 'complete', uuid: 'b1000005-0000-4000-8000-000000000005', root: completePrefab() },
    { name: 'gm', uuid: 'b1000006-0000-4000-8000-000000000006', root: gmPrefab() },
];

function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    for (const win of WINDOWS) {
        const data = buildPrefab(win.name, win.root);
        const prefabPath = path.join(OUT_DIR, `${win.name}.prefab`);
        fs.writeFileSync(prefabPath, JSON.stringify(data, null, 2), 'utf8');
        fs.writeFileSync(
            prefabPath + '.meta',
            JSON.stringify(
                {
                    ver: '1.1.50',
                    importer: 'prefab',
                    imported: true,
                    uuid: win.uuid,
                    files: ['.json'],
                    subMetas: {},
                    userData: { syncNodeName: win.name },
                },
                null,
                2
            ) + '\n',
            'utf8'
        );
        console.log(`generated ${path.relative(ROOT, prefabPath)} (${data.length} objects)`);
    }
}

main();

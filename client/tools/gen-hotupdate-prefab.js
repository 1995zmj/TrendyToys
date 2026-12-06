/*
 * 生成热更新启动页预制体（一次性工具，不参与构建）。
 *
 * prefab 放在 resources 首包，热更管理器在 game 包加载前就能打开它。
 * 用法：node tools/gen-hotupdate-prefab.js
 */
const fs = require('fs');
const path = require('path');
const { uiTransform, widget, label, sprite, custom, node, buildPrefab } = require('./prefab-builder');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets/resources/hotupdate/prefab');
const PREFAB_UUID = 'd1000001-0000-4000-8000-000000000001';
const HOT_UPDATE_VIEW_UUID = 'a1000007-0000-4000-8000-000000000007';
const PREFAB_BUTTON_UUID = 'c1000001-0000-4000-8000-000000000001';

function labelNode(name, text, fontSize, color, width, height, pos, opts = {}) {
    return node(name, {
        pos,
        width,
        height,
        components: [uiTransform(width, height), label(text, fontSize, color, opts)],
    });
}

function buttonNode(name, width, height, pos, text, fontSize) {
    return node(name, {
        pos,
        width,
        height,
        components: [uiTransform(width, height), custom(PREFAB_BUTTON_UUID)],
        children: [
            node('depth', {
                width,
                height,
                components: [uiTransform(width, height)],
            }),
            node('face', {
                width,
                height,
                components: [uiTransform(width, height)],
                children: [
                    labelNode('label', text, fontSize, '#FFFFFF', width - 24, height - 8, [0, 6], {
                        bold: true,
                    }),
                ],
            }),
        ],
    });
}

function hotUpdatePrefab() {
    const W = 750;
    const H = 1334;
    return node('hotupdate', {
        width: W,
        height: H,
        components: [uiTransform(W, H), widget(), custom(HOT_UPDATE_VIEW_UUID)],
        children: [
            node('bg', {
                width: W,
                height: H,
                components: [uiTransform(W, H), widget(), sprite('#FFF6E5')],
            }),
            labelNode('title', '潮玩抓抓乐', 54, '#E8503F', 620, 80, [0, 430], { bold: true }),
            labelNode('subtitle', '正在准备游戏资源', 24, '#6E6A78', 560, 50, [0, 350]),
            labelNode('status', '正在检查更新…', 28, '#2B2A33', 620, 60, [0, 90], { bold: true }),
            node('barBg', {
                pos: [0, 0],
                width: 460,
                height: 18,
                components: [uiTransform(460, 18)],
            }),
            node('barFill', {
                pos: [-230, 0],
                width: 0,
                height: 18,
                anchor: [0, 0.5],
                components: [uiTransform(0, 18, 0, 0.5)],
            }),
            labelNode('percent', '0%', 22, '#6E6A78', 200, 40, [0, -60]),
            labelNode('tip', '首次进入需要下载资源，请保持网络畅通', 20, '#6E6A78', 620, 40, [0, -560]),
            buttonNode('retryBtn', 300, 86, [0, -260], '重新加载', 28),
            // 发现新版本时由代码激活：遮罩压住启动页，玩家点“立即更新”后才开始下载
            node('confirmLayer', {
                active: false,
                width: W,
                height: H,
                components: [uiTransform(W, H), widget()],
                children: [
                    node('confirmMask', {
                        width: W,
                        height: H,
                        components: [uiTransform(W, H), widget(), sprite('#1A1A1A99')],
                    }),
                    node('confirmPanel', {
                        width: 640,
                        height: 460,
                        components: [uiTransform(640, 460)],
                        children: [
                            node('panelBg', {
                                width: 640,
                                height: 460,
                                components: [uiTransform(640, 460)],
                            }),
                            labelNode('confirmTitle', '发现新版本', 44, '#E8503F', 560, 70, [0, 140]),
                            labelNode(
                                'confirmDesc',
                                '发现新的游戏资源，点击按钮开始更新',
                                24,
                                '#6E6A78',
                                560,
                                46,
                                [0, 42],
                                { bold: false }
                            ),
                            buttonNode('updateBtn', 320, 88, [0, -110], '立即更新', 30),
                        ],
                    }),
                ],
            }),
        ],
    });
}

function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const data = buildPrefab('hotupdate', hotUpdatePrefab());
    const prefabPath = path.join(OUT_DIR, 'hotupdate.prefab');
    fs.writeFileSync(prefabPath, JSON.stringify(data, null, 2), 'utf8');
    fs.writeFileSync(
        prefabPath + '.meta',
        JSON.stringify(
            {
                ver: '1.1.50',
                importer: 'prefab',
                imported: true,
                uuid: PREFAB_UUID,
                files: ['.json'],
                subMetas: {},
                userData: { syncNodeName: 'hotupdate' },
            },
            null,
            2
        ) + '\n',
        'utf8'
    );
    console.log(`generated ${path.relative(ROOT, prefabPath)} (${data.length} objects)`);
}

main();

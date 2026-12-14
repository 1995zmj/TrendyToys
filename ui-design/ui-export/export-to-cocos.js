const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { readDesign } = require('../editor/design');
const { updateAssets } = require('./update-assets');
const { reuseImages } = require('./reuse-images');
const { compressUuid } = require('../../client/tools/prefab-builder');

const client = path.resolve(__dirname, '../../client/assets');
const launcher = path.join(__dirname, '../导出到Cocos.bat');
const pages = { hotupdate:'热更新', login:'登录页', home:'海岛大厅' };
const scene = 'scenes/island-preview.scene';
const script = 'island-ui/IslandPreview.ts';

// 场景通过 UUID 绑定资源。导出前先核对所有引用，避免生成缺少组件的场景。
function checkPreview(files) {
    const json = name => JSON.parse(files[name].toString('utf8'));
    const meta = name => json('island-ui/' + name + '.meta');
    const objects = json(scene);
    const type = compressUuid(json(script + '.meta').uuid);
    const view = objects.find(item => item.__type__ === type);
    assert.ok(view && objects[view.node.__id__]._components.some(ref => objects[ref.__id__] === view),
        '场景未绑定 IslandPreview 脚本');
    assert.equal(view.layoutAsset.__uuid__, meta('layout.json').uuid, '布局引用已失效');
    for (const name of ['login', 'home', 'icons']) {
        const texture = meta(name + '.png').subMetas['6c48a'];
        assert.ok(texture?.uuid && view[name].__uuid__ === texture.uuid, name + ' 纹理引用已失效');
    }
}

function writeFiles(dir, files) {
    const updated = [];
    for (const [name, data] of Object.entries(files)) {
        const file = path.join(dir, name);
        if (fs.existsSync(file) && data.equals(fs.readFileSync(file))) continue;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, data);
        updated.push(name);
    }
    return updated;
}

// 客户端同步只更新设计数据，保留项目内的脚本、场景和 .meta。
function previewFiles() {
    const { files } = readDesign();
    return Object.fromEntries(['layout.json','icons.png','login.png','home.png'].map(name => [name, files[name]]));
}

function syncClient(assets = client) {
    return writeFiles(path.join(assets, 'island-ui'), previewFiles());
}

// 预览包使用已保存的设计原稿，不要求先同步客户端。
function exportPreview(destination = path.join(__dirname, 'dist/preview/assets')) {
    const files = {};
    const templates = ['island-ui.meta', script, script + '.meta', scene, scene + '.meta'];
    for (const [name, data] of Object.entries(previewFiles())) {
        files['island-ui/' + name] = data;
        templates.push('island-ui/' + name + '.meta');
    }
    for (const name of templates) files[name] = fs.readFileSync(path.join(__dirname, 'preview-template', name));
    checkPreview(files);
    return writeFiles(destination, files);
}

function readTarget(file = launcher) {
    // 双击和 npm 共用 BAT 中的设置。cmd 跳过这几行，路径里的特殊字符按原文读取。
    const text = fs.readFileSync(file, 'utf8');
    function setting(key, fallback) {
        const matches = [...text.matchAll(new RegExp('^' + key + '=(.*)$', 'gm'))];
        if (!matches.length && fallback !== undefined) return fallback;
        const value = matches[0]?.[1].trim();
        assert.ok(matches.length === 1 && value && !value.includes('"'),
            '请在导出到Cocos.bat 中填写一行 ' + key + '，不要加引号');
        return value;
    }
    const dir = path.resolve(path.dirname(file), setting('OUTPUT_DIR'));
    const folders = {};
    for (const page of Object.keys(pages)) {
        const key = page.toUpperCase() + '_FOLDER';
        const value = setting(key).replaceAll('\\', '/');
        const root = path.parse(value).root;
        const parts = value.slice(root.length).split('/').filter(Boolean);
        assert.ok(!/^[a-z]:(?!\/)/i.test(value) && parts.length && parts.every(name =>
            !/[:*?"<>|\x00-\x1f]|[. ]$|\.meta$/i.test(name) &&
            !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)),
            key + ' 需要有效的界面目录，跨出公共根目录请使用绝对路径');
        const folder = path.resolve(dir, value);
        for (const other of Object.values(folders)) {
            const a = folder.toLowerCase() + path.sep;
            const b = other.toLowerCase() + path.sep;
            assert.ok(!a.startsWith(b) && !b.startsWith(a), '两个界面目录不能相同或相互嵌套');
        }
        folders[page] = folder;
    }
    const mode = setting('EXPORT_MODE', 'MERGE').toUpperCase();
    const backup = setting('AUTO_BACKUP', 'true').toLowerCase();
    assert.ok(['MERGE','REBUILD'].includes(mode), 'EXPORT_MODE 仅支持 MERGE 或 REBUILD');
    assert.ok(['true','false'].includes(backup), 'AUTO_BACKUP 仅支持 true 或 false');
    const reuse = setting('REUSE_IMAGES', 'false').toLowerCase();
    assert.ok(['true','false'].includes(reuse), 'REUSE_IMAGES 仅支持 true 或 false');
    return { dir, folders, mode, autoBackup:backup === 'true', reuseImages:reuse === 'true' };
}

async function exportPrefabs(target = readTarget()) {
    const buildPages = require('./prefabs');
    const files = await buildPages(readDesign());
    const aliases = reuseImages(target, files);
    for (const { name, from } of aliases) console.log('图片复用  ' + name + ' → ' + from);
    return updateAssets(target, files);
}

async function main() {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === '--preview') {
        exportPreview();
        console.log('已导出预览场景到 ' + path.join(__dirname, 'dist/preview/assets'));
        return;
    }
    if (args.length && (args.length !== 1 || args[0] !== '--paths')) {
        throw new Error('用法为 node export-to-cocos.js [--paths | --preview]');
    }
    const target = readTarget();
    console.log('Cocos Creator 导出路径');
    console.log('模式  ' + target.mode + '    自动备份  ' + (target.autoBackup ? '开启' : '关闭'));
    console.log('图片复用  ' + (target.reuseImages ? '开启' : '关闭'));
    if (target.mode === 'REBUILD') console.warn('完全重建会清除 Prefab 中手动添加的节点、组件和绑定。');
    for (const [page, title] of Object.entries(pages)) {
        console.log(title + '  ' + path.join(target.folders[page], page + '.prefab'));
    }
    if (args[0] === '--paths') return;
    const updated = await exportPrefabs(target);
    console.log('Cocos Prefab 导出完成，更新 ' + updated.length + ' 个文件。');
}

if (require.main === module) {
    main().catch(error => {
        console.error('导出失败，' + error.message);
        if (error.code === 'MODULE_NOT_FOUND') console.error('请在 ui-design/ui-export 目录运行 npm ci');
        process.exitCode = 1;
    });
}

module.exports = { exportPrefabs, exportPreview, syncClient, readTarget };

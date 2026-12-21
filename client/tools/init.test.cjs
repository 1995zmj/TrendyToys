'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join, dirname } = require('node:path');
const { spawnSync } = require('node:child_process');

function write(path, data) {
    fs.mkdirSync(dirname(path), { recursive: true });
    fs.writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
}

function packageFiles(dir, name, extra) {
    const pkg = { name, version: '1.0.0', ...extra };
    write(join(dir, 'package.json'), pkg);
    write(join(dir, 'package-lock.json'), { name, version: pkg.version, lockfileVersion: 3, packages: { '': pkg } });
}

test('客户端初始化离线锁定插件并打补丁，普通重跑保留修改，显式升级备份旧版', t => {
    const root = fs.mkdtempSync(join(tmpdir(), 'trendytoys init-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
    const client = join(root, 'client'), upstream = join(root, 'upstream');
    const tools = join(client, 'tools'), installed = join(client, 'extensions/oops-plugin-framework');
    const env = {
        ...process.env, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_TERMINAL_PROMPT: '0',
        npm_config_offline: 'true', npm_config_update_notifier: 'false',
        npm_config_userconfig: join(root, 'npmrc'), npm_config_cache: join(root, 'npm-cache'),
    };
    function run(command, args, cwd, expectedError) {
        const r = spawnSync(command, args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 30000 });
        assert.ifError(r.error);
        assert.equal(r.signal, null);
        assert.equal(r.status, expectedError ? 1 : 0, r.stdout + r.stderr);
        if (expectedError) assert.match(r.stderr, expectedError);
        return r.stdout.trim();
    }
    const git = (...args) => run('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], upstream);
    const init = (update, error) => run(process.execPath, [join(tools, 'init.js'), ...(update ? ['--update'] : [])], root, error);
    const read = path => fs.readFileSync(path, 'utf8').trim();

    // 两个无外部依赖的包。只复制项目配置，所有安装、备份和表格均位于临时目录。
    packageFiles(client, 'trendytoys-client', { creator: { version: '3.8.8' } });
    fs.mkdirSync(join(client, 'assets/bundle/game'), { recursive: true });
    for (const file of ['tools/init.js', 'tools/table-paths.js', 'assets/resources/config.json', 'assets/bundle/game.meta',
        'settings/v2/extensions/oops-plugin-excel-to-json.json']) {
        fs.mkdirSync(dirname(join(client, file)), { recursive: true });
        fs.copyFileSync(join(__dirname, '..', file), join(client, file));
    }
    for (const table of ['WishRole', 'WishSkin', 'WishScene', 'WishPool', 'WishReward']) {
        write(join(root, 'config/tables', table + '.xlsx'), '');
    }
    packageFiles(upstream, 'oops-framework', { main: 'dist/main.js' });
    write(join(upstream, 'src/feature.js'), '// original\n');
    git('init', '-q');
    function commit(version) {
        write(join(upstream, 'dist/main.js'), `module.exports = '${version}';\n`);
        git('add', '.');
        git('commit', '-qm', version);
        return git('rev-parse', 'HEAD');
    }
    // 用本地 Git bundle 作为备用源，取指定提交不依赖远端服务或额外的 shell。
    const first = commit('old');
    git('tag', 'v1');
    const latest = commit('new'), bundle = join(root, 'upstream.bundle');
    git('bundle', 'create', bundle, '--all');
    const plugin = { packageName: 'oops-framework', commit: first,
        repositories: [join(root, 'missing-repo'), bundle], patch: 'demo.patch' };
    const manifest = () => write(join(tools, 'plugins.json'), { 'oops-plugin-framework': plugin });
    manifest();
    write(join(tools, 'patches', plugin.patch), `diff --git a/dist/main.js b/dist/main.js
--- a/dist/main.js
+++ b/dist/main.js
@@ -1 +1 @@
-module.exports = 'old';
+module.exports = 'old-patched';
`);
    init(false, /PlayerInit\.xlsx/);
    write(join(root, 'config/tables/PlayerInit.xlsx'), '');
    init(false, /Resource\.xlsx/);
    write(join(root, 'config/tables/Resource.xlsx'), '');
    init(false, /PointsExchange\.xlsx/);
    write(join(root, 'config/tables/PointsExchange.xlsx'), '');
    init();
    const entry = join(installed, 'dist/main.js'), local = join(installed, 'src/feature.js');
    assert.equal(read(entry), "module.exports = 'old-patched';");
    write(local, '// local edit\n');
    init();
    assert.equal(read(local), '// local edit');
    assert.ok(fs.existsSync(join(client, 'assets/script/config')));
    assert.ok(!fs.existsSync(join(client, '.oops-backups')));
    assert.ok(!fs.existsSync(join(installed, '.git')));
    plugin.artifacts = { 'dist/main.js': 'missing build output' };
    manifest();
    init(false, /dist[\\/]main\.js/);
    assert.equal(read(local), '// local edit');
    delete plugin.artifacts;

    plugin.commit = latest;
    manifest();
    init(false, /plugins:update|--update/);
    assert.equal(read(local), '// local edit');
    init(true, /demo\.patch/); // 旧补丁不适配新版本，更新失败时不得替换当前目录。
    assert.equal(read(entry), "module.exports = 'old-patched';");
    assert.equal(read(local), '// local edit');
    // 即使旧版损坏到无法解析清单，显式修复仍应备份整个目录。
    write(join(installed, 'package.json'), '{');
    delete plugin.patch;
    manifest();
    init(true);
    assert.equal(read(entry), "module.exports = 'new';");
    assert.equal(read(local), '// original');
    const backups = join(client, '.oops-backups');
    const entries = fs.readdirSync(backups, { recursive: true }).filter(p => p.endsWith('feature.js'));
    assert.ok(entries.some(p => read(join(backups, p)) === '// local edit'), '备份中应保留本地修改');

    // 构建插件可以只发布 builder.js，首次安装和重复校验使用相同的清单入口。
    packageFiles(upstream, 'oops-plugin-builder');
    git('mv', 'dist/main.js', 'dist/builder.js');
    git('add', '.');
    git('commit', '-qm', 'builder');
    const builderBundle = join(root, 'builder.bundle');
    git('bundle', 'create', builderBundle, '--all');
    const builder = { packageName: 'oops-plugin-builder', commit: git('rev-parse', 'HEAD'),
        repositories: [builderBundle], entry: 'dist/builder.js' };
    const builderManifest = () => write(join(tools, 'plugins.json'), { 'oops-plugin-builder': builder });
    builderManifest();
    init();
    const dir = join(client, 'extensions/oops-plugin-builder');
    assert.equal(read(join(dir, builder.entry)), "module.exports = 'new';");
    assert.ok(!fs.existsSync(join(dir, 'dist/main.js')));
    init();
    delete builder.entry;
    builderManifest();
    init(false, /dist[\\/]main\.js/);
});

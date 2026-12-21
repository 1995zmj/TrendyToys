'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');

test('Web 预览接受带正斜杠的绝对路径，主包和远程包都能加载', { timeout: 15000 }, async t => {
    const root = fs.mkdtempSync(path.join(tmpdir(), 'trendytoys preview-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
    fs.mkdirSync(path.join(root, 'remote/game'), { recursive: true });
    fs.writeFileSync(path.join(root, 'index.html'), 'app');
    fs.writeFileSync(path.join(root, 'remote/game/config.json'), '{}');

    const probe = net.createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = probe.address().port;
    await new Promise(resolve => probe.close(resolve));

    // 保留 ./，确保非 Windows 平台也能复现挂载根目录未规范化的问题。
    const app = root.split(path.sep).join('/') + '/./';
    const server = spawn(process.execPath, [path.join(__dirname, 'dev-cdn.js'),
        '--preview', '--app', app, '--port', String(port)], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
    t.after(() => server.kill());
    const lines = createInterface({ input: server.stdout });
    for await (const line of lines) {
        if (!line.includes('http://127.0.0.1:')) continue;
        for (const [url, content] of [['/', 'app'], ['/remote/game/config.json', '{}']]) {
            const response = await fetch('http://127.0.0.1:' + port + url);
            assert.equal(response.status, 200, url);
            assert.equal(await response.text(), content);
        }
        return;
    }
    assert.fail('本地预览服务未启动');
});

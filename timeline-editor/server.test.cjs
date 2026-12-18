'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, startEditor } = require('./server.cjs');
const { forScene } = require('./bridge.cjs');
const { buildAsset, exportRuntime } = require('./export-runtime.cjs');

test('重复双击启动脚本时复用服务，等待打开页面，失败时显示实际地址', async t => {
    const server = createServer(undefined, __dirname);
    await once(server.listen(0, '127.0.0.1'), 'listening');
    t.after(() => server.close());
    const port = server.address().port;
    const url = 'http://127.0.0.1:' + port + '/';
    const opened = [];
    const start = (open, launch) => startEditor(createServer(undefined, __dirname), { port, open }, launch);
    const launch = async target => {
        const page = await fetch(target);
        assert.equal(page.status, 200);
        opened.push(target);
    };
    await start(false, launch);
    assert.deepEqual(opened, []);
    await start(true, launch);
    assert.deepEqual(opened, [url]);
    await assert.rejects(start(true, async () => { throw Error('未关联浏览器'); }),
        error => error.message.includes('未关联浏览器') && error.message.includes(url));
});

test('时间轴保存和导出必须同源、通过校验且版本匹配，导出只读取已保存的场景', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trendy-timeline-'));
    const file = path.join(dir, 'timeline.json');
    const source = path.join(__dirname, 'scenes/char001004.timeline.json');
    fs.copyFileSync(source, file);
    const calls = [], files = ['char001004.timeline.json'];
    const server = createServer(file, dir, data => { calls.push(data); return files; });
    t.after(() => {
        server.close();
        fs.unlinkSync(file);
        fs.rmdirSync(dir);
    });
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const api = origin + '/api/timeline';
    const read = await fetch(api);
    const data = await read.json();
    const etag = read.headers.get('etag');
    assert.match(etag, /^"[a-f0-9]{64}"$/);
    const put = (body, headers) => fetch(api, { method: 'PUT', body,
        headers: { origin, 'Content-Type': 'application/json', 'If-Match': etag, ...headers },
    });
    assert.equal((await fetch(origin + '/art/char001004%20back2-1.png', { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(origin + '/art/..%2fpackage.json')).status, 404);
    assert.equal((await fetch(origin + '/server.cjs')).status, 404);
    const staticWrite = await fetch(origin + '/art/char001004.skel', { method: 'PUT', headers: { origin } });
    assert.equal(staticWrite.status, 405);
    assert.equal((await put('{}', { origin: 'https://other.invalid' })).status, 403);
    assert.equal((await put('{}', { 'If-Match': '' })).status, 428);
    assert.equal((await put('x'.repeat(512 * 1024 + 1))).status, 413);
    assert.equal((await put('{')).status, 400);
    assert.equal((await put('{}')).status, 422);
    assert.deepEqual(fs.readFileSync(file), fs.readFileSync(source));

    const code = await (await fetch(origin + '/timeline.js')).text();
    const { validateTimeline, sampleFleet } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
    assert.equal(typeof sampleFleet, 'function');
    data.tracks.landscape[0].values[0]++;
    validateTimeline(data);
    const saved = await put(JSON.stringify(data));
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), data);
    const current = saved.headers.get('etag');
    assert.notEqual(current, etag);
    assert.equal(current, (await fetch(api)).headers.get('etag'));
    assert.equal((await put(fs.readFileSync(source))).status, 412);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), data);
    assert.deepEqual(fs.readdirSync(dir), ['timeline.json']);

    const endpoint = origin + '/api/export';
    const request = (headers, body) => fetch(endpoint, { method: 'POST', body,
        headers: { origin, 'If-Match': current, ...headers },
    });
    assert.equal((await fetch(endpoint)).status, 405);
    assert.equal((await request({ origin: 'https://other.invalid' })).status, 403);
    assert.equal((await request({ 'If-Match': '' })).status, 428);
    assert.equal((await request({ 'If-Match': etag })).status, 412);
    assert.equal((await request({}, JSON.stringify(data))).status, 400);
    assert.equal(calls.length, 0);
    const exported = await request();
    assert.equal(exported.status, 200);
    assert.equal(exported.headers.get('etag'), current);
    assert.deepEqual(await exported.json(), { files });
    assert.deepEqual(calls, [data]);
    fs.writeFileSync(file, '{}');
    const invalid = (await fetch(api)).headers.get('etag');
    assert.equal((await request({ 'If-Match': invalid })).status, 422);
    assert.equal(calls.length, 1);
});

test('同一服务按场景隔离预览脚本、素材、版本号、保存和导出', async t => {
    const ids = ['char001004', 'char000708'];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trendy-scenes-'));
    const files = Object.fromEntries(ids.map(id => [id, path.join(dir, id + '.draft.json')]));
    const server = createServer(files, dir, (data, id) => exportRuntime(data, dir, id));
    t.after(() => {
        server.close();
        for (const file of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, file));
        fs.rmdirSync(dir);
    });
    for (const id of ids) fs.copyFileSync(forScene(id).source, files[id]);
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const get = (endpoint, id) => fetch(origin + endpoint + '?scene=' + id);
    const put = (id, tag, data) => fetch(origin + '/api/timeline?scene=' + id, {
        method: 'PUT', body: JSON.stringify(data), headers: { origin, 'If-Match': tag, 'Content-Type': 'application/json' },
    });
    const publish = (id, tag) => fetch(origin + '/api/export?scene=' + id, {
        method: 'POST', headers: { origin, 'If-Match': tag },
    });
    for (const bad of ['', 'constructor', '__proto__', '..%2Fchar000708', 'char009999']) {
        assert.equal((await get('/api/timeline', bad)).status, 404);
        assert.equal((await publish(bad, 'x')).status, 404);
    }
    assert.equal((await get('/timeline.js', ids.join('&scene='))).status, 400);
    assert.equal((await get('/', ids[1])).status, 200);
    const projects = {}, tags = {};
    for (const id of ids) {
        const scene = forScene(id);
        const response = await get('/api/timeline', id);
        tags[id] = response.headers.get('etag');
        const data = projects[id] = await response.json();
        assert.deepEqual(data, JSON.parse(fs.readFileSync(files[id])));
        const js = await (await get('/timeline.js', id)).text();
        const browser = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
        assert.equal(browser.sceneId, id);
        browser.validateTimeline(data);
        assert.deepEqual(browser.sampleScene(data, 23.5, 540, 960), scene.sampleScene(data, 23.5, 540, 960));
        const atlas = 'cutscene_' + id + '.atlas';
        assert.equal(await (await get('/art/' + atlas, id)).text(),
            fs.readFileSync(path.join(scene.skinDirectory, atlas), 'utf8'));
        const other = ids.find(key => key !== id);
        assert.equal((await get('/art/' + atlas, other)).status, 404);
        assert.equal((await get('/art/..%2F' + other + '%2F' + atlas, id)).status, 404);
    }
    const [fleet, rose] = ids;
    assert.equal((await fetch(origin + '/api/timeline')).headers.get('etag'), tags[fleet]);
    assert.equal((await put(rose, tags[rose], projects[fleet])).status, 422);
    assert.equal((await put(fleet, tags[rose], projects[fleet])).status, 412);
    assert.equal((await publish(fleet, tags[rose])).status, 412);
    assert.equal((await publish(rose, tags[fleet])).status, 412);
    assert.equal(fs.readdirSync(dir).length, 2);
    await Promise.all(ids.map(async id => {
        const data = projects[id];
        data.notes = '新的分镜 ' + id;
        const saved = await put(id, tags[id], data);
        assert.equal(saved.status, 200);
        assert.deepEqual(JSON.parse(fs.readFileSync(files[id])), data);
        assert.equal((await publish(id, tags[id])).status, 412);
        const exported = await publish(id, saved.headers.get('etag'));
        assert.equal(exported.status, 200);
        const name = id + '.timeline.json';
        assert.deepEqual(await exported.json(), { files: [name] });
        const runtime = JSON.parse(fs.readFileSync(path.join(dir, name)));
        assert.equal(runtime.profile, id);
        assert.deepEqual(runtime, buildAsset(data, id));
    }));
    // 模拟外部工具误把同一份内容写到了两个工程，版本仍须相互隔离。
    fs.copyFileSync(files[fleet], files[rose]);
    const a = (await get('/api/timeline', fleet)).headers.get('etag');
    const b = (await get('/api/timeline', rose)).headers.get('etag');
    assert.notEqual(a, b);
    assert.equal((await publish(rose, a)).status, 412);
    assert.equal((await publish(rose, b)).status, 422);
});

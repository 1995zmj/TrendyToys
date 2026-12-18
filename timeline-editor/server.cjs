'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { parseArgs } = require('node:util');
const { once } = require('node:events');
const { sceneIds, forScene, encode } = require('./bridge.cjs');

const { exportToClient } = require('./export-runtime.cjs');
const host = '127.0.0.1';
const limit = 512 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const project = digest(JSON.stringify([__dirname, sceneIds]));
// 即使两个工程内容相同，另一个场景的版本号也不能用于保存或导出。
const tag = (scene, content) => '"' + digest(scene.sceneId + '\n' + content) + '"';
const mime = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
    '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.atlas': 'text/plain', '.wasm': 'application/wasm',
};

function engineDirectory() {
    const version = require('../client/package.json').creator.version;
    const editor = (process.env.COCOS_CREATOR || '').replace(/[\\/]CocosCreator\.exe$/i, '');
    const roots = [process.env.COCOS_ENGINE, ...[editor, 'D:/ProgramData/cocos/editors/Creator/' + version,
        path.join(process.env.ProgramData || 'C:/ProgramData', 'cocos/editors/Creator', version)]
        .filter(Boolean).map(dir => path.join(dir, 'resources/resources/3d/engine'))];
    const engine = roots.filter(Boolean).map(dir => path.join(dir, 'native/external/emscripten/spine/4.2'))
        .find(dir => ['spine.wasm', 'spine.wasm.js'].every(file => fs.existsSync(path.join(dir, file))));
    if (!engine) throw Error('找不到 Spine 4.2 运行库，请设置 COCOS_CREATOR 为 Creator ' + version + ' 的安装目录。');
    return engine;
}

const fail = (status, message) => { throw Object.assign(Error(message), { status }); };

function staticFile(url, engine, art) {
    if (/^\/engine\/spine\.wasm(?:\.js)?$/.test(url)) return path.join(engine, path.basename(url));
    if (/^\/art\/[\w -]+\.(?:png|skel|atlas)$/.test(url)) return path.join(art, path.basename(url));
    if (url === '/') url = '/index.html';
    if (/^\/(?!art\/|engine\/|api\/)(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/.test(url)) {
        return path.join(__dirname, 'public', url);
    }
    fail(404, '没有此资源');
}

function version(req) {
    const expected = req.headers['if-match'];
    if (!expected) fail(428, '缺少版本号，请重新加载');
    return expected;
}

function readVersion(file, expected, scene) {
    const current = fs.readFileSync(file, 'utf8');
    if (tag(scene, current) !== expected) fail(412, '场景或时间轴版本已变化，请重新加载');
    return current;
}

function parse(raw, scene) {
    let data;
    try { data = JSON.parse(raw); }
    catch { fail(400, '无法解析 JSON'); }
    try { scene.validateTimeline(data); }
    catch (error) { fail(422, error.message); }
    return data;
}

async function save(req, file, scene) {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) fail(415, '请提交 JSON');
    const expected = version(req);
    if (Number(req.headers['content-length']) > limit) fail(413, '数据超过 512 KiB');
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
        length += chunk.length;
        if (length > limit) fail(413, '数据超过 512 KiB');
        chunks.push(chunk);
    }
    const content = encode(parse(Buffer.concat(chunks).toString('utf8'), scene));
    if (Buffer.byteLength(content) > limit) fail(413, '数据超过 512 KiB');

    // 独占同目录临时文件，落盘后再次核对磁盘上的版本，再原子替换。
    const temp = path.join(path.dirname(file), '.' + path.basename(file) + '.tmp');
    const fd = fs.openSync(temp, 'wx');
    let replaced = false;
    try {
        try { fs.writeFileSync(fd, content); fs.fsyncSync(fd); }
        finally { fs.closeSync(fd); }
        const current = readVersion(file, expected, scene);
        if (content !== current) {
            fs.renameSync(temp, file);
            replaced = true;
        }
    } finally {
        if (!replaced) fs.unlinkSync(temp);
    }
    return content;
}

function createServer(files, engine = engineDirectory(), exportRuntime = exportToClient) {
    if (typeof files === 'string') files = { [sceneIds[0]]: files };
    return http.createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        try {
            const local = new URL('http://' + host + ':' + req.socket.localPort);
            const origin = req.headers.origin;
            const read = req.method === 'GET' || req.method === 'HEAD';
            if (req.headers.host !== local.host || ((!read || origin) && origin !== local.origin)) {
                fail(403, '只允许本机同源访问');
            }
            const split = req.url.indexOf('?');
            const params = new URLSearchParams(split < 0 ? '' : req.url.slice(split + 1));
            const ids = params.getAll('scene');
            if (ids.length > 1) fail(400, '只能指定一个场景');
            const id = ids[0] ?? sceneIds[0];
            if (!sceneIds.includes(id) || (files && !Object.hasOwn(files, id))) fail(404, '没有此场景');
            const scene = forScene(id);
            const file = files ? files[id] : scene.source;
            let url;
            try { url = decodeURIComponent(split < 0 ? req.url : req.url.slice(0, split)); }
            catch { fail(400, '路径编码错误'); }
            if (url === '/api/export') {
                if (req.method !== 'POST') fail(405, '导出需要 POST 请求');
                if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) {
                    fail(400, '只能导出已保存的时间轴，请勿附带数据');
                }
                const expected = version(req);
                // 导出固定文件。核对版本后同步校验和生成，避免其他保存请求插入。
                const files = exportRuntime(parse(readVersion(file, expected, scene), scene), id);
                res.writeHead(200, { 'Content-Type': mime['.json'], ETag: expected });
                return res.end(JSON.stringify({ files }));
            }
            if (url === '/api/timeline') {
                if (!read && req.method !== 'PUT') fail(405, '请求方法无效');
                const content = req.method === 'PUT' ? await save(req, file, scene) : fs.readFileSync(file, 'utf8');
                res.writeHead(200, { 'Content-Type': mime['.json'], ETag: tag(scene, content), 'X-Scene-Timeline': project });
                return res.end(content);
            }
            if (!read) fail(405, '请求方法无效');
            const name = url === '/timeline.js' ? url : staticFile(url, engine, scene.skinDirectory);
            const content = url === '/timeline.js' ? scene.browserModule : fs.readFileSync(name);
            res.writeHead(200, { 'Content-Type': mime[path.extname(name)] || 'application/octet-stream' });
            res.end(content);
        } catch (error) {
            const code = error.status || ({ ENOENT: 404, EEXIST: 409 })[error.code] || 500;
            if (code === 500) console.error(error);
            const message = error.status ? error.message : code === 404 ? '资源不存在' :
                code === 409 ? '有未完成的保存，请稍后重试' : '时间轴服务异常，请查看控制台';
            res.writeHead(code, { 'Content-Type': mime['.json'] });
            res.end(JSON.stringify({ error: message }));
        }
    });
}

async function openBrowser(url) {
    // start 的第一个空参数是窗口标题。地址仅由本机地址和实际监听端口构成。
    const [command, ...args] = process.platform === 'win32' ? [process.env.ComSpec || 'cmd.exe', '/d', '/c', 'start', ''] :
        [process.platform === 'darwin' ? 'open' : 'xdg-open'];
    const opener = spawn(command, [...args, url], { stdio: 'ignore', windowsHide: true });
    const [code, signal] = await once(opener, 'close');
    if (code !== 0) throw Error(command + ' 退出 ' + (signal || code));
}

async function startEditor(server, values, launch = openBrowser) {
    const port = Number(values.port ?? 7391);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('--port 需要 1 到 65535 之间的整数');
    const origin = 'http://' + host + ':';
    try {
        await once(server.listen(port, host), 'listening');
    } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
        const other = await fetch(origin + port + '/api/timeline', {
            method: 'HEAD', signal: AbortSignal.timeout(1200), redirect: 'error',
        }).catch(() => null);
        if (other?.headers.get('x-scene-timeline') !== project) {
            if (values.port) throw Error('端口已被占用，请用 --port 指定其他端口');
            await once(server.listen(0, host), 'listening');
        }
    }
    const url = origin + (server.address()?.port ?? port) + '/';
    console.log((server.listening ? '场景时间轴 ' : '复用场景时间轴 ') + url);
    if (!values.open) return;
    try {
        await launch(url);
    } catch (error) {
        throw Error('自动打开浏览器失败（' + error.message + '），请手动打开 ' + url);
    }
}

async function main() {
    const { values } = parseArgs({ options: { port: { type: 'string' }, open: { type: 'boolean' } } });
    await startEditor(createServer(), values);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { createServer, startEditor };

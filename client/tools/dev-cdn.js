#!/usr/bin/env node
/*
 * 本地 CDN（零成本热更测试用）。
 *
 * 同时模拟三件事：
 *   1. version.json        http://127.0.0.1:8080/trendytoys/version.json
 *   2. 远程 bundle 资源    http://127.0.0.1:8123/remote/game/...
 *   3. Web 主包            http://127.0.0.1:8080/
 *
 * 默认监听 8080 和 8123，兼容已有热更包。两个端口都指向 cdn/hotupdate。
 * 新测试包需要本机热更时，执行 prepare-web-hot-update.js 并显式指定 --server。
 *
 * 用法：
 *   node tools/publish-bundle.js --build build/web-mobile
 *   node tools/dev-cdn.js
 *   node tools/dev-cdn.js --app build/web-mobile --host 0.0.0.0
 *
 * 说明：这是开发测试服务器，不具备线上 CDN 的鉴权、限流、防盗链能力；
 * 上线仍应使用 COS + CDN + 已备案域名。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CLIENT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_PORTS = [8080, 8123];
const HOT_MOUNTS = ['/trendytoys/', '/remote/'];

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.wasm': 'application/wasm',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.ttf': 'font/ttf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.bin': 'application/octet-stream',
    '.cconb': 'application/octet-stream',
    '.astc': 'application/octet-stream',
    '.pkm': 'application/octet-stream',
};

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (!arg.startsWith('--')) {
            continue;
        }
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
            out[key] = next;
            i++;
        } else {
            out[key] = true;
        }
    }
    return out;
}

function resolveFromClient(p) {
    // 挂载根目录与请求文件都用原生分隔符，避免 Windows 上的 G:/... 被误判为越界。
    return path.resolve(CLIENT_ROOT, p);
}

function parsePorts(args) {
    const raw = args.ports || args.port;
    if (raw == null) {
        return DEFAULT_PORTS;
    }
    const ports = String(raw)
        .split(',')
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
    if (!ports.length) {
        throw new Error(`端口参数不合法：${raw}`);
    }
    return ports;
}

function detectAppRoot() {
    for (const name of ['web-mobile']) {
        const dir = path.join(CLIENT_ROOT, 'build', name);
        if (fs.existsSync(path.join(dir, 'index.html'))) {
            return dir;
        }
    }
    return null;
}

function lanAddresses() {
    const result = [];
    for (const list of Object.values(os.networkInterfaces())) {
        for (const item of list || []) {
            if (item.family === 'IPv4' && !item.internal) {
                result.push(item.address);
            }
        }
    }
    return result;
}

const args = parseArgs(process.argv.slice(2));
const host = String(args.host || '127.0.0.1');
const ports = parsePorts(args);
const apiPort = Number(args['api-port'] ?? 9000);
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535 || ports.includes(apiPort)) {
    throw Error('--api-port 必须为独立的本机游戏服务端口');
}
const appRoot = args.app ? resolveFromClient(String(args.app)) : detectAppRoot();
// 单独试玩刚构建的 Web 版本，避免读取此前发布的 CDN 包或改变本地热更版本。
const preview = !!args.preview;
if (preview && (!appRoot || !fs.existsSync(path.join(appRoot, 'index.html')) ||
        !fs.existsSync(path.join(appRoot, 'remote/game')))) {
    throw Error('请先构建含 remote/game 的 Web Mobile 客户端');
}
const hotRoot = preview ? path.join(appRoot, 'remote') : resolveFromClient(String(args.hot || '../cdn/hotupdate'));

const mounts = HOT_MOUNTS.map((prefix) => ({ prefix, root: hotRoot }));
// 构建面板里的远程服务器地址可能填 http://127.0.0.1:8123/（不带 /remote/），
// 此时客户端会请求 /game/config.<hash>.json，所以把每个已发布的 bundle 也挂到 /<bundle>/。
if (fs.existsSync(hotRoot)) {
    for (const entry of fs.readdirSync(hotRoot, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            mounts.push({
                prefix: `/${entry.name}/`,
                root: path.join(hotRoot, entry.name),
            });
        }
    }
}
if (appRoot) {
    mounts.push({ prefix: '/', root: appRoot });
}
// 长前缀优先，保证 /trendytoys/、/remote/、/game/ 不会被 / 抢走
mounts.sort((a, b) => b.prefix.length - a.prefix.length);

function cacheControlFor(mount, file) {
    const base = path.basename(file).toLowerCase();
    if (base === 'version.json') {
        // 版本指针必须每次回源；CDN 上也要按这个路径单独设 TTL=0
        return 'no-store, no-cache, must-revalidate';
    }
    const hotPrefix = hotRoot.endsWith(path.sep) ? hotRoot : hotRoot + path.sep;
    if (mount.root === hotRoot || mount.root.startsWith(hotPrefix)) {
        // 构建产物带内容 hash，可长期缓存；旧 hash 文件保留即可回滚
        return 'public, max-age=31536000, immutable';
    }
    // 本地 Web 主包：每次刷新都拿最新构建，避免改了代码看不到
    return 'no-store, no-cache, must-revalidate';
}

function commonHeaders() {
    return {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Expose-Headers': 'Content-Length',
        'X-Local-CDN': '1',
    };
}

function logRequest(req, pathname, status, bytes, started) {
    const size = bytes == null ? '-' : `${bytes}B`;
    console.log(
        `[cdn] ${req.method} ${pathname} -> ${status} ${size} ${Date.now() - started}ms`
    );
}

function sendText(req, res, pathname, status, text, started) {
    const body = Buffer.from(text + '\n', 'utf8');
    res.writeHead(status, {
        ...commonHeaders(),
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
    });
    res.end(body);
    logRequest(req, pathname, status, body.length, started);
}

function findMount(pathname) {
    return mounts.find((m) => pathname.startsWith(m.prefix)) || null;
}

// 本机 Web 联调只代理玩家接口。局域网静态预览不能用于访问本机游戏服务。
function serveLocalApi(req, res, url) {
    const local = ['127.0.0.1', 'localhost'].map(name => name + ':' + req.socket.localPort);
    const route = url.pathname.slice('/game-api'.length);
    if (!appRoot || host !== '127.0.0.1' || !local.includes(req.headers.host) ||
        (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
        !['GET', 'POST'].includes(req.method) ||
        !/^\/v1\/(?:auth\/(?:guest|(?:bind\/)?(?:wechat|douyin))|inventory|points\/history|wish\/(?:draw|history|pools))$/.test(route)) {
        res.writeHead(403).end();
        return;
    }
    const headers = {};
    for (const name of ['authorization', 'content-type']) {
        if (req.headers[name]) headers[name] = req.headers[name];
    }
    const upstream = http.request({
        host: '127.0.0.1', port: apiPort, method: req.method, path: route + url.search, headers,
    }, reply => {
        res.writeHead(reply.statusCode, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        reply.pipe(res);
    });
    upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502).end('Local game API unavailable');
        else res.destroy();
    });
    res.once('close', () => upstream.destroy());
    req.pipe(upstream);
}

function handle(req, res) {
    const started = Date.now();
    let pathname = '/';
    try {
        const url = new URL(req.url, 'http://localhost');
        pathname = decodeURIComponent(url.pathname);
        if (pathname.includes('\0')) {
            return sendText(req, res, pathname, 400, 'Bad Request', started);
        }
        if (pathname.startsWith('/game-api/')) return serveLocalApi(req, res, url);

        if (req.method === 'OPTIONS') {
            res.writeHead(204, commonHeaders());
            res.end();
            logRequest(req, pathname, 204, 0, started);
            return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            return sendText(req, res, pathname, 405, 'Method Not Allowed', started);
        }

        // 兼容把远程服务器地址填成 http://127.0.0.1:8123/ 的构建
        // （此时客户端会请求 /version.json，而不是 /trendytoys/version.json）
        if (pathname === '/version.json') {
            pathname = '/trendytoys/version.json';
        }
        if (preview && pathname === '/trendytoys/version.json') {
            res.writeHead(200, { ...commonHeaders(), 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ enabled: false }));
            return;
        }

        // /trendytoys -> /trendytoys/
        for (const mount of mounts) {
            if (mount.prefix !== '/' && pathname === mount.prefix.slice(0, -1)) {
                res.writeHead(302, {
                    ...commonHeaders(),
                    Location: mount.prefix + (url.search || ''),
                });
                res.end();
                logRequest(req, pathname, 302, 0, started);
                return;
            }
        }

        const mount = findMount(pathname);
        if (!mount) {
            return sendText(req, res, pathname, 404, 'Not Found', started);
        }

        let rel = pathname.slice(mount.prefix.length);
        if (!rel || rel.endsWith('/')) {
            rel += 'index.html';
        }

        let file = path.resolve(mount.root, rel);
        const rootPrefix = mount.root.endsWith(path.sep) ? mount.root : mount.root + path.sep;
        // 防目录穿越
        if (file !== mount.root && !file.startsWith(rootPrefix)) {
            return sendText(req, res, pathname, 403, 'Forbidden', started);
        }

        let stat;
        try {
            stat = fs.statSync(file);
        } catch {
            return sendText(req, res, pathname, 404, 'Not Found', started);
        }

        if (stat.isDirectory()) {
            file = path.join(file, 'index.html');
            try {
                stat = fs.statSync(file);
            } catch {
                return sendText(req, res, pathname, 404, 'Not Found', started);
            }
            if (!stat.isFile()) {
                return sendText(req, res, pathname, 404, 'Not Found', started);
            }
        }

        if (!stat.isFile()) {
            return sendText(req, res, pathname, 404, 'Not Found', started);
        }

        const ext = path.extname(file).toLowerCase();
        const headers = {
            ...commonHeaders(),
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Content-Length': stat.size,
            'Cache-Control': cacheControlFor(mount, file),
        };

        res.writeHead(200, headers);
        if (req.method === 'HEAD') {
            res.end();
            logRequest(req, pathname, 200, stat.size, started);
            return;
        }

        const stream = fs.createReadStream(file);
        stream.on('error', (err) => {
            console.error(`[cdn] 读取失败 ${file}:`, err);
            res.destroy(err);
        });
        // 快速切换立绘时浏览器可能取消大图下载。主动关流，避免 Windows 下锁住下次构建的文件。
        res.once('close', () => stream.destroy());
        stream.pipe(res);
        res.on('finish', () => logRequest(req, pathname, 200, stat.size, started));
    } catch (err) {
        console.error('[cdn] 请求处理异常:', err);
        if (!res.headersSent) {
            sendText(req, res, pathname, 500, 'Internal Server Error', started);
        } else {
            res.destroy(err);
        }
    }
}

function printSummary() {
    console.log('');
    console.log('[cdn] 本地 CDN 已启动');
    console.log(`[cdn]   热更资源目录: ${hotRoot}`);
    if (preview) {
        console.log('[cdn] 试玩当前构建，已跳过远程版本检查');
    } else if (fs.existsSync(hotRoot)) {
        console.log('[cdn]   (cdn/hotupdate 已存在)');
    } else {
        console.log('[cdn]   ⚠ 目录不存在，先运行: node tools/publish-bundle.js --build build/web-mobile');
    }
    if (appRoot) {
        console.log(`[cdn]   Web 主包目录: ${appRoot}`);
    } else {
        console.log('[cdn]   ⚠ 没有找到 Web 构建，只提供 CDN 资源（可用 --app build/xxx 指定）');
    }
    for (const port of ports) {
        console.log(`[cdn]   version.json: http://${host}:${port}/trendytoys/version.json`);
        console.log(`[cdn]   bundle 目录:  http://${host}:${port}/game/  (或 /remote/game/)`);
        if (appRoot) {
            console.log(`[cdn]   打开游戏:    http://${host}:${port}/`);
        }
    }
    if (host === '0.0.0.0') {
        for (const ip of lanAddresses()) {
            console.log(`[cdn]   局域网访问:  http://${ip}:${ports[0]}/`);
        }
        console.log('[cdn]   提示：小游戏真机需要 HTTPS + 合法域名；开发版可先在开发者工具里关闭域名校验。');
    }
    console.log('');
}

function main() {
    const servers = [];
    let ready = 0;

    for (const port of ports) {
        const server = http.createServer(handle);
        server.on('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                console.error(
                    `[cdn] 端口 ${port} 已被占用。\n` +
                        `[cdn] 先停掉占用进程（可能是 .scratch/serve.js 或另一个 dev-cdn），` +
                        `或者换端口：node tools/dev-cdn.js --ports 18080,18123（同时要改构建里的远程地址）。`
                );
            } else {
                console.error(`[cdn] 端口 ${port} 启动失败:`, err);
            }
            // 少一个端口就会有一半请求失败，直接退出，避免半可用状态
            for (const item of servers) {
                try {
                    item.close();
                } catch {
                    // ignore
                }
            }
            process.exit(1);
        });
        server.listen(port, host, () => {
            ready++;
            if (ready === ports.length) {
                printSummary();
            }
        });
        servers.push(server);
    }

    const shutdown = () => {
        for (const server of servers) {
            server.close();
        }
        process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

main();

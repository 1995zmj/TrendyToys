#!/usr/bin/env node
/*
 * 本地 CDN 服务。
 *
 * 只负责把客户端发布工具产出的资源目录通过 HTTP 暴露出来，不复制、不管理资源。
 * 默认资源目录：cdn/hotupdate
 *
 * 用法：
 *   node cdn/server.js
 *   node cdn/server.js --port 8123
 *   node cdn/server.js --root cdn/hotupdate
 *
 * 提供：
 *   /version.json                 -> <root>/version.json
 *   /trendytoys/version.json      -> <root>/version.json
 *   /remote/game/...              -> <root>/game/...（兼容 remote/ 前缀）
 *   /game/...                     -> <root>/game/...
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const REPO_ROOT = path.resolve(__dirname, '..');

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

function resolveRepo(p) {
    return path.isAbsolute(p) ? p : path.resolve(REPO_ROOT, p);
}

const args = parseArgs(process.argv.slice(2));
const host = String(args.host || '127.0.0.1');
const port = Number(args.port || 8080);
const root = resolveRepo(String(args.root || path.join(__dirname, 'hotupdate')));

const MIME = {
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.wasm': 'application/wasm',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.bin': 'application/octet-stream',
    '.cconb': 'application/octet-stream',
    '.astc': 'application/octet-stream',
    '.pkm': 'application/octet-stream',
};

function commonHeaders() {
    return {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Expose-Headers': 'Content-Length',
        'X-Local-CDN': '1',
    };
}

function safeJoin(urlPath) {
    const rootAbs = path.resolve(root);
    const target = path.resolve(rootAbs, `.${urlPath}`);
    if (target !== rootAbs && !target.startsWith(rootAbs + path.sep)) {
        return null;
    }
    return target;
}

/**
 * 把 URL 映射到资源文件。
 * 兼容两种发布目录：
 *   cdn/hotupdate/game/...
 *   cdn/hotupdate/remote/game/...
 */
function mapFile(pathname) {
    if (pathname === '/version.json' || pathname === '/trendytoys/version.json') {
        return path.join(root, 'version.json');
    }
    if (pathname === '/trendytoys' || pathname === '/trendytoys/') {
        return path.join(root, 'version.json');
    }
    if (pathname.startsWith('/remote/')) {
        const direct = safeJoin(pathname); // root/remote/game/...
        if (direct && fs.existsSync(direct)) {
            return direct;
        }
        return safeJoin(pathname.slice('/remote'.length)); // root/game/...
    }
    if (pathname.startsWith('/game/')) {
        const direct = safeJoin(pathname); // root/game/...
        if (direct && fs.existsSync(direct)) {
            return direct;
        }
        return safeJoin(`/remote${pathname}`); // root/remote/game/...
    }
    return null;
}

function isHotResource(file) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    return rel.startsWith('game/') || rel.startsWith('remote/');
}

function cacheControlFor(file) {
    if (path.basename(file).toLowerCase() === 'version.json') {
        return 'no-store, no-cache, must-revalidate';
    }
    if (isHotResource(file)) {
        return 'public, max-age=31536000, immutable';
    }
    return 'no-store, no-cache, must-revalidate';
}

function logRequest(req, pathname, status, bytes, started) {
    if (args.verbose === false) {
        return;
    }
    const size = bytes == null ? '-' : `${bytes}B`;
    console.log(`[cdn] ${req.method} ${pathname} -> ${status} ${size} ${Date.now() - started}ms`);
}

function sendJson(req, res, pathname, status, data, started) {
    const body = Buffer.from(`${JSON.stringify(data, null, 2)}\n`, 'utf8');
    res.writeHead(status, {
        ...commonHeaders(),
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
    });
    req.method === 'HEAD' ? res.end() : res.end(body);
    logRequest(req, pathname, status, body.length, started);
}

function sendText(req, res, pathname, status, text, started) {
    const body = Buffer.from(`${text}\n`, 'utf8');
    res.writeHead(status, {
        ...commonHeaders(),
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
    });
    req.method === 'HEAD' ? res.end() : res.end(body);
    logRequest(req, pathname, status, body.length, started);
}

function handle(req, res) {
    const started = Date.now();
    if (req.method === 'OPTIONS') {
        res.writeHead(204, commonHeaders());
        res.end();
        return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(req, res, req.url || '/', 405, 'Method Not Allowed', started);
        return;
    }

    let pathname;
    try {
        pathname = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch {
        sendText(req, res, req.url || '/', 400, 'Bad Request', started);
        return;
    }

    if (pathname === '/') {
        const versionPath = path.join(root, 'version.json');
        if (fs.existsSync(versionPath)) {
            try {
                sendJson(req, res, pathname, 200, JSON.parse(fs.readFileSync(versionPath, 'utf8')), started);
                return;
            } catch {
                // fall through
            }
        }
        sendText(req, res, pathname, 200, 'TrendyToys local CDN. Use /trendytoys/version.json and /remote/game/...', started);
        return;
    }

    const file = mapFile(pathname);
    if (!file) {
        sendText(req, res, pathname, 404, 'Not Found', started);
        return;
    }

    fs.stat(file, (err, stat) => {
        if (err || !stat.isFile()) {
            sendText(req, res, pathname, 404, 'Not Found', started);
            return;
        }
        res.writeHead(200, {
            ...commonHeaders(),
            'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': stat.size,
            'Cache-Control': cacheControlFor(file),
        });
        if (req.method === 'HEAD') {
            res.end();
            logRequest(req, pathname, 200, stat.size, started);
            return;
        }
        const stream = fs.createReadStream(file);
        stream.on('error', (streamErr) => {
            console.error('[cdn] 读取失败', file, streamErr);
            res.destroy(streamErr);
        });
        stream.pipe(res);
        res.on('finish', () => logRequest(req, pathname, 200, stat.size, started));
    });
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

if (!fs.existsSync(path.join(root, 'version.json'))) {
    console.warn(`[cdn] 警告：${root} 下没有 version.json`);
    console.warn('[cdn] 请先用客户端打包/发布工具生成资源。');
}

const server = http.createServer(handle);
server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`[cdn] 端口 ${port} 已被占用，换端口：node cdn/server.js --port 18080`);
    } else {
        console.error('[cdn] 启动失败:', err);
    }
    process.exit(1);
});
server.listen(port, host, () => {
    console.log('');
    console.log('[cdn] 本地 CDN 已启动');
    console.log(`[cdn]   资源目录: ${root}`);
    console.log(`[cdn]   version:  http://${host}:${port}/trendytoys/version.json`);
    console.log(`[cdn]   bundle:   http://${host}:${port}/remote/game/`);
    if (host === '0.0.0.0') {
        for (const ip of lanAddresses()) {
            console.log(`[cdn]   局域网:   http://${ip}:${port}/trendytoys/version.json`);
        }
    }
    console.log('[cdn]   停止：Ctrl+C');
    console.log('');
});

const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

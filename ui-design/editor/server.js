// 只提供设计器和这一套资源。保存仅写入固定的 layout.json。
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { validate, pages: designPages } = require('./design');
const { catalog } = require('./catalog');
const assets = path.resolve(__dirname, '../assets');
const file = path.join(assets, 'layout.json');
const hash = data => '"' + createHash('sha256').update(data).digest('hex') + '"';
const pages = new Map([
    ['/', ['index.html', 'text/html']],
    ['/?still', ['index.html', 'text/html']],
    ['/editor.js', ['editor.js', 'text/javascript']],
    ['/catalog.js', ['catalog.js', 'text/javascript']],
    ['/island.js', ['island.js', 'text/javascript']],
    ['/preview.js', ['preview.js', 'text/javascript']],
    ['/island.css', ['island.css', 'text/css']],
    ['/overview.html', ['overview.html', 'text/html']],
    ['/pack.js', ['pack.js', 'text/javascript']],
    ['/nine-slice.js', ['nine-slice.js', 'text/javascript']],
    ['/style.css', ['style.css', 'text/css']],
    ['/layout.json', [file, 'application/json']],
    ['/slices/manifest.json', [path.join(assets, 'slices/manifest.json'), 'application/json']],
    ['/slices/index.html', [path.join(assets, 'slices/index.html'), 'text/html']],
    ...[...Object.values(catalog.backgrounds),...Object.values(catalog.atlases).map(a=>a[0])].map(name => ['/' + name + '.png', [path.join(assets, name + '.png'), 'image/png']]),
]);

// 每个控件单独一行，位置微调不会重排整个文件。
function format(layout) {
    function rows(list, pad) {
        return list.map(({ children, ...node }) => {
            const line = pad + JSON.stringify(node);
            if (!children) return line;
            return line.slice(0, -1) + ',"children":[\n' + rows(children, pad + '  ') + '\n' + pad + ']}';
        }).join(',\n');
    }
    return '{\n' + Object.entries(layout).map(([key, value]) => {
        const group = designPages.includes(key);
        return '  ' + JSON.stringify(key) + ': ' + (group ? '[\n' + rows(value, '    ') + '\n  ]' : JSON.stringify(value));
    }).join(',\n') + '\n}\n';
}

const server = http.createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    const reply = (status, message = '') => res.writeHead(status).end(message);
    if (req.headers.host !== host) return reply(403);
    const target = pages.get(req.url) || (/^\/slices\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.png$/.test(req.url)
        && ['common',...designPages].includes(req.url.split('/')[2])
        && [path.join(assets, req.url), 'image/png']);
    if (!target) return reply(404);
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.method === 'GET') {
            const data = fs.readFileSync(path.resolve(__dirname, target[0]));
            res.setHeader('Content-Type', target[1]);
            if (target[0] === file) res.setHeader('ETag', hash(data));
            return reply(200, data);
        }
        if (req.method !== 'PUT' || target[0] !== file) return reply(405);
        if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json') return reply(403);
        let body = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
            body += chunk;
            if (body.length > 256000) return reply(413);
        }
        if (req.headers['if-match'] !== hash(fs.readFileSync(file))) return reply(412);
        let layout;
        try {
            layout = JSON.parse(body);
            validate(layout);
        } catch (error) {
            return reply(400, error.message);
        }
        const output = format(layout);
        fs.writeFileSync(file + '.tmp', output);
        fs.renameSync(file + '.tmp', file);
        res.setHeader('ETag', hash(output));
        reply(204);
    } catch (error) {
        console.error(error);
        reply(500);
    }
});
if (require.main === module) {
    let port = 7631;
    const url = () => 'http://127.0.0.1:' + port + '/';
    const autoOpen = process.argv.includes('--open');
    function openBrowser() {
        require('node:child_process').exec('start "" ' + url(), error => {
            if (!error) return;
            console.error('无法自动打开浏览器，请手动访问 ' + url());
            process.exitCode = 1;
        });
    }
    server.on('error', async error => {
        if (error.code === 'EADDRINUSE') {
            // 再次双击时只打开已有的设计器，避免误打开占用同一端口的其他服务。
            try {
                const response = await fetch(url(), { redirect: 'error', signal: AbortSignal.timeout(2500) });
                const html = await response.text();
                if (response.ok && html.includes('潮玩造物屋 · 界面工坊') && html.includes('id="stage"')) {
                    const script = await fetch(url() + 'catalog.js', { redirect:'error', signal:AbortSignal.timeout(2500) });
                    if (script.ok && (await script.text()).includes('const catalog')) {
                        console.log('界面工坊已启动  ' + url());
                        if (autoOpen) openBrowser();
                        return;
                    }
                    // 旧进程只认识原来的资源路径，保留正在编辑的会话。
                    if (port < 7633) {
                        port++;
                        return server.listen(port, '127.0.0.1');
                    }
                }
            } catch { /* 端口上没有可用的设计器 */ }
            console.error('端口 ' + port + ' 已被占用，请关闭占用它的程序再试。');
        } else {
            console.error('界面工坊启动失败，' + error.message);
        }
        process.exitCode = 1;
    });
    server.once('listening', () => {
        console.log('界面工坊  ' + url() + '\n请保留此窗口，按 Ctrl+C 停止服务。');
        if (autoOpen) openBrowser();
    });
    server.listen(port, '127.0.0.1');
}
module.exports = { format, server };

'use strict';

// npm start 用于在浏览器预览版本库的源文件。双击 index.html 也能离线打开。
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { root } = require('./theme.cjs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.json': 'application/json', '.md': 'text/plain' };
// 设计目录外只提供祈愿展示配置及两位皮肤编号对应的头像。
const avatar = /^client\/assets\/bundle\/Char\/char\d{6}\/avatar\.png$/;
const server = http.createServer((req, res) => {
    const reject = () => res.writeHead(404).end();
    if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + req.socket.localPort) return reject();
    const url = req.url.split('?')[0];
    const file = url === '/' ? 'index.html' : url.slice(1);
    const external = file === 'config/wish-characters.json' || avatar.test(file);
    if (!external && !/^(?:index\.html|README\.md|themes\/(?:[\w-]+\/)*[\w-]+\.[\w]+)$/.test(file)) return reject();
    const type = types[path.extname(file)];
    if (!type) return reject();
    const source = external ? path.resolve(root, '..', file) : path.join(root, file);
    fs.realpath(source, (error, target) => {
        if (error || (external ? target !== source : !target.startsWith(root + path.sep))) return reject();
        fs.readFile(target, (err, data) => {
            if (err) return reject();
            res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(data);
        });
    });
});
if (require.main === module) {
    server.listen(7631, '127.0.0.1', () => console.log('UI 资源库 http://127.0.0.1:7631/'));
}
module.exports = server;

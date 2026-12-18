'use strict';

// 从仓库根目录运行 node client/tools/pack-timeline-runtime.cjs。使用 Windows 自带的 bsdtar。
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../extensions');
const name = 'timeline-runtime';
const source = path.join(root, name);
const { version, main } = require(path.join(source, 'package.json'));
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version)) throw Error('插件版本号无效');
const output = path.resolve(__dirname, '../../dist', name);
const archive = path.join(output, name + '-' + version + '.zip');
const temp = archive + '.' + process.pid + '.tmp';

// 只递归发布目录，保留隐藏文件、空目录和 Cocos 元数据。ZIP 内统一使用正斜线。
const entries = [name];
function collect(relative) {
    const item = path.join(source, relative);
    const stat = fs.lstatSync(item);
    if (!stat.isFile() && !stat.isDirectory()) throw Error('插件包含链接或特殊文件 ' + relative);
    entries.push(name + '/' + relative);
    if (!stat.isDirectory()) return;
    for (const child of fs.readdirSync(item).sort()) {
        if (/^(node_modules|\.git|\.?cache|__pycache__|__tests__|tests?|coverage|\.DS_Store|Thumbs\.db|(?:.*\.)?(test|spec)\.\w+)(\.meta)?$/i.test(child)) continue;
        collect(relative + '/' + child);
    }
}
for (const file of ['package.json', 'README.md', 'assets', 'examples']) collect(file);
if (main || fs.existsSync(path.join(source, 'main.js'))) collect('main.js');
for (const file of ['assets.meta', 'examples.meta']) if (fs.existsSync(path.join(source, file))) collect(file);

fs.mkdirSync(output, { recursive: true });
const tar = process.platform === 'win32' ? 'tar.exe' : process.platform === 'darwin' ? 'tar' : 'bsdtar';
try {
    execFileSync(tar, ['--format=zip', '--options', 'zip:hdrcharset=UTF-8', '--no-recursion', '-cf', temp, ...entries], {
        cwd: root, windowsHide: true,
    });
    fs.renameSync(temp, archive);
    console.log(archive);
} finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
}

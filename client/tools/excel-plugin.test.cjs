const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const client = path.resolve(__dirname, '..');
const plugin = path.join(client, 'extensions/oops-plugin-excel-to-json');
const entry = path.join(plugin, 'dist/main.js');
const options = { skip: !fs.existsSync(entry) && '需先运行 npm run init 安装 Excel 插件' };

// 调用 Creator 菜单的真实入口，工作簿和输出都隔离到临时目录。
function fixture(t) {
    const build = path.join(client, 'build');
    fs.mkdirSync(build, { recursive: true });
    const root = fs.mkdtempSync(path.join(build, 'excel-plugin-'));
    const config = {};
    for (const key of ['PathExcel', 'PathJsonClient', 'PathTsClient', 'PathJsonServer', 'PathTsServer']) {
        const dir = path.join(root, key);
        fs.mkdirSync(dir);
        config[key] = 'project://' + path.relative(client, dir).split(path.sep).join('/');
    }
    const previous = global.Editor;
    global.Editor = { Profile: { getProject: async () => config } };
    t.after(() => {
        if (previous === undefined) delete global.Editor;
        else global.Editor = previous;
        fs.rmSync(root, { recursive: true, force: true });
    });
    const { Workbook } = require(path.join(plugin, 'node_modules/exceljs'));
    return {
        root,
        config,
        async write(rows, setup) {
            const book = new Workbook();
            const sheet = book.addWorksheet('Data');
            sheet.addRows(rows);
            setup?.(sheet);
            await book.xlsx.writeFile(path.join(root, 'PathExcel/Data.xlsx'));
        },
        run: () => require(entry).methods.excelToJson(),
        read: file => fs.readFileSync(path.join(root, file), 'utf8'),
        files: folder => fs.readdirSync(path.join(root, folder)),
        lock: name => fs.writeFileSync(path.join(root, 'PathExcel', name), 'lock'),
    };
}

const header = [
    ['编号【KEY】', '数量'], ['id', 'quantity'], ['string', 'int'],
    ['server', 'server'], ['client', 'client'],
];

test('Excel 导出保留字符串主键、零值和稀疏列，忽略临时锁文件', options, async t => {
    const f = fixture(t);
    f.lock('~$Data.xlsx');
    await f.write([
        ['编号【KEY】', null, '备注', '数量', '描述'],
        ['id', null, 'note', 'quantity', 'description'],
        ['string', null, 'string', 'int', 'string'],
        ['server', null, null, 'server', 'server'],
        ['client', null, 'client', 'client', 'client'],
        ['0007', null, '仅客户端', 0],
        [8, null, null, { formula: '1-1', result: 0 }],
        ['', null, null, ''],
    ], sheet => { sheet.getCell('A7').numFmt = '0000'; });
    await f.run();
    for (const side of ['Client', 'Server']) {
        const json = JSON.parse(f.read('PathJson' + side + '/Data.json'));
        assert.deepEqual(json, {
            '0007': side === 'Client' ? { note: '仅客户端', quantity: 0 } : { quantity: 0 },
            '0008': { quantity: 0 },
        });
        const script = f.read('PathTs' + side + '/TableData.ts');
        assert.match(script, /init\(id: string\)/);
        assert.match(script, /get description\(\): string/);
        assert.doesNotMatch(script, /\r|[ \t]+$/m);
        assert.ok(script.endsWith('}\n'));
    }
});

test('Excel 无客户端列时不生成客户端文件，有表头无记录时输出空表', options, async t => {
    const f = fixture(t);
    f.config.PathTsServer = '';
    await f.write([...header.slice(0, 4), ['client_no', 'client_no'], ['coin', 0]]);
    await f.run();
    assert.deepEqual(f.files('PathJsonClient'), []);
    assert.deepEqual(f.files('PathTsClient'), []);
    assert.deepEqual(f.files('PathTsServer'), []);
    assert.deepEqual(JSON.parse(f.read('PathJsonServer/Data.json')), { coin: { quantity: 0 } });
    await f.write(header);
    await f.run();
    assert.deepEqual(JSON.parse(f.read('PathJsonServer/Data.json')), {});
    assert.deepEqual(JSON.parse(f.read('PathJsonClient/Data.json')), {});
    assert.match(f.read('PathTsClient/TableData.ts'), /get quantity\(\): number/);
});

test('Excel 非法 int、缺失和重复主键会报告源文件及位置，保留旧输出', options, async t => {
    const f = fixture(t);
    await f.write([...header, ['001', 5]]);
    await f.run();
    for (const [rows, message] of [
        [[['001', 1.8]], /Data\.xlsx.*B6.*int/],
        [[['001', '12abc']], /Data\.xlsx.*B6.*int/],
        [[[null, 1]], /Data\.xlsx.*A6.*主键/],
        [[['001', 1], ['001', 2]], /Data\.xlsx.*A7.*重复/],
    ]) {
        await f.write([...header, ...rows]);
        await assert.rejects(f.run(), message);
        assert.deepEqual(JSON.parse(f.read('PathJsonServer/Data.json')), { '001': { quantity: 5 } });
    }
});

test('Excel 复合主键保留同前缀的不同记录，两端脚本使用完整主键', options, async t => {
    const f = fixture(t);
    await f.write([
        ['组【KEY】', '编号【KEY】', '等级【KEY】', '数据'],
        ['group', 'code', 'level', 'dataList'],
        ['string', 'string', 'int', 'any'],
        Array(4).fill('server'), Array(4).fill('client'),
        ['A', '02', 1, '[1]'], ['A', '02', 2, '[2]'],
    ]);
    await f.run();
    for (const side of ['Client', 'Server']) {
        const json = JSON.parse(f.read('PathJson' + side + '/Data.json'));
        assert.deepEqual(json.A['02'], { 1: { dataList: [1] }, 2: { dataList: [2] } });
        assert.match(f.read('PathTs' + side + '/TableData.ts'), /\[group\]\[code\]\[level\]/);
    }
});

test('Creator 菜单等待项目导表命令并传递失败，其他项目仍走 Oops 导表', options, async t => {
    const f = fixture(t);
    global.Editor.Project = { path: f.root };
    const script = path.join(f.root, 'tools/run-excel-to-json.js');
    const command = value => fs.writeFileSync(path.join(f.root, 'package.json'),
        JSON.stringify({ scripts: { 'table:sync': value } }));
    fs.mkdirSync(path.dirname(script));
    command('node tools/run-excel-to-json.js');
    const logs = [], errors = [];
    t.mock.method(console, 'log', line => logs.push(line));
    t.mock.method(console, 'error', line => errors.push(line));
    fs.writeFileSync(script, "console.log('sync complete');");
    await f.run();
    assert.deepEqual(logs, ['sync complete']);
    fs.writeFileSync(script, "console.error('validation failed'); process.exitCode = 2;");
    await assert.rejects(f.run(), { code: 2 });
    assert.deepEqual(errors, ['validation failed']);

    command('node tools/other.js');
    await f.write([...header, ['001', 1]]);
    await f.run();
    assert.deepEqual(JSON.parse(f.read('PathJsonClient/Data.json')), { '001': { quantity: 1 } });
});

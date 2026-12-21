'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { custom, compressUuid } = require('./prefab-builder');
const { meta, fileId } = require('./ui-meta');
const { describe } = require('./bindings/fields.cjs');
const pages = require('./bindings/pages.cjs');
const wish = require('./bindings/wish.cjs');

const targets = {
    hotupdate: { prefab: 'resources/ui/hotupdate/hotupdate', classes: require('./bindings/hotupdate.cjs') },
    login: { prefab: 'bundle/game/ui/login/login', classes: { LoginBinding: pages.LoginBinding } },
    home: { prefab: 'bundle/game/ui/home/home', classes: { HomeBinding: pages.HomeBinding } },
    points: { prefab: 'bundle/game/ui/points/points', classes: { PointsBinding: pages.PointsBinding } },
    exchange: { prefab: 'bundle/game/ui/exchange/exchange', classes: { ExchangeBinding: pages.ExchangeBinding } },
    wish: { prefab: 'bundle/game/ui/shared/wish/WishStage', classes: wish },
};
const assets = path.resolve(__dirname, '../assets');
const folder = 'script/game/bindings';
const header = '// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。';
const json = data => JSON.stringify(data, null, 2) + '\n';

function bindingSource(className, fields) {
    const declarations = describe(fields);
    const imports = new Set(declarations.map(({ type }) => type.split('.')[0]));
    const lines = [
        header,
        "import { _decorator, Component, " + [...imports].sort().join(', ') + " } from 'cc';",
        '',
        'const { ccclass, property } = _decorator;',
        '',
        "@ccclass('" + className + "')",
        'export class ' + className + ' extends Component {',
    ];
    for (const { name, type, array, keys, ids } of declarations) {
        if (keys) {
            lines.push('    readonly ' + keys + ' = [');
            for (let i = 0; i < ids.length; i += 6) {
                lines.push('        ' + ids.slice(i, i + 6).map(id => JSON.stringify(id)).join(', ') + ',');
            }
            lines.push('    ] as const;');
        }
        lines.push(array
            ? '    @property([' + type + ']) ' + name + ': ' + type + '[] = [];'
            : '    @property(' + type + ') ' + name + ': ' + type + ' = null!;');
    }
    return lines.join('\n') + '\n}\n';
}

function single(matches, detail) {
    if (matches.length !== 1) throw Error(detail + (matches.length ? ' 存在多个匹配项' : ' 缺失'));
    return matches[0];
}

// Creator 保存时会重排序列化数组。索引只遍历当前树，避免把已移除的节点重新连回去。
function indexNodes(data, root, page) {
    const ids = new Map();
    const seen = new Set();
    function visit(ref) {
        const node = data[ref.__id__];
        if (node?.__type__ !== 'cc.Node' || seen.has(node)) throw Error(page + ' 节点树无效');
        seen.add(node);
        const key = data[node._prefab?.__id__]?.fileId;
        if (key) {
            if (ids.has(key)) throw Error(page + ' 节点 fileId 重复 ' + key);
            ids.set(key, ref);
        }
        for (const child of node._children) visit(child);
    }
    visit(root);

    return (field, type, relative) => {
        const detail = field + ' → ' + relative;
        // 从目标向上寻找最近的原始节点，兼容改名、移动、删除旧父节点和同名重建。
        const parts = relative.split('/');
        let ref, depth = parts.length;
        for (; depth > 0; depth--) {
            const prefix = '/' + page + '/' + parts.slice(0, depth).join('/');
            ref = ids.get(fileId(page, ['moontide', prefix], 'cc.Node'));
            if (ref) break;
        }
        ref ??= root;
        for (const name of parts.slice(depth)) {
            ref = single(data[ref.__id__]._children.filter(child =>
                data[child.__id__]._name === name), detail + ' 节点 ' + name);
        }
        if (type === 'Node') return ref;
        const kind = type.includes('.') ? type : 'cc.' + type;
        const components = data[ref.__id__]._components.filter(component =>
            data[component.__id__]?.__type__ === kind);
        const result = single(components, detail + ' 组件 ' + type);
        if (data[result.__id__].node?.__id__ !== ref.__id__) throw Error(detail + ' 组件所属节点错误');
        return result;
    };
}

// Creator 删除节点会清空所有指向它的引用，包括横屏差异表中的目标。
// 根据设计稿中已有的 path 只更新 targets，保留手工调整过的位置、图片和样式。
function syncLayoutTargets(data, resolve) {
    const info = JSON.parse(read(path.join(assets, 'script/game/ui/AdaptiveLayout.ts.meta')));
    const type = compressUuid(info.uuid);
    const page = resolve('AdaptiveLayout', 'Node', 'Layout');
    const list = data[page.__id__]._components.filter(ref => data[ref.__id__].__type__ === type);
    const layout = data[single(list, 'Layout 上的 AdaptiveLayout').__id__];
    if (layout.node?.__id__ !== page.__id__) throw Error('AdaptiveLayout 组件所属节点错误');
    const changes = JSON.parse(layout.changesJson);
    layout.targets = changes.map((change, index) => {
        const relative = change.path ? 'Layout/' + change.path : 'Layout';
        const field = 'AdaptiveLayout.targets[' + index + ']';
        if (change.size) resolve(field, 'UITransform', relative);
        if (change.font) resolve(field, 'Label', relative);
        if (change.frame !== undefined) resolve(field, 'Sprite', relative);
        return resolve(field, 'Node', relative);
    });
}

function bindPrefab(data, page, scripts, adaptive = false) {
    const root = data[0]?.data;
    const node = data[root?.__id__];
    if (node?.__type__ !== 'cc.Node') throw Error(page + ' 缺少 Prefab 根节点');
    const resolve = indexNodes(data, root, page);
    for (const { className, uuid, fields } of scripts) {
        const type = compressUuid(uuid);
        const refs = {};
        for (const { name, type, paths, array } of describe(fields)) {
            const values = paths.map(p => resolve(className + '.' + name, type, p));
            refs[name] = array ? values : values[0];
        }

        const current = node._components.filter(ref => data[ref.__id__].__type__ === type);
        if (data.filter(entry => entry?.__type__ === type).length !== current.length) {
            throw Error(page + ' 根组件 ' + className + ' 存在多个匹配项或挂载位置错误');
        }
        if (current.length) {
            const index = single(current, page + ' 根组件 ' + className).__id__;
            const previous = data[index];
            if (previous.node?.__id__ !== root.__id__ || data[previous.__prefab?.__id__]?.__type__ !== 'cc.CompPrefabInfo') {
                throw Error(page + ' 的 ' + className + ' 组件引用无效');
            }
            // 清除已移出清单的业务字段，保留 Creator 写入的组件标识和编辑器状态。
            const component = { ...previous };
            for (const key of Object.keys(component)) {
                if (key !== 'node' && !key.startsWith('_') && !Object.hasOwn(refs, key)) delete component[key];
            }
            data[index] = Object.assign(component, refs);
        } else {
            const index = data.length;
            node._components.push({ __id__: index });
            data.push({ ...custom(uuid, refs), node: root, __prefab: { __id__: index + 1 } },
                { __type__: 'cc.CompPrefabInfo', fileId: fileId(page, [null, 'root'], type) });
        }
    }
    if (adaptive) syncLayoutTargets(data, resolve);
}

function read(file) {
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
}

function planBindings(target, data, changes, base) {
    const dir = path.join(base, folder);
    if (!fs.existsSync(dir + '.meta')) {
        changes.set(dir + '.meta', json(meta(folder, 'directory', '1.2.0')));
    }
    const scripts = Object.entries(target.classes).map(([className, fields]) => {
        const file = path.join(dir, className + '.ts');
        const source = bindingSource(className, fields);
        const old = read(file);
        if (old && !old.startsWith(header)) throw Error('拒绝覆盖手写脚本 ' + file);
        if (source !== old) changes.set(file, source);
        const info = meta(folder + '/' + className + '.ts', 'typescript', '4.0.24');
        info.files = [];
        const existing = read(file + '.meta');
        if (!existing) changes.set(file + '.meta', json(info));
        else {
            const saved = JSON.parse(existing);
            if (saved.importer !== info.importer || saved.uuid !== info.uuid) {
                throw Error(file + '.meta 与生成脚本的 UUID 不一致，请检查版本库中的元数据');
            }
        }
        return { className, fields, uuid: info.uuid };
    });
    bindPrefab(data, path.basename(target.prefab), scripts, true);
}

function write(changes) {
    for (const [file, content] of changes) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }
}

// 设计稿导出直接处理新生成的序列化数据，复用 savePrefab 原有的备份和写入流程。
function bindOnExport(file, data) {
    const target = Object.values(targets).find(t => file === prefabFile(assets, t));
    if (!target) return;
    const changes = new Map();
    planBindings(target, data, changes, assets);
    write(changes);
}

function prefabFile(base, target) {
    return path.join(base, target.prefab + '.prefab');
}

// 单独同步仅处理磁盘上现有的 Prefab。所有目标校验通过后才开始写文件。
function syncBindings({ pages = Object.keys(targets), check = false, base = assets } = {}) {
    const changes = new Map();
    for (const page of pages) {
        if (!Object.hasOwn(targets, page)) throw Error('未知页面 ' + page + '，可选 ' + Object.keys(targets).join('、'));
        const target = targets[page];
        const file = prefabFile(base, target);
        const data = JSON.parse(read(file));
        const before = structuredClone(data);
        planBindings(target, data, changes, base);
        if (!isDeepStrictEqual(before, data)) changes.set(file, json(data));
    }
    if (check && changes.size) {
        throw Error('以下文件需要运行 npm run ui:bindings 更新\n' + [...changes.keys()].join('\n'));
    }
    write(changes);
    return changes.size;
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const pages = args.filter(arg => arg !== '--check');
    try {
        const count = syncBindings({ pages: pages.length ? pages : undefined, check: args.includes('--check') });
        console.log(count ? '节点绑定已更新 ' + count + ' 个文件' : '节点绑定与 Prefab 一致');
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { bindingSource, bindOnExport, bindPrefab, syncBindings };

'use strict';

// 未指定类型的路径直接引用 Node，同一数组内使用同一种组件。
function describe(fields) {
    const used = new Set(['node', 'name', 'enabled', 'enabledInHierarchy', 'uuid', 'isValid', 'constructor',
        'destroy', 'getComponent', 'addComponent', 'onLoad', 'onEnable', 'start', 'update', 'onDisable', 'onDestroy']);
    function reserve(name) {
        if (typeof name !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(name) || used.has(name)) {
            throw Error('不可用的绑定字段名 ' + name);
        }
        used.add(name);
    }
    return Object.entries(fields).map(([name, spec]) => {
        reserve(name);
        let value = spec, keys;
        if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
            keys = spec.keys;
            reserve(keys);
            value = spec.paths;
            if (!Array.isArray(value)) throw Error(name + ' 需要绑定路径数组');
        }
        const array = Array.isArray(value);
        const paths = [];
        let type;
        for (const entry of array ? value : [value]) {
            if (typeof entry !== 'string') throw Error(name + ' 绑定路径必须是字符串');
            const parts = entry.split(':');
            const kind = parts.length === 1 ? 'Node' : parts.shift();
            if (!['Node', 'Label', 'Sprite', 'UITransform', 'sp.Skeleton', 'Button'].includes(kind) ||
                parts.length !== 1 || parts[0].split('/').some(part => !part)) {
                throw Error(name + ' 绑定类型或路径无效 ' + entry);
            }
            if (type && type !== kind) throw Error(name + ' 数组组件类型不一致');
            type = kind;
            paths.push(parts[0]);
        }
        if (!paths.length) throw Error(name + ' 绑定数组为空');
        const ids = keys ? paths.map(path => path.split('/').at(-1)) : undefined;
        return { name, type, paths, array, keys, ids };
    });
}

module.exports = { describe };

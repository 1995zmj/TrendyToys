'use strict';

const { describe } = require('./bindings/fields.cjs');

// VM 测试没有 Creator 反序列化，用正式字段清单连接测试节点。
function mockBinding(fields, part, getComponent = (_type, node) => node) {
    const result = {};
    for (const { name, type, paths, array, keys, ids } of describe(fields)) {
        const refs = paths.map(path => type === 'Node' ? part(path) : getComponent(type, part(path)));
        result[name] = array ? refs : refs[0];
        if (keys) result[keys] = ids;
    }
    return result;
}

module.exports = { mockBinding };

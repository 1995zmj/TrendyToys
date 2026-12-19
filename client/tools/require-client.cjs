const { registerHooks, stripTypeScriptTypes } = require('node:module');
const { readFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');

// 仅在加载独立业务模块时解析 Creator 风格的无扩展名导入和 TS 构造参数属性。
const root = join(__dirname, '../assets/script/');
const prefix = pathToFileURL(root).href;
module.exports = function requireClient(name) {
    const hooks = registerHooks({
        resolve(specifier, context, next) {
            if (context.parentURL?.startsWith(prefix) && specifier.startsWith('.') && !specifier.endsWith('.ts')) {
                return next(specifier + '.ts', context);
            }
            return next(specifier, context);
        },
        load(url, context, next) {
            if (!url.startsWith(prefix) || !url.endsWith('.ts')) return next(url, context);
            const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
            return { format: 'module', source, shortCircuit: true };
        },
    });
    try {
        return require(join(root, name + '.ts'));
    } finally {
        hooks.deregister();
    }
};

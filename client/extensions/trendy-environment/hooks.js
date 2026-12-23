'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

function checkAddress(value, field) {
    let url;
    try { url = new URL(value); } catch { /* 下方统一报告配置字段 */ }
    if (!url || url.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(url.hostname) ||
        url.hostname.endsWith('.localhost') || url.username || url.password || url.hash ||
        value !== value.trim() || value.includes('\\')) {
        throw Error(field + ' 需要配置非本机的 HTTPS 地址');
    }
    return url;
}

// 供 Creator 构建面板及命令行共用。只读源配置，避免多任务构建互相覆盖。
function checkBuild(options, config) {
    if (options.buildBundleOnly) return;
    if (typeof options.debug !== 'boolean') throw Error('缺少构建参数 debug，无法判断目标环境');
    const env = options.debug ? 'test' : 'prod';
    const web = ['web-mobile', 'web-desktop'].includes(options.platform);
    if (env === 'test') {
        const version = config.test?.hotUpdate?.versionUrl;
        if (version && !(web && version === '/trendytoys/version.json')) checkAddress(version, 'config.test.hotUpdate.versionUrl');
        if (web && config.test?.httpServer === '/game-api') return env;
    }
    const api = checkAddress(config[env]?.httpServer, 'config.' + env + '.httpServer');
    if (api.search) throw Error('游戏网关不能包含查询参数');
    if (env === 'prod') {
        const test = config.test?.httpServer;
        if (test && test !== '/game-api' && api.hostname === new URL(test).hostname) {
            throw Error('正式服与测试服网关不能相同');
        }
        if (options.server) checkAddress(options.server, '构建资源服务器 server');
        const version = config.prod.hotUpdate?.versionUrl;
        if (version) {
            checkAddress(version, 'config.prod.hotUpdate.versionUrl');
            if (version === config.test?.hotUpdate?.versionUrl) throw Error('正式服与测试服热更新地址不能相同');
        }
    }
    return env;
}

exports.throwError = true;
exports.onBeforeBuild = async options => {
    const file = path.resolve(__dirname, '../../assets/resources/config.json');
    const { config } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const env = checkBuild(options, config);
    if (env) console.log('[Environment]', env, config[env].httpServer);
};
exports.checkBuild = checkBuild;

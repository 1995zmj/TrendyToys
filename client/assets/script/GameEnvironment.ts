import { DEBUG, HTML5, PREVIEW } from 'cc/env';
import type { GameConfig, GameConfigCustomType } from 'db://oops-framework/module/config/GameConfig';

// Creator 预览也可能开启 DEBUG，必须先判断 PREVIEW。TEST 是引擎单测标记。
export const GAME_ENV = PREVIEW ? 'dev' : DEBUG ? 'test' : 'prod';

// 测试包沿用无前缀的键。新测试站使用独立域名，浏览器按站点隔离游客凭证和待结算订单。
export const STORAGE_PREFIX = GAME_ENV === 'test' ? '' : GAME_ENV + ':';

/** 通过 Oops 选择整组配置。返回非空提示时，禁止启动网络和热更新。 */
export function configureEnvironment(game: GameConfig): string {
    const select = (type: string) => {
        game.setConfigType(type as GameConfigCustomType);
        return game.data;
    };
    const test = GAME_ENV === 'prod' ? select('test') : undefined;
    const active = select(GAME_ENV);
    const api = active?.httpServer;
    if (GAME_ENV === 'dev') {
        return /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/.test(api) ? '' : '本地服务地址配置错误';
    }
    if (typeof api !== 'string' || !api.trim()) {
        return GAME_ENV === 'prod' ? '正式服地址尚未配置' : '测试服地址尚未配置';
    }
    // Web 测试站可随部署迁移，网关和版本清单使用当前站点。小游戏没有可信的页面来源。
    const sameSite = api === '/game-api';
    const localManifest = active.hotUpdate?.versionUrl === '/trendytoys/version.json';
    if (GAME_ENV === 'test' && (sameSite || localManifest)) {
        const origin = HTML5 && globalThis.location?.origin;
        if (!origin || !/^https?:\/\//.test(origin)) return '同源测试地址只能在 Web 站点使用';
        if (localManifest) active.hotUpdate.versionUrl = origin + active.hotUpdate.versionUrl;
        if (sameSite) {
            active.httpServer = origin + api;
            return '';
        }
    }
    // 小游戏不一定提供浏览器的 URL 类。独立网关只接受带域名的 HTTPS 地址。
    const https = /^https:\/\/((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*)(?::\d+)?(?:\/[^\s\\?#]*)?$/i;
    const host = https.exec(api)?.[1].toLowerCase();
    if (!host || host.endsWith('.localhost')) return '游戏服务地址配置错误';
    if (GAME_ENV === 'prod') {
        const testHost = https.exec(test?.httpServer)?.[1].toLowerCase();
        if (host === testHost) return '正式服与测试服网关不能相同';
        const url = active.hotUpdate?.versionUrl;
        if (url) {
            const cdn = typeof url === 'string' && https.exec(url.split('?')[0])?.[1].toLowerCase();
            if (!cdn || cdn.endsWith('.localhost') || url === test?.hotUpdate?.versionUrl) return '正式服热更新地址配置错误';
        }
    }
    return '';
}

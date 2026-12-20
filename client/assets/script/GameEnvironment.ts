import { DEBUG, PREVIEW } from 'cc/env';
import type { GameConfig, GameConfigCustomType } from 'db://oops-framework/module/config/GameConfig';

// Creator 预览也可能开启 DEBUG，必须先判断 PREVIEW。TEST 是引擎单测标记。
export const GAME_ENV = PREVIEW ? 'dev' : DEBUG ? 'test' : 'prod';

// 旧包都指向 et-dev。仅测试服继续使用旧键，保留原游客账号和待结算订单。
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
    // 小游戏不一定提供浏览器的 URL 类。这里只接受带域名的 HTTPS 网关。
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

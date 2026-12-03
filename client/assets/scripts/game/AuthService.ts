import { Storage } from '../core/Storage';
import { platform } from '../platform/Platform';
import { GameConfig } from './GameConfig';

export type LoginMode = 'wechat' | 'douyin' | 'guest';

export interface PlayerSession {
    mode: LoginMode;
    /** 本地存档隔离键；平台登录时为后端 player_id */
    accountId: string;
    /** 后端玩家 ID；游客为本机 guest id */
    playerId: string;
    displayName: string;
    /** 平台登录后的 game_token；游客为 null */
    token: string | null;
    expiresAt: string | null;
    loginAt: number;
}

export class AuthError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
        super(message);
        this.code = code;
        this.name = 'AuthError';
    }
}

const SESSION_KEY = 'trendytoys.auth.session.v1';
const GUEST_ID_KEY = 'trendytoys.auth.guestId.v1';

function randomGuestId(): string {
    const bytes = new Uint8Array(8);
    const cryptoObj = (globalThis as any).crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
        cryptoObj.getRandomValues(bytes);
    } else {
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = Math.floor(Math.random() * 256);
        }
    }
    let text = '';
    for (let i = 0; i < bytes.length; i++) {
        const part = bytes[i].toString(16);
        text += part.length === 1 ? `0${part}` : part;
    }
    return `guest_${text}`;
}

function stripControlChars(value: string): string {
    let out = '';
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code >= 32 && code !== 127) {
            out += value[i];
        }
    }
    return out;
}

function normalizeNickname(value?: string): string {
    const text = stripControlChars(String(value || '')).trim();
    if (!text) {
        return '';
    }
    const placeholders = ['微信用户', '微信昵称', 'WeChat User'];
    if (placeholders.indexOf(text) >= 0) {
        return '';
    }
    return text.slice(0, 24);
}

function readJson(value: unknown): any {
    if (typeof value === 'string') {
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }
    return value;
}

function getRequestHost(): any {
    const tt = (globalThis as any).tt;
    const wx = (globalThis as any).wx;
    if (platform.name === 'douyin' && tt && typeof tt.request === 'function') {
        return tt;
    }
    if (platform.name === 'wechat' && wx && typeof wx.request === 'function') {
        return wx;
    }
    if (tt && typeof tt.request === 'function') {
        return tt;
    }
    if (wx && typeof wx.request === 'function') {
        return wx;
    }
    return null;
}

function postJson(url: string, body: unknown, timeoutMs = 8000, token = ""): Promise<any> {
    const host = getRequestHost();
    if (host) {
        return new Promise((resolve, reject) => {
            host.request({
                url,
                method: 'POST',
                data: body,
                header: {
                    'content-type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                timeout: timeoutMs,
                success: (res: { statusCode?: number; data?: unknown }) => {
                    resolve(readJson(res.data));
                },
                fail: (err: unknown) => {
                    reject(new AuthError('NETWORK_ERROR', `网络连接失败：${String(err)}`));
                },
            });
        });
    }
    if (typeof fetch === 'function') {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        return fetch(url, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(body),
            signal: controller ? controller.signal : undefined,
        })
            .then((res) => {
                if (timer) {
                    clearTimeout(timer);
                }
                return res.json();
            })
            .catch((err) => {
                if (timer) {
                    clearTimeout(timer);
                }
                throw new AuthError('NETWORK_ERROR', `网络连接失败：${String(err)}`);
            });
    }
    return Promise.reject(new AuthError('NETWORK_ERROR', '当前环境不支持网络请求'));
}

function isValidSession(value: any): value is PlayerSession {
    if (!value || typeof value !== 'object') {
        return false;
    }
    if (value.mode !== 'wechat' && value.mode !== 'douyin' && value.mode !== 'guest') {
        return false;
    }
    const strings = ['accountId', 'playerId', 'displayName'];
    for (const key of strings) {
        if (typeof value[key] !== 'string' || value[key].length === 0) {
            return false;
        }
    }
    if (value.mode !== 'guest') {
        if (typeof value.token !== 'string' || value.token.length === 0) {
            return false;
        }
        if (value.expiresAt) {
            const expires = Date.parse(value.expiresAt);
            if (Number.isFinite(expires) && expires <= Date.now()) {
                return false;
            }
        }
    }
    return true;
}

/** 带玩家 token 调 game-api（当前用于 GM 自助删除）。 */
export function postPlayer(path: string, body: unknown, token: string): Promise<any> {
    const base = GameConfig.apiBaseUrl.replace(/\/+$/, '');
    return postJson(`${base}${path}`, body, 10000, token);
}

export class AuthService {
    loadSession(): PlayerSession | null {
        const raw = Storage.get<unknown>(SESSION_KEY, null);
        if (!isValidSession(raw)) {
            return null;
        }
        return raw;
    }

    loginGuest(): PlayerSession {
        let guestId = Storage.get<string>(GUEST_ID_KEY, '');
        if (!guestId || !/^guest_[0-9a-f]{8,32}$/.test(guestId)) {
            guestId = randomGuestId();
            Storage.set(GUEST_ID_KEY, guestId);
        }
        const suffix = guestId.replace('guest_', '').slice(-4).toUpperCase();
        const session: PlayerSession = {
            mode: 'guest',
            accountId: guestId,
            playerId: guestId,
            displayName: `游客${suffix}`,
            token: null,
            expiresAt: null,
            loginAt: Date.now(),
        };
        this._save(session);
        return session;
    }

    async loginWechat(): Promise<PlayerSession> {
        return this._loginPlatform({
            platformName: 'wechat',
            mode: 'wechat',
            endpoint: '/v1/auth/wechat',
            label: '微信',
            errorPrefix: 'WECHAT',
            notPlatformCode: 'NOT_WECHAT',
        });
    }

    async loginDouyin(): Promise<PlayerSession> {
        return this._loginPlatform({
            platformName: 'douyin',
            mode: 'douyin',
            endpoint: '/v1/auth/douyin',
            label: '抖音',
            errorPrefix: 'DOUYIN',
            notPlatformCode: 'NOT_DOUYIN',
        });
    }

    private async _loginPlatform(opts: {
        platformName: 'wechat' | 'douyin';
        mode: 'wechat' | 'douyin';
        endpoint: string;
        label: string;
        errorPrefix: 'WECHAT' | 'DOUYIN';
        notPlatformCode: 'NOT_WECHAT' | 'NOT_DOUYIN';
    }): Promise<PlayerSession> {
        const { platformName, mode, endpoint, label, errorPrefix, notPlatformCode } = opts;
        if (platform.name !== platformName) {
            throw new AuthError(notPlatformCode, `请在${label}小游戏内使用${label}登录`);
        }
        if (!GameConfig.apiBaseUrl) {
            throw new AuthError('LOGIN_NOT_CONFIGURED', '登录服务地址未配置');
        }

        let loginResult: { code?: string; anonymousCode?: string } | null = null;
        try {
            loginResult = await platform.login();
        } catch (err) {
            throw new AuthError(`${errorPrefix}_LOGIN_FAILED`, `${label}登录失败：${String(err)}`);
        }
        const code = loginResult && loginResult.code;
        const anonymousCode = loginResult && loginResult.anonymousCode;
        if (!code && !anonymousCode) {
            throw new AuthError(`${errorPrefix}_LOGIN_FAILED`, `未获取到${label}登录凭证`);
        }

        const body = code ? { code } : { anonymous_code: anonymousCode };
        const base = GameConfig.apiBaseUrl.replace(/\/+$/, '');
        const json = await postJson(`${base}${endpoint}`, body);
        const fallbackCode = `${errorPrefix}_LOGIN_FAILED` as const;
        if (!json || json.ok !== true || !json.data) {
            const codeName = json && json.error && json.error.code;
            const message = json && json.error && json.error.message;
            throw new AuthError(
                typeof codeName === 'string' ? codeName : fallbackCode,
                typeof message === 'string' ? message : `${label}登录失败，请重试`
            );
        }

        const data = json.data;
        const player = data.player || {};
        if (!player.player_id) {
            throw new AuthError(fallbackCode, '登录响应缺少玩家信息');
        }
        const session: PlayerSession = {
            mode,
            accountId: String(player.player_id),
            playerId: String(player.player_id),
            displayName: String(player.display_name || '潮玩玩家'),
            token: String(data.game_token || ''),
            expiresAt: data.expires_at ? String(data.expires_at) : null,
            loginAt: Date.now(),
        };
        if (!session.token) {
            throw new AuthError(fallbackCode, '登录响应缺少 token');
        }
        this._save(session);
        return session;
    }

    logout(): void {
        Storage.remove(SESSION_KEY);
    }

    private _save(session: PlayerSession): void {
        Storage.set(SESSION_KEY, session);
    }
}

export const auth = new AuthService();

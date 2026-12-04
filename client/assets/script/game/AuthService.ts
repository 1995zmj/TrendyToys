import { SafeStorage } from '../SafeStorage';
import {
    IPlatform,
    platform,
    PlatformAuthError,
    PlatformHttpError,
    PlatformLoginCredential,
} from '../platform/Platform';
import { ApiEnvelope, GameApi } from './GameApi';

/** 登录方式：平台适配器提供的 id（wechat / douyin / ...），游客为 guest。 */
export type LoginMode = string;

export const GUEST_LOGIN_MODE = 'guest';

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

interface AuthData {
    game_token?: string;
    expires_at?: string;
    player?: {
        player_id?: string;
        display_name?: string;
    };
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

function isValidSession(value: any): value is PlayerSession {
    if (!value || typeof value !== 'object') {
        return false;
    }
    if (typeof value.mode !== 'string' || value.mode.length === 0) {
        return false;
    }
    const strings = ['accountId', 'playerId', 'displayName'];
    for (const key of strings) {
        if (typeof value[key] !== 'string' || value[key].length === 0) {
            return false;
        }
    }
    if (value.mode !== GUEST_LOGIN_MODE) {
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

/**
 * 登录服务。
 *
 * 只依赖 IPlatform：向当前平台要登录凭证，再统一走 game-api 换取 game_token。
 * 平台差异（wx.login / tt.login / 接口路径 / 按钮文案）全部由平台适配器提供，
 * 这里不再出现任何平台名字判断。
 */
export class AuthService {
    constructor(
        private readonly _platform: IPlatform = platform,
        private readonly _api: GameApi = new GameApi(_platform.http)
    ) {}

    loadSession(): PlayerSession | null {
        const raw = SafeStorage.get<unknown>(SESSION_KEY, null);
        if (!isValidSession(raw)) {
            return null;
        }
        return raw;
    }

    loginGuest(): PlayerSession {
        let guestId = SafeStorage.get<string>(GUEST_ID_KEY, '');
        if (!guestId || !/^guest_[0-9a-f]{8,32}$/.test(guestId)) {
            guestId = randomGuestId();
            SafeStorage.set(GUEST_ID_KEY, guestId);
        }
        const suffix = guestId.replace('guest_', '').slice(-4).toUpperCase();
        const session: PlayerSession = {
            mode: GUEST_LOGIN_MODE,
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

    /** 使用当前平台的一键登录；Web 等不支持平台登录的环境会直接报错。 */
    async loginPlatform(): Promise<PlayerSession> {
        const option = this._platform.auth.option;
        if (!option.available) {
            throw new AuthError(
                'LOGIN_UNAVAILABLE',
                option.buttonLabel || '请在小游戏内登录'
            );
        }
        if (!this._api.available) {
            throw new AuthError(
                'LOGIN_NOT_CONFIGURED',
                `${option.label}登录暂未开通，请先游客试玩`
            );
        }

        let credential: PlatformLoginCredential;
        try {
            credential = await this._platform.auth.login();
        } catch (err) {
            throw this._toAuthError(err, option.label);
        }

        let json: ApiEnvelope<AuthData> | null;
        try {
            json = await this._api.post<AuthData>(credential.endpoint, credential.payload, {
                timeoutMs: 8000,
            });
        } catch (err) {
            if (err instanceof PlatformHttpError && err.code === 'UNSUPPORTED') {
                throw new AuthError(
                    'LOGIN_NOT_CONFIGURED',
                    `${option.label}登录暂未开通，请先游客试玩`
                );
            }
            throw new AuthError('NETWORK_ERROR', '网络连接失败，请先游客试玩');
        }

        const errorCode = json && json.error && json.error.code;
        const errorMessage = json && json.error && json.error.message;
        if (!json || json.ok !== true || !json.data) {
            const code =
                typeof errorCode === 'string' && errorCode ? errorCode : 'LOGIN_FAILED';
            let message =
                typeof errorMessage === 'string' && errorMessage
                    ? errorMessage
                    : `${option.label}登录失败，请重试`;
            if (
                code.endsWith('_LOGIN_UNAVAILABLE') ||
                code.endsWith('_SERVICE_UNAVAILABLE')
            ) {
                message = `${message}，请先游客试玩`;
            }
            throw new AuthError(code, message);
        }

        const data = json.data;
        const player = data.player || {};
        if (!player.player_id) {
            throw new AuthError('LOGIN_FAILED', '登录响应缺少玩家信息');
        }
        const token = String(data.game_token || '');
        if (!token) {
            throw new AuthError('LOGIN_FAILED', '登录响应缺少 token');
        }

        const session: PlayerSession = {
            mode: option.id,
            accountId: String(player.player_id),
            playerId: String(player.player_id),
            displayName: String(player.display_name || '潮玩玩家'),
            token,
            expiresAt: data.expires_at ? String(data.expires_at) : null,
            loginAt: Date.now(),
        };
        this._save(session);
        return session;
    }

    logout(): void {
        SafeStorage.remove(SESSION_KEY);
    }

    private _toAuthError(err: unknown, label: string): AuthError {
        if (err instanceof PlatformAuthError) {
            switch (err.code) {
                case 'LOGIN_UNAVAILABLE':
                    return new AuthError(
                        'LOGIN_UNAVAILABLE',
                        `${label}登录暂未开通，请先游客试玩`
                    );
                case 'NO_CREDENTIAL':
                    return new AuthError(
                        'NO_CREDENTIAL',
                        err.message || `未获取到${label}登录凭证`
                    );
                default:
                    return new AuthError(
                        'LOGIN_FAILED',
                        err.message || `${label}登录失败，请重试`
                    );
            }
        }
        return new AuthError('LOGIN_FAILED', `${label}登录失败：${String(err)}`);
    }

    private _save(session: PlayerSession): void {
        SafeStorage.set(SESSION_KEY, session);
    }
}

export const auth = new AuthService();

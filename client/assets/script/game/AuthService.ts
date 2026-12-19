import type { SafeStorage } from '../SafeStorage';
import type { IAuthProvider, PlatformLoginCredential } from '../platform/PlatformTypes';
import { PlatformAuthError, PlatformHttpError } from '../platform/PlatformTypes';
import type { ApiEnvelope, GameApi } from './GameApi';

/** 登录方式：平台适配器提供的 id（wechat / douyin / ...），游客为 guest。 */
export type LoginMode = string;

export const GUEST_LOGIN_MODE = 'guest';

export interface PlayerSession {
    mode: LoginMode;
    /** 本地存档隔离键；统一使用后端 player_id */
    accountId: string;
    /** 后端玩家 ID（包括游客） */
    playerId: string;
    displayName: string;
    /** 服务端签发的 game_token */
    token: string;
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
    guest_key?: string;
    game_token?: string;
    expires_at?: string;
    player?: {
        player_id?: string;
        display_name?: string;
    };
}

const SESSION_KEY = 'trendytoys.auth.session.v1';
const GUEST_CREDENTIAL_KEY = 'trendytoys.auth.guestCredential.v1';

function isGuestKey(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function isValidSession(value: any): value is PlayerSession {
    if (!value || typeof value !== 'object') {
        return false;
    }
    for (const key of ['mode', 'accountId', 'playerId', 'displayName', 'token']) {
        if (typeof value[key] !== 'string' || !value[key].trim()) {
            return false;
        }
    }
    if (value.expiresAt != null) {
        if (typeof value.expiresAt !== 'string') return false;
        const expires = Date.parse(value.expiresAt);
        if (!Number.isFinite(expires) || expires <= Date.now()) {
            return false;
        }
    }
    return true;
}

/** 负责登录和会话持久化，平台凭证、网络和存储均由入口注入。 */
export class AuthService {
    private rejectedGuestKey?: string;

    constructor(
        private readonly provider: IAuthProvider,
        private readonly _api: Pick<GameApi, 'available' | 'post'>,
        private readonly storage: Pick<SafeStorage, 'read' | 'set' | 'remove'>
    ) {}

    loadSession(): PlayerSession | null {
        const raw = this.storage.read(SESSION_KEY);
        if (raw.status !== 'found' || !isValidSession(raw.value)) return null;
        return raw.value;
    }

    async loginGuest(mode: 'resume' | 'replaceInvalid' = 'resume'): Promise<PlayerSession> {
        if (!this._api.available) {
            throw new AuthError('LOGIN_NOT_CONFIGURED', '游客登录服务暂未配置');
        }
        const stored = this.storage.read(GUEST_CREDENTIAL_KEY);
        if (stored.status === 'unavailable') {
            throw new AuthError('STORAGE_ERROR', '读取游客账号失败，请检查本机存储后重试');
        }
        let guestKey: string | undefined;
        if (stored.status === 'found' && isGuestKey(stored.value)) {
            // 玩家确认期间若账号已改变，优先复用新读到的有效凭证。
            if (mode !== 'replaceInvalid' || this.rejectedGuestKey !== stored.value) guestKey = stored.value;
        } else if (stored.status !== 'missing' && mode !== 'replaceInvalid') {
            throw new AuthError('GUEST_CREDENTIAL_INVALID', '本机游客凭证已损坏');
        }
        let json: ApiEnvelope<AuthData> | null;
        try {
            json = await this._api.post<AuthData>('/v1/auth/guest', guestKey ? { guest_key: guestKey } : {});
        } catch {
            throw new AuthError('NETWORK_ERROR', '网络连接失败，请重试游客登录');
        }
        if (!json || json.ok !== true || !json.data) {
            if (guestKey && json?.error?.code === 'GUEST_CREDENTIAL_INVALID') {
                this.rejectedGuestKey = guestKey;
            }
            throw new AuthError(json?.error?.code || 'LOGIN_FAILED',
                json?.error?.message || '游客登录失败，请重试');
        }
        const data = json.data;
        if (!data.player?.player_id || !data.game_token || !isGuestKey(data.guest_key)) {
            throw new AuthError('LOGIN_FAILED', '游客登录响应不完整');
        }
        if (guestKey && data.guest_key !== guestKey) {
            throw new AuthError('LOGIN_FAILED', '游客账号不匹配，请重试');
        }
        // 退出登录只清除会话，保留游客凭证，避免每次试玩重复建号。
        if (!guestKey && !this.storage.set(GUEST_CREDENTIAL_KEY, data.guest_key)) {
            throw new AuthError('STORAGE_ERROR', '无法保存游客账号，请检查本机存储后重试');
        }
        this.rejectedGuestKey = undefined;
        const session: PlayerSession = {
            mode: GUEST_LOGIN_MODE,
            accountId: data.player.player_id,
            playerId: data.player.player_id,
            displayName: data.player.display_name || '游客',
            token: data.game_token,
            expiresAt: data.expires_at || null,
            loginAt: Date.now(),
        };
        this._save(session);
        return session;
    }

    /** 使用当前平台的一键登录；Web 等不支持平台登录的环境会直接报错。 */
    async loginPlatform(): Promise<PlayerSession> {
        const option = this.provider.option;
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
            credential = await this.provider.login();
        } catch (err) {
            throw this._toAuthError(err, option.label);
        }

        let json: ApiEnvelope<AuthData> | null;
        try {
            json = await this._api.post<AuthData>(credential.endpoint, credential.payload);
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
        this.storage.remove(SESSION_KEY);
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
        if (!this.storage.set(SESSION_KEY, session)) {
            throw new AuthError('STORAGE_ERROR', '无法保存登录状态，请检查本机存储后重试');
        }
    }
}

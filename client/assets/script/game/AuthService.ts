import type { SafeStorage } from '../SafeStorage';
import type { IAuthProvider, PlatformLoginCredential } from '../platform/PlatformTypes';
import { PlatformAuthError } from '../platform/PlatformTypes';
import { NetworkError, type NetworkManager } from '../network/NetworkManager';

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
    /** 运营积分独立于物品库存，未同步时与余额为零区分。 */
    balance?: number;
    /** 服务端正式库存快照。旧版本服务未返回时为 undefined，空库存为 {}。 */
    inventory?: Readonly<Record<string, number>>;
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
    platform?: string;
    guest_key?: string;
    game_token?: string;
    expires_at?: string;
    player?: {
        player_id?: string;
        display_name?: string;
        balance?: unknown;
        inventory?: unknown;
    };
}

const SESSION_KEY = 'trendytoys.auth.session.v1';
const GUEST_CREDENTIAL_KEY = 'trendytoys.auth.guestCredential.v1';

function isGuestKey(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

export function readBalance(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff
        ? value : undefined;
}

export function readInventory(value: unknown): PlayerSession['inventory'] {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const items: Record<string, number> = {};
    for (const id of Object.keys(value)) {
        if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(id) || id === 'prototype' || id in Object.prototype) continue;
        const count = (value as Record<string, unknown>)[id];
        // game_inventory.quantity 是无符号 INT，服务端省略数量为零的道具。
        if (typeof count === 'number' && Number.isInteger(count) && count > 0 && count <= 0xffffffff) {
            items[id] = count;
        }
    }
    return Object.freeze(items);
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
        private readonly net: Pick<NetworkManager, 'available' | 'post'>,
        private readonly storage: Pick<SafeStorage, 'read' | 'set' | 'remove'>
    ) {}

    loadSession(): PlayerSession | null {
        const raw = this.storage.read(SESSION_KEY);
        if (raw.status !== 'found' || !isValidSession(raw.value)) return null;
        return { ...raw.value, balance: readBalance(raw.value.balance), inventory: readInventory(raw.value.inventory) };
    }

    /** 只更新发起请求的会话，切号、绑定或重新登录后丢弃旧响应。 */
    updateInventory(session: PlayerSession, inventory: PlayerSession['inventory'], balance?: number): void {
        if (!isValidSession(session)) return;
        const current = this.loadSession();
        if (!current || current.mode !== session.mode || current.token !== session.token ||
            current.playerId !== session.playerId || current.accountId !== session.accountId ||
            current.loginAt !== session.loginAt) return;
        const snapshot = readInventory(inventory);
        const points = readBalance(balance);
        if (!snapshot && points === undefined) return;
        // 明细只更新积分，祈愿只更新物品。不能用发起请求时的另一项覆盖当前值。
        if (snapshot) session.inventory = snapshot;
        session.balance = points ?? session.balance ?? current.balance;
        // 服务端已结算，缓存写入失败不应把成功的抽取误报为失败。
        this.storage.set(SESSION_KEY, { ...current, inventory: snapshot ?? current.inventory, balance: session.balance });
    }

    /** 只有确认没有游客凭证时，才可以跳过平台登录前的账号切换提醒。 */
    hasGuestCredential(): boolean {
        return this.storage.read(GUEST_CREDENTIAL_KEY).status !== 'missing';
    }

    async loginGuest(mode: 'resume' | 'replaceInvalid' = 'resume'): Promise<PlayerSession> {
        if (!this.net.available) {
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
        let data: AuthData;
        try {
            data = await this.net.post<AuthData>('/v1/auth/guest', guestKey ? { guest_key: guestKey } : {});
        } catch (error) {
            if (!(error instanceof NetworkError) || error.kind !== 'server') {
                throw new AuthError('NETWORK_ERROR', '网络连接失败，请重试游客登录');
            }
            // 旧版 game-api 可通过健康检查，却没有游客登录路由。保留本机凭证。
            if (error.code === 'NOT_FOUND') {
                throw new AuthError('GUEST_LOGIN_UNAVAILABLE', '游客登录接口暂未开放');
            }
            if (guestKey && error.code === 'GUEST_ALREADY_BOUND') {
                this._removeGuestKey(guestKey);
                throw new AuthError('GUEST_ALREADY_BOUND', '该游客账号已绑定，请使用已绑定的平台账号登录');
            }
            if (guestKey && error.code === 'GUEST_CREDENTIAL_INVALID') {
                this.rejectedGuestKey = guestKey;
            }
            throw new AuthError(error.code, error.serverMessage || '游客登录失败，请重试');
        }
        if (!data.player?.player_id || !data.game_token || !isGuestKey(data.guest_key)) {
            throw new AuthError('LOGIN_FAILED', '游客登录响应不完整');
        }
        if (guestKey && data.guest_key !== guestKey) {
            throw new AuthError('LOGIN_FAILED', '游客账号不匹配，请重试');
        }
        // 续登返回时，另一个请求可能已经完成了绑定，不能写回旧游客会话。
        if (guestKey) {
            const current = this.storage.read(GUEST_CREDENTIAL_KEY);
            if (current.status !== 'found' || current.value !== guestKey) {
                throw new AuthError('GUEST_SESSION_INVALID', '游客账号已变更，请重新登录');
            }
        }
        const session: PlayerSession = {
            mode: GUEST_LOGIN_MODE,
            accountId: data.player.player_id,
            playerId: data.player.player_id,
            displayName: data.player.display_name || '游客',
            balance: readBalance(data.player.balance),
            inventory: readInventory(data.player.inventory),
            token: data.game_token,
            expiresAt: data.expires_at ?? null,
            loginAt: Date.now(),
        };
        if (!isValidSession(session)) {
            throw new AuthError('LOGIN_FAILED', '游客登录会话无效，请重试');
        }
        // 退出登录只清除会话，保留游客凭证用于下次登录。
        if (!guestKey && !this.storage.set(GUEST_CREDENTIAL_KEY, data.guest_key)) {
            throw new AuthError('STORAGE_ERROR', '无法保存游客账号，请检查本机存储后重试');
        }
        this.rejectedGuestKey = undefined;
        this._save(session);
        return session;
    }

    /** 使用当前平台的一键登录；Web 等不支持平台登录的环境会直接报错。 */
    async loginPlatform(): Promise<PlayerSession> {
        const { endpoint, payload } = await this._platformCredential();
        const session = await this._platformSession(endpoint, payload);
        this._save(session);
        return session;
    }

    /** 绑定只升级当前游客，不允许回退到可能创建其他角色的平台登录。 */
    async bindPlatform(guest: PlayerSession): Promise<PlayerSession> {
        const { id, label } = this.provider.option;
        if (id !== 'wechat' && id !== 'douyin') {
            throw new AuthError('LOGIN_UNAVAILABLE', '当前环境不支持账号绑定');
        }
        // 宿主取码和网关请求都可能耗时。提交前和写回前分别确认仍为同一游客。
        const original = { ...guest };
        const key = this._checkGuest(original);
        const { payload } = await this._platformCredential();
        if (typeof payload?.code !== 'string' || !payload.code.trim()) {
            throw new AuthError('NO_CREDENTIAL', `请先登录${label}账号再绑定`);
        }
        this._checkGuest(original, key);
        const session = await this._platformSession(`/v1/auth/bind/${id}`, { code: payload.code }, original);
        this._checkGuest(original, key);
        this._save(session, `无法保存绑定结果，请重试或使用${label}登录恢复账号`);
        if (key) this._removeGuestKey(key);
        return session;
    }

    private _checkGuest(guest: PlayerSession, expectedKey?: string | null): string | null {
        const session = this.storage.read(SESSION_KEY);
        const stored = this.storage.read(GUEST_CREDENTIAL_KEY);
        if (session.status === 'unavailable' || stored.status === 'unavailable') {
            throw new AuthError('STORAGE_ERROR', '读取游客账号失败，请重试或使用已绑定的平台账号登录');
        }
        const current = session.status === 'found' ? session.value : null;
        const key = stored.status === 'found' && isGuestKey(stored.value) ? stored.value : null;
        if (!isValidSession(guest) || guest.mode !== GUEST_LOGIN_MODE ||
            !isValidSession(current) || current.mode !== GUEST_LOGIN_MODE ||
            current.token !== guest.token || current.playerId !== guest.playerId ||
            current.accountId !== guest.accountId || current.loginAt !== guest.loginAt ||
            (expectedKey !== undefined && key !== expectedKey)) {
            throw new AuthError('GUEST_SESSION_INVALID', '游客会话已变更或过期，请重新登录');
        }
        return key;
    }

    private _removeGuestKey(key: string): void {
        const current = this.storage.read(GUEST_CREDENTIAL_KEY);
        if (current.status === 'found' && current.value === key) {
            this.storage.remove(GUEST_CREDENTIAL_KEY);
            this.rejectedGuestKey = undefined;
        }
    }

    private async _platformCredential(): Promise<PlatformLoginCredential> {
        const option = this.provider.option;
        if (!option.available) {
            throw new AuthError(
                'LOGIN_UNAVAILABLE',
                option.buttonLabel || '请在小游戏内登录'
            );
        }
        if (!this.net.available) {
            throw new AuthError(
                'LOGIN_NOT_CONFIGURED',
                `${option.label}登录暂未开通`
            );
        }

        try {
            return await this.provider.login();
        } catch (err) {
            throw this._toAuthError(err, option.label);
        }
    }

    private async _platformSession(
        endpoint: string, payload: Record<string, string>, guest?: PlayerSession
    ): Promise<PlayerSession> {
        const option = this.provider.option;
        const uncertain = `无法确认绑定结果，请重试或使用${option.label}登录恢复账号`;
        let data: AuthData;
        try {
            data = await this.net.post<AuthData>(endpoint, payload, guest ? { token: guest.token } : undefined);
        } catch (err) {
            if (err instanceof NetworkError) {
                if (err.kind === 'config') {
                    throw new AuthError('LOGIN_NOT_CONFIGURED', `${option.label}登录暂未开通`);
                }
                const fallback = guest ? uncertain : `${option.label}登录失败，请重试`;
                if (err.kind === 'server') throw new AuthError(err.code, err.serverMessage || fallback);
                if (err.kind === 'response') throw new AuthError(guest ? 'BIND_FAILED' : 'LOGIN_FAILED', fallback);
            }
            throw new AuthError('NETWORK_ERROR', guest ? uncertain : '网络连接失败，请重试');
        }
        const player = data.player || {};
        if (guest && (data.platform !== option.id || player.player_id !== guest.playerId)) {
            throw new AuthError('BIND_FAILED', '绑定返回的账号或平台不匹配，请重试');
        }
        const session = {
            mode: option.id,
            accountId: player.player_id,
            playerId: player.player_id,
            displayName: String(player.display_name || '潮玩玩家'),
            balance: readBalance(player.balance),
            inventory: readInventory(player.inventory),
            token: data.game_token,
            expiresAt: data.expires_at ?? null,
            loginAt: Date.now(),
        };
        if (!isValidSession(session)) {
            throw new AuthError(guest ? 'BIND_FAILED' : 'LOGIN_FAILED', guest ? uncertain : '登录会话无效，请重试');
        }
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
                        `${label}登录暂未开通`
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

    private _save(session: PlayerSession, message = '无法保存登录状态，请检查本机存储后重试'): void {
        if (!this.storage.set(SESSION_KEY, session)) {
            throw new AuthError('STORAGE_ERROR', message);
        }
    }
}

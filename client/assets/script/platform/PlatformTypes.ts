/**
 * 平台能力接口（游戏层唯一需要认识的平台契约）。
 *
 * 设计要点：
 * - 每个能力单独成接口（IAuthProvider / IHttpClient / IDeviceService），
 *   平台适配器按需实现，游戏层只通过接口调用；
 * - IPlatform 是能力的门面（Facade），业务代码不直接访问 wx / tt / fetch；
 * - 新增平台只需新增一个 IPlatform 实现并在 PlatformFactory 注册，
 *   不需要修改登录、网络或 UI 代码。
 */

export interface PlatformProfile {
    nickname?: string;
    avatarUrl?: string;
}

/** 平台品牌图标标识；由 UI 层按标识绘制，平台层不依赖渲染引擎。 */
export type LoginButtonIcon = 'wechat';

export interface LoginButtonTheme {
    /** 按钮主色 */
    baseColor: string;
    /** 按钮底部厚度色 */
    depthColor: string;
    /** 按钮文字颜色 */
    textColor: string;
    /** 品牌图标；没有则为空 */
    icon?: LoginButtonIcon;
    /** 文案为图标让出的水平偏移 */
    labelOffsetX?: number;
}

export interface PlatformLoginOption {
    /** 登录方式标识，会写入 PlayerSession.mode 作为存档隔离键 */
    id: string;
    /** 登录方式显示名，例如「微信」「抖音」 */
    label: string;
    /** 登录按钮文案 */
    buttonLabel: string;
    /** 当前环境是否提供一键登录 */
    available: boolean;
    /** 登录按钮品牌样式 */
    theme: LoginButtonTheme;
}

/** 平台登录凭证；后端地址和请求体由平台适配器组装，AuthService 不感知差异。 */
export interface PlatformLoginCredential {
    /** 服务端登录接口路径，例如 /v1/auth/wechat */
    endpoint: string;
    /** 交给服务端换取登录态的请求体 */
    payload: Record<string, string>;
}

export interface IAuthProvider {
    readonly option: PlatformLoginOption;
    /** 向平台申请登录凭证；不在此处做后端交换 */
    login(): Promise<PlatformLoginCredential>;
    /** 尽力获取平台昵称；用户拒绝或平台不提供时返回 null，不阻塞登录 */
    getProfile(): Promise<PlatformProfile | null>;
}

export interface HttpRequestOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
    /** 超时毫秒数，默认由具体客户端决定 */
    timeoutMs?: number;
}

export interface HttpResponse<T = unknown> {
    statusCode: number;
    data: T;
}

export interface IHttpClient {
    request<T = unknown>(url: string, options?: HttpRequestOptions): Promise<HttpResponse<T>>;
}

export interface IDeviceService {
    vibrateShort(): void;
}

/** wx / tt getUpdateManager() 的最小契约。 */
export interface PackageUpdateManager {
    onCheckForUpdate?: (cb: (res: { hasUpdate?: boolean }) => void) => void;
    onUpdateReady?: (cb: () => void) => void;
    onUpdateFailed?: (cb: (err?: unknown) => void) => void;
    applyUpdate?: () => void;
}

/** 整包更新能力：小游戏用于下发逻辑修复，Web 为空实现。 */
export interface IPackageUpdater {
    /** 当前平台是否支持整包更新 */
    readonly supported: boolean;
    /** 新包是否已下载完成 */
    readonly ready: boolean;
    /** 开始监听更新（幂等）；下载完成后会弹窗提示重启 */
    listen(): void;
    /** 已下载完成时立即重启；返回 true 表示已触发重启 */
    applyIfReady(): boolean;
}

/** 平台能力门面：游戏层只依赖这个接口。 */
export interface IPlatform {
    readonly name: string;
    readonly auth: IAuthProvider;
    readonly http: IHttpClient;
    readonly device: IDeviceService;
    readonly update: IPackageUpdater;
}

// ---------------------------------------------------------------- 平台错误

export type PlatformAuthErrorCode = 'LOGIN_UNAVAILABLE' | 'LOGIN_FAILED' | 'NO_CREDENTIAL';

/** 平台登录失败；AuthService 统一转换成面向玩家的 AuthError。 */
export class PlatformAuthError extends Error {
    readonly code: PlatformAuthErrorCode;

    constructor(code: PlatformAuthErrorCode, message: string) {
        super(message);
        this.code = code;
        this.name = 'PlatformAuthError';
    }
}

export type PlatformHttpErrorCode = 'NETWORK_ERROR' | 'UNSUPPORTED';

/** 平台网络层失败；不包含业务错误码。 */
export class PlatformHttpError extends Error {
    readonly code: PlatformHttpErrorCode;

    constructor(code: PlatformHttpErrorCode, message: string) {
        super(message);
        this.code = code;
        this.name = 'PlatformHttpError';
    }
}

/** 把 wx / tt 回调里的 errMsg、Error 等统一转成可读文案。 */
export function describeError(err: unknown): string {
    if (!err) {
        return '未知错误';
    }
    if (typeof err === 'string') {
        return err;
    }
    if (typeof err === 'object') {
        const value = err as { errMsg?: unknown; message?: unknown };
        if (typeof value.errMsg === 'string' && value.errMsg) {
            return value.errMsg;
        }
        if (typeof value.message === 'string' && value.message) {
            return value.message;
        }
    }
    try {
        return String(err);
    } catch {
        return '未知错误';
    }
}

// ---------------------------------------------------------------- 小游戏宿主

/**
 * 微信 / 抖音在登录、请求、震动等 API 上高度一致。
 * 这里只声明适配层真正用到的最小宿主契约，避免把 any 扩散到业务代码。
 */
export interface MiniGameLoginResult {
    code?: string;
    anonymousCode?: string;
}

export interface MiniGameRequestResult {
    statusCode?: number;
    data?: unknown;
}

export interface MiniGameProfileResult {
    userInfo?: {
        nickName?: string;
        avatarUrl?: string;
    };
    nickName?: string;
    avatarUrl?: string;
}

export interface MiniGameHost {
    login?: (options: {
        success?: (res: MiniGameLoginResult) => void;
        fail?: (err: unknown) => void;
    }) => void;
    request?: (options: {
        url: string;
        method?: string;
        data?: unknown;
        header?: Record<string, string>;
        timeout?: number;
        success?: (res: MiniGameRequestResult) => void;
        fail?: (err: unknown) => void;
    }) => void;
    vibrateShort?: (options?: { type?: 'heavy' | 'medium' | 'light' }) => void;
    getUpdateManager?: () => PackageUpdateManager | null;
    showModal?: (options: {
        title?: string;
        content?: string;
        showCancel?: boolean;
        confirmText?: string;
        cancelText?: string;
        success?: (res: { confirm?: boolean; cancel?: boolean }) => void;
        fail?: (err?: unknown) => void;
    }) => void;
    getUserProfile?: (options: {
        desc?: string;
        success?: (res: MiniGameProfileResult) => void;
        fail?: (err?: unknown) => void;
    }) => void;
    getUserInfo?: (options: {
        withCredentials?: boolean;
        success?: (res: MiniGameProfileResult) => void;
        fail?: (err?: unknown) => void;
    }) => void;
}

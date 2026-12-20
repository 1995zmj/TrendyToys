import type { JsonAsset } from 'cc';
import type { ResLoader } from 'db://oops-framework/core/common/loader/ResLoader';
import { PlatformHttpError, type HttpResponse, type IHttpClient } from '../platform/PlatformTypes';
import type { OopsChannels } from './OopsChannels';

interface NetworkServices {
    resources?: Pick<ResLoader, 'loadRemote'>;
    channels?: OopsChannels;
    log?: (message: string) => void;
}

interface RequestOptions {
    /** 只用于本次请求。公开接口、登录和 CDN 请求不继承任何玩家的凭证。 */
    token?: string;
    timeoutMs?: number;
}

interface ApiEnvelope<T> {
    ok?: boolean;
    data?: T;
    error?: { code?: string; message?: string };
}

/** 区分服务端明确拒绝、响应异常和传输失败，交给业务层决定是否查单。 */
export class NetworkError extends Error {
    constructor(
        readonly kind: 'config' | 'transport' | 'response' | 'server',
        readonly code: string,
        readonly statusCode = 0,
        readonly serverMessage?: string,
    ) {
        super(code);
        this.name = 'NetworkError';
    }
}

function unwrap<T>({ statusCode, data }: HttpResponse<ApiEnvelope<T>>): T {
    if (statusCode >= 200 && statusCode < 300 && data?.ok === true && !data.error && data.data != null) {
        return data.data;
    }
    const code = data?.error?.code;
    if (data?.ok === false && typeof code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(code)) {
        const message = data.error?.message;
        throw new NetworkError('server', code, statusCode, typeof message === 'string' ? message : undefined);
    }
    // 网关或旧版服务可能只返回 HTTP 状态，没有 JSON 错误体。
    if (statusCode === 401) throw new NetworkError('server', 'UNAUTHENTICATED', statusCode, '请重新登录');
    if (statusCode === 404) throw new NetworkError('server', 'NOT_FOUND', statusCode, '服务接口暂未开放');
    throw new NetworkError('response', 'INVALID_RESPONSE', statusCode);
}

/** Main 在选服后创建一次。HTTP 走平台适配器，推送使用按需连接的 Oops 通道。 */
export class NetworkManager {
    readonly baseUrl: string;

    constructor(
        private readonly http: IHttpClient,
        baseUrl: string,
        private readonly timeoutMs = 8000,
        private readonly services: NetworkServices = {},
    ) {
        this.baseUrl = baseUrl.trim().replace(/\/+$/, '');
    }

    get available(): boolean { return !!this.baseUrl; }
    get channels(): OopsChannels | undefined { return this.services.channels; }

    get<T>(path: string, options: RequestOptions = {}): Promise<T> {
        return this.gameRequest<T>('GET', path, undefined, options);
    }

    post<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
        return this.gameRequest<T>('POST', path, body, options);
    }

    /** 热更 JSON 交给 Oops 下载。独立于游戏网关和登录凭证，重试由启动流程决定。 */
    loadRemoteJson<T = unknown>(url: string, timeoutMs = 5000): Promise<T> {
        return this.execute('GET CDN', timeoutMs, async () => {
            const res = this.services.resources;
            if (!res) throw new NetworkError('config', 'UNSUPPORTED');
            if (!/^https?:\/\/[^/\s?#]+(?:[/?][^\s#]*)?$/i.test(url)) {
                throw new NetworkError('config', 'INVALID_URL');
            }
            const asset = await res.loadRemote<JsonAsset>(url, {
                ext: '.json', xhrTimeout: timeoutMs, maxRetryCount: 0,
                // 引擎使用 reloadAsset，小游戏下载适配层另外读取 reload。
                reloadAsset: true, reload: true, cacheAsset: false, cacheEnabled: false,
            });
            if (asset?.json == null) throw new NetworkError('response', 'INVALID_RESPONSE');
            return asset.json as T;
        });
    }

    private async gameRequest<T>(
        method: 'GET' | 'POST', path: string, body: unknown, { token, timeoutMs }: RequestOptions,
    ): Promise<T> {
        if (!this.available) throw new NetworkError('config', 'UNSUPPORTED');
        const route = path.split('?')[0];
        if (!/^\/(?!\/)/.test(path) || /[\\#\s]/.test(path) || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(route)) {
            throw new NetworkError('config', 'INVALID_PATH');
        }
        const headers: Record<string, string> = {};
        if (method === 'POST') headers['content-type'] = 'application/json';
        if (token) headers.Authorization = 'Bearer ' + token;
        const timeout = timeoutMs ?? this.timeoutMs;
        return this.execute(method + ' ' + route, timeout, async () => {
            const response = await this.http.request<ApiEnvelope<T>>(this.baseUrl + path, {
                method, body, headers, timeoutMs: timeout,
            });
            if (!Number.isInteger(response?.statusCode) || response.statusCode < 100 || response.statusCode > 599) {
                throw new NetworkError('transport', 'NETWORK_ERROR');
            }
            return unwrap(response);
        });
    }

    /** 每次调用独立完成。宿主不回调时兜底超时，不对登录、绑定或消费做自动重发。 */
    private async execute<T>(label: string, timeoutMs: number, task: () => Promise<T>): Promise<T> {
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new NetworkError('config', 'INVALID_TIMEOUT');
        const start = Date.now();
        let timer: ReturnType<typeof setTimeout>;
        const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new NetworkError('transport', 'TIMEOUT')), timeoutMs);
        });
        let result = 'OK';
        try {
            return await Promise.race([task(), deadline]);
        } catch (cause) {
            const error = cause instanceof NetworkError ? cause
                : cause instanceof PlatformHttpError && cause.code === 'UNSUPPORTED'
                    ? new NetworkError('config', 'UNSUPPORTED') : new NetworkError('transport', 'NETWORK_ERROR');
            result = error.statusCode ? error.statusCode + ' ' + error.code : error.code;
            throw error;
        } finally {
            clearTimeout(timer);
            // 不记录请求体、请求头、查询参数、CDN 地址和原始错误。
            try { this.services.log?.(`${label} ${result} ${Date.now() - start}ms`); }
            catch { /* 日志失败不能改变业务结果。 */ }
        }
    }
}

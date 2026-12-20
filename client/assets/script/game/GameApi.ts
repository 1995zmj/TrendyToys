import type { IHttpClient } from '../platform/PlatformTypes';
import { PlatformHttpError } from '../platform/PlatformTypes';

export interface ApiErrorBody {
    code?: string;
    message?: string;
}

/** 后端统一响应包裹：{ ok, data?, error? } */
export interface ApiEnvelope<T> {
    /** 使用平台返回的 HTTP 状态，业务层据此区分拒绝请求和结算结果未知。 */
    statusCode?: number;
    ok?: boolean;
    data?: T;
    error?: ApiErrorBody;
}

export interface ApiRequestOptions {
    token?: string;
    timeoutMs?: number;
}

/**
 * game-api 客户端。
 *
 * 只依赖 IHttpClient，不关心当前是微信、抖音还是浏览器；
 * 超时、鉴权头、响应包裹解析都收敛在这里。
 */
export class GameApi {
    constructor(
        private readonly _http: IHttpClient,
        private readonly _baseUrl: string,
        private readonly _timeoutMs = 8000
    ) {}

    get available(): boolean {
        return !!this._baseUrl;
    }

    get<T>(path: string, options: ApiRequestOptions = {}): Promise<ApiEnvelope<T> | null> {
        return this.request<T>('GET', path, undefined, options);
    }

    post<T>(
        path: string,
        body: unknown,
        options: ApiRequestOptions = {}
    ): Promise<ApiEnvelope<T> | null> {
        return this.request<T>('POST', path, body, options);
    }

    private async request<T>(
        method: 'GET' | 'POST', path: string, body: unknown, options: ApiRequestOptions
    ): Promise<ApiEnvelope<T> | null> {
        if (!this._baseUrl) {
            throw new PlatformHttpError('UNSUPPORTED', '服务地址未配置');
        }
        const url = `${this._baseUrl.replace(/\/+$/, '')}${path}`;
        const headers: Record<string, string> = {};
        if (method === 'POST') headers['content-type'] = 'application/json';
        if (options.token) {
            headers.Authorization = `Bearer ${options.token}`;
        }
        const { data, statusCode } = await this._http.request<ApiEnvelope<T>>(url, {
            method, body,
            headers,
            timeoutMs: options.timeoutMs ?? this._timeoutMs,
        });
        if (statusCode === 401) {
            const error = data?.error?.code ? data.error : { code: 'UNAUTHENTICATED', message: '请重新登录' };
            return { ok: false, statusCode, error };
        }
        if (statusCode === 404 && !data?.error?.code) {
            return { ok: false, statusCode, error: { code: 'NOT_FOUND', message: '服务接口暂未开放' } };
        }
        return data && typeof data === 'object' && !Array.isArray(data) ? { ...data, statusCode } : null;
    }
}

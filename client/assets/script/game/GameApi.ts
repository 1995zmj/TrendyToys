import type { IHttpClient } from '../platform/PlatformTypes';
import { PlatformHttpError } from '../platform/PlatformTypes';

export interface ApiErrorBody {
    code?: string;
    message?: string;
}

/** 后端统一响应包裹：{ ok, data?, error? } */
export interface ApiEnvelope<T> {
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

    async post<T>(
        path: string,
        body: unknown,
        options: ApiRequestOptions = {}
    ): Promise<ApiEnvelope<T> | null> {
        if (!this._baseUrl) {
            throw new PlatformHttpError('UNSUPPORTED', '服务地址未配置');
        }
        const url = `${this._baseUrl.replace(/\/+$/, '')}${path}`;
        const headers: Record<string, string> = {
            'content-type': 'application/json',
        };
        if (options.token) {
            headers.Authorization = `Bearer ${options.token}`;
        }
        const response = await this._http.request<ApiEnvelope<T>>(url, {
            method: 'POST',
            body,
            headers,
            timeoutMs: options.timeoutMs ?? this._timeoutMs,
        });
        const data = response.data;
        if (response.statusCode === 404 && !data?.error?.code) {
            return { ok: false, error: { code: 'NOT_FOUND', message: '服务接口暂未开放' } };
        }
        return data && typeof data === 'object' ? data : null;
    }
}

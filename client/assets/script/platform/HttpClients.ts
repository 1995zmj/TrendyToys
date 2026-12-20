import type { HttpRequestOptions, HttpResponse, IHttpClient, MiniGameHost } from './PlatformTypes';
import { PlatformHttpError } from './PlatformTypes';

const DEFAULT_TIMEOUT_MS = 8000;

/** 小游戏（wx / tt）网络适配：两者 request 参数一致。 */
export class MiniGameHttpClient implements IHttpClient {
    constructor(private readonly _host: MiniGameHost) {}

    request<T = unknown>(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse<T>> {
        if (typeof this._host.request !== 'function') {
            return Promise.reject(
                new PlatformHttpError('UNSUPPORTED', '当前平台不支持网络请求')
            );
        }
        return new Promise<HttpResponse<T>>((resolve, reject) => {
            this._host.request!({
                url,
                method: options.method ?? 'GET',
                data: options.body,
                header: options.headers ?? {},
                timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
                success: (res) => {
                    resolve({
                        statusCode: Number(res?.statusCode) || 0,
                        data: parseBody<T>(res?.data),
                    });
                },
                fail: reject,
            });
        }).catch(() => {
            // 宿主也可能同步抛错。原始错误可能包含请求内容。
            throw new PlatformHttpError('NETWORK_ERROR', '网络连接失败');
        });
    }
}

/** 浏览器 / Web 网络适配。 */
export class BrowserHttpClient implements IHttpClient {
    async request<T = unknown>(
        url: string,
        options: HttpRequestOptions = {}
    ): Promise<HttpResponse<T>> {
        if (typeof fetch !== 'function') {
            throw new PlatformHttpError('UNSUPPORTED', '当前环境不支持网络请求');
        }

        const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

        try {
            // 登录凭证在请求体中，已有会话的令牌在请求头中。仅公开查询允许跳转。
            const sensitive = options.body !== undefined ||
                Object.keys(options.headers ?? {}).some(key => key.toLowerCase() === 'authorization');
            const response = await fetch(url, {
                method: options.method ?? 'GET',
                headers: options.headers,
                body: options.body === undefined ? undefined : JSON.stringify(options.body),
                redirect: sensitive ? 'error' : 'follow',
                signal: controller ? controller.signal : undefined,
            });
            let data: T = null as T;
            try {
                data = (await response.json()) as T;
            } catch (error) {
                // 非 JSON 响应仍保留状态码，读响应时发生的断网、超时向上报告。
                if (!(error instanceof SyntaxError)) throw error;
            }
            return { statusCode: response.status, data };
        } catch {
            throw new PlatformHttpError('NETWORK_ERROR', '网络连接失败');
        } finally {
            if (timer !== null) {
                clearTimeout(timer);
            }
        }
    }
}

/** wx / tt 的 data 可能是 JSON 字符串，也可能是对象。 */
function parseBody<T>(value: unknown): T {
    if (typeof value !== 'string') {
        return value as T;
    }
    try {
        return JSON.parse(value) as T;
    } catch {
        return null as T;
    }
}

import { sys } from 'cc';

/**
 * 本地存储封装。
 * Web 和微信小游戏都由 sys.localStorage 适配，业务层不直接碰平台 API。
 */
export class Storage {
    static get<T>(key: string, fallback: T): T {
        try {
            const raw = sys.localStorage.getItem(key);
            if (raw === null || raw === undefined) {
                return fallback;
            }
            return JSON.parse(raw) as T;
        } catch (err) {
            console.warn(`[Storage] read failed: ${key}`, err);
            return fallback;
        }
    }

    static set<T>(key: string, value: T): void {
        try {
            sys.localStorage.setItem(key, JSON.stringify(value));
        } catch (err) {
            console.warn(`[Storage] write failed: ${key}`, err);
        }
    }

    static remove(key: string): void {
        sys.localStorage.removeItem(key);
    }

    static clear(): void {
        sys.localStorage.clear();
    }
}

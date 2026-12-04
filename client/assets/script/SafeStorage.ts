import { sys } from 'cc';
import { PREVIEW } from 'cc/env';
import { oops } from '../../extensions/oops-plugin-framework/assets/core/Oops';

/**
 * 本地存储封装。
 *
 * 统一走 oops.storage（发布包会加密键名与值），同时兼容旧版本直接写在
 * sys.localStorage 里的明文 JSON：读取时未命中就直读旧 key，迁移成功后删除。
 *
 * 注意：
 * - 只能在 Root 完成 resources/config.json 加载之后调用；
 * - 编辑器预览（PREVIEW）下 oops.storage 不加密，旧 key 与新 key 相同，不需要迁移；
 * - 发布包下键名会被加密，旧明文 key 只能通过 sys.localStorage 直读。
 */
export class SafeStorage {
    static get<T>(key: string, fallback: T): T {
        const raw = this.read(key);
        if (raw !== null) {
            try {
                return JSON.parse(raw) as T;
            } catch (err) {
                console.warn(`[SafeStorage] 解析失败: ${key}`, err);
                return fallback;
            }
        }

        if (PREVIEW) {
            // 预览环境不加密，oops.storage.get 已经直读同一个 key
            return fallback;
        }

        try {
            const legacy = sys.localStorage.getItem(key);
            if (legacy !== null && legacy !== '') {
                const value = JSON.parse(legacy) as T;
                if (this.set(key, value)) {
                    sys.localStorage.removeItem(key);
                }
                return value;
            }
        } catch (err) {
            console.warn(`[SafeStorage] 旧存档迁移失败: ${key}`, err);
        }

        return fallback;
    }

    /** 写入成功返回 true；迁移旧存档时只有成功才删除明文 key */
    static set<T>(key: string, value: T): boolean {
        try {
            oops.storage.set(key, JSON.stringify(value));
            return true;
        } catch (err) {
            console.error(`[SafeStorage] 写入失败: ${key}`, err);
            return false;
        }
    }

    static remove(key: string): void {
        try {
            oops.storage.remove(key);
        } catch (err) {
            // 存储模块尚未初始化时忽略
        }
        try {
            sys.localStorage.removeItem(key);
        } catch (err) {
            // ignore
        }
    }

    private static read(key: string): string | null {
        try {
            if (!oops.storage) {
                return null;
            }
            const raw = oops.storage.get(key, '');
            return raw === '' || raw == null ? null : raw;
        } catch (err) {
            return null;
        }
    }
}

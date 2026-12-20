interface StorageBackend {
    get(key: string, fallback: string): string;
    set(key: string, value: string): void;
    remove(key: string): void;
}

interface LegacyStorage {
    getItem(key: string): string | null;
    removeItem(key: string): void;
}

export type StorageRead =
    | { status: 'found'; value: unknown }
    | { status: 'missing' | 'invalid' | 'unavailable' };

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
    constructor(
        private readonly backend: StorageBackend,
        private readonly legacy?: LegacyStorage,
        private readonly prefix = '',
    ) {}

    /** 身份凭证等关键数据应显式处理读取失败，只有 missing 才允许自动创建。 */
    read(key: string): StorageRead {
        let raw: string | null;
        let legacy = false;
        try {
            raw = this.backend.get(this.prefix + key, '');
            if (this.legacy && (raw == null || raw === '')) {
                raw = this.legacy.getItem(this.prefix + key);
                legacy = true;
            }
        } catch {
            return { status: 'unavailable' };
        }
        // 小游戏宿主在键不存在时可能返回空字符串。
        if (raw == null || raw === '') return { status: 'missing' };

        let value: unknown;
        try {
            value = JSON.parse(raw);
        } catch {
            return { status: 'invalid' };
        }
        if (legacy && this.set(key, value)) {
            try {
                this.legacy!.removeItem(this.prefix + key);
            } catch {
                console.warn(`[SafeStorage] 旧存档清理失败: ${key}`);
            }
        }
        return { status: 'found', value };
    }

    /** 写入成功返回 true；迁移旧存档时只有成功才删除明文 key */
    set<T>(key: string, value: T): boolean {
        try {
            this.backend.set(this.prefix + key, JSON.stringify(value));
            return true;
        } catch (err) {
            console.error(`[SafeStorage] 写入失败: ${key}`, err);
            return false;
        }
    }

    remove(key: string): void {
        try {
            this.backend.remove(this.prefix + key);
        } catch {
            console.warn(`[SafeStorage] 删除失败: ${key}`);
        }
        try {
            this.legacy?.removeItem(this.prefix + key);
        } catch {
            console.warn(`[SafeStorage] 旧存档清理失败: ${key}`);
        }
    }
}

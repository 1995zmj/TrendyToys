import { IPackageUpdater, MiniGameHost, PackageUpdateManager } from './PlatformTypes';

/**
 * 微信 / 抖音整包更新。
 *
 * 小游戏不允许远程下发可执行代码，逻辑改动只能走平台整包更新。
 * 这里在启动时调用 getUpdateManager() 监听新包下载；下载完成后弹窗提示重启，
 * 玩家确认后 applyUpdate() 自动重启并加载新包。
 */
export class MiniGamePackageUpdater implements IPackageUpdater {
    private _ready = false;
    private _listening = false;
    private _manager: PackageUpdateManager | null = null;

    constructor(private readonly _host: MiniGameHost) {}

    get supported(): boolean {
        return typeof this._host.getUpdateManager === 'function';
    }

    get ready(): boolean {
        return this._ready;
    }

    listen(): void {
        if (this._listening || !this.supported) {
            return;
        }
        this._listening = true;

        try {
            const manager = this._host.getUpdateManager!();
            if (!manager) {
                return;
            }
            this._manager = manager;

            manager.onCheckForUpdate?.((res) => {
                if (res && res.hasUpdate) {
                    console.log('[HotUpdate] 发现整包更新，开始下载');
                }
            });
            manager.onUpdateReady?.(() => {
                this._ready = true;
                console.log('[HotUpdate] 整包更新已下载');
                this.promptRestart();
            });
            manager.onUpdateFailed?.((err) => {
                console.warn('[HotUpdate] 整包更新下载失败', err);
            });
        } catch (err) {
            console.warn('[HotUpdate] getUpdateManager 初始化失败', err);
        }
    }

    /** 已下载完成时立即重启；返回 true 表示已触发重启。 */
    applyIfReady(): boolean {
        if (!this._ready || typeof this._manager?.applyUpdate !== 'function') {
            return false;
        }
        try {
            console.log('[HotUpdate] 应用整包更新并重启');
            this._manager.applyUpdate();
            return true;
        } catch (err) {
            console.warn('[HotUpdate] applyUpdate 失败', err);
            return false;
        }
    }

    private promptRestart(): void {
        if (typeof this._host.showModal !== 'function') {
            return;
        }
        this._host.showModal({
            title: '更新提示',
            content: '新版本已下载完成，重启后生效',
            showCancel: true,
            confirmText: '立即重启',
            cancelText: '稍后',
            success: (res) => {
                if (res && res.confirm) {
                    this.applyIfReady();
                }
            },
        });
    }
}

/** Web 没有整包更新概念，保持接口一致。 */
export class NoopPackageUpdater implements IPackageUpdater {
    readonly supported = false;
    readonly ready = false;

    listen(): void {
        // no-op
    }

    applyIfReady(): boolean {
        return false;
    }
}

import { Prefab } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import type { UIID } from './UIAssets';
import type { UIConfigData, PageConfig } from './UIConfig';

type PageView<K extends UIID> = InstanceType<(typeof UIConfigData)[K]['view']>;

export class Pages {
    private static configs?: typeof UIConfigData;
    private static readonly opening = new Map<UIID, { cancelled: boolean }>();

    /** 由入口装配，避免页面在加载模块时反向导入包含自身的注册表。 */
    static init(configs: typeof UIConfigData): void {
        oops.gui.init(configs);
        this.configs = configs;
    }

    /** 加载资源、挂载对应 View 并完成初始化后返回；初始化失败时移除页面。 */
    static async open<K extends UIID>(
        id: K,
        ...args: Parameters<PageView<K>['onAdded']>
    ): Promise<PageView<K>> {
        if (!this.configs) throw new Error('页面尚未初始化');
        if (this.opening.has(id) || oops.gui.has(id)) throw new Error('页面已打开或正在打开: ' + id);
        const request = { cancelled: false };
        this.opening.set(id, request);
        const config: PageConfig = this.configs[id];
        const checkActive = () => {
            if (request.cancelled) throw new Error('已取消打开页面 ' + config.prefab);
        };
        let opened = false;
        try {
            // Oops 在资源缺失时可能一直等待；弹窗层还要求遮罩预先进入缓存。
            const bundle = oops.res.getBundle(config.bundle!);
            for (const path of [config.prefab, ...(config.preload ?? [])]) {
                const prefab = bundle?.get(path, Prefab) ?? await oops.res.load(config.bundle!, path, Prefab);
                if (!prefab) throw new Error('无法加载页面资源 ' + path);
                checkActive();
            }
            const node = await oops.gui.open(id, { data: args[0] });
            if (!node) throw new Error('无法打开页面 ' + config.prefab);
            opened = true;
            checkActive();
            const existing = node.getComponent(config.view);
            // 预制体自带或缓存的组件已由 Oops 调过 onAdded，只初始化动态挂载的组件。
            const page = existing ?? node.addComponent(config.view);
            if (!existing && await page.onAdded(args[0]) === false) throw new Error('页面初始化失败 ' + config.prefab);
            checkActive();
            return page as PageView<K>;
        } catch (error) {
            if (opened) oops.gui.remove(id);
            throw error;
        } finally {
            this.opening.delete(id);
        }
    }

    static close(id: UIID): void {
        const request = this.opening.get(id);
        // Oops 在加载期间尚无可移除的节点，交由 open 在异步步骤完成后清理。
        if (request) request.cancelled = true;
        else oops.gui.remove(id);
    }
}

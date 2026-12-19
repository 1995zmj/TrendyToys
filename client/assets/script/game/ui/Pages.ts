import { Prefab } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { UIConfigData, UIID, PageConfig } from './UIConfig';

type PageView<K extends UIID> = InstanceType<(typeof UIConfigData)[K]['view']>;

export class Pages {
    private static readonly opening = new Set<UIID>();

    /** 加载资源、挂载对应 View 并完成初始化后返回；初始化失败时移除页面。 */
    static async open<K extends UIID>(
        id: K,
        ...args: Parameters<PageView<K>['onAdded']>
    ): Promise<PageView<K>> {
        if (this.opening.has(id) || oops.gui.has(id)) throw new Error('页面已打开或正在打开: ' + id);
        this.opening.add(id);
        const config: PageConfig = UIConfigData[id];
        let opened = false;
        try {
            // Oops 在资源缺失时可能一直等待；弹窗层还要求遮罩预先进入缓存。
            for (const path of [config.prefab, ...(config.preload ?? [])]) {
                if (!await oops.res.load(config.bundle!, path, Prefab)) throw new Error('无法加载页面资源 ' + path);
            }
            const node = await oops.gui.open(id, { data: args[0] });
            if (!node) throw new Error('无法打开页面 ' + config.prefab);
            opened = true;
            const existing = node.getComponent(config.view);
            // 缓存窗口的 onAdded 已由 Oops 调用；新窗口在动态挂载后初始化。
            const page = existing ?? node.addComponent(config.view);
            if (!existing && await page.onAdded(args[0]) === false) throw new Error('页面初始化失败 ' + config.prefab);
            return page as PageView<K>;
        } catch (error) {
            if (opened) Pages.close(id);
            throw error;
        } finally {
            this.opening.delete(id);
        }
    }

    static close(id: UIID): void {
        oops.gui.remove(id);
    }
}

/** 页面资源清单不依赖 View、框架或引擎，供界面注册和热更验收共用。 */
export enum UIID {
    Login = 1,
    HotUpdate,
    Home,
    CommonDialog,
    Points,
    Exchange,
}

interface PageAsset {
    bundle: string;
    prefab: string;
    preload?: string[];
    optional?: boolean;
}

export const pageAssets: Record<UIID, PageAsset> = {
    // 下载 game 前就需要启动页。
    [UIID.HotUpdate]: { bundle: 'resources', prefab: 'ui/hotupdate/hotupdate' },
    [UIID.Login]: { bundle: 'game', prefab: 'ui/login/login' },
    [UIID.Home]: { bundle: 'game', prefab: 'ui/home/home' },
    [UIID.Points]: { bundle: 'game', prefab: 'ui/points/points', preload: ['common/prefab/mask'] },
    // 旧版 game 包没有独立兑换页，缺少此预制体时仍可登录和查看明细。
    [UIID.Exchange]: { bundle: 'game', prefab: 'ui/exchange/exchange', preload: ['common/prefab/mask'], optional: true },
    [UIID.CommonDialog]: {
        bundle: 'game', prefab: 'ui/shared/dialog/CommonDialog', preload: ['common/prefab/mask'],
    },
};

/** 大厅子页首次打开时实例化，祈愿与图鉴共用一个实时立绘。 */
export const WishStageAsset = {
    bundle: 'game', prefab: 'ui/shared/wish/WishStage', preview: 'portraits/PortraitScene',
} as const;

export function requiredGamePrefabs(): string[] {
    const paths = new Set<string>();
    for (const id of Object.keys(pageAssets)) {
        const asset = pageAssets[Number(id) as UIID];
        if (asset.bundle !== 'game' || asset.optional) continue;
        paths.add(asset.prefab);
        for (const path of asset.preload ?? []) paths.add(path);
    }
    paths.add(WishStageAsset.prefab);
    paths.add(WishStageAsset.preview);
    return Array.from(paths);
}

import { LayerType } from 'db://oops-framework/core/gui/layer/LayerEnum';
import { UIConfig } from 'db://oops-framework/core/gui/layer/UIConfig';

/** 随页面实例化的公共组件，不单独占用 GUI 窗口。 */
export const CommonDialogAsset = { bundle: 'game', prefab: 'ui/shared/dialog/CommonDialog' } as const;

/** 大厅内的祈愿与图鉴首次打开时实例化，共用一个实时立绘。 */
export const WishStageAsset = {
    bundle: 'game', prefab: 'ui/shared/wish/WishStage', preview: 'portraits/PortraitScene',
} as const;

/** 界面唯一标识 */
export enum UIID {
    Login = 1,
    HotUpdate,
    Home,
}

/** Oops GUI 界面配置 */
export const UIConfigData: { [key: number]: UIConfig } = {
    // 热更启动页必须在 resources 首包里，否则还没下载 game 包就无界面可用
    [UIID.HotUpdate]: { layer: LayerType.UI, prefab: 'ui/hotupdate/hotupdate', bundle: 'resources' },
    [UIID.Login]: { layer: LayerType.UI, prefab: 'ui/login/login', bundle: 'game' },
    [UIID.Home]: { layer: LayerType.UI, prefab: 'ui/home/home', bundle: 'game' },
};

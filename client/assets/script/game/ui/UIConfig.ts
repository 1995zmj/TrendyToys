import { LayerType } from 'db://oops-framework/core/gui/layer/LayerEnum';
import { UIConfig } from 'db://oops-framework/core/gui/layer/UIConfig';

/** 界面唯一标识 */
export enum UIID {
    Login = 1,
    Game,
    Collection,
    Refill,
    Complete,
    Gm,
    HotUpdate,
}

/** Oops GUI 界面配置 */
export const UIConfigData: { [key: number]: UIConfig } = {
    // 热更启动页必须在 resources 首包里，否则还没下载 game 包就无界面可用
    [UIID.HotUpdate]: { layer: LayerType.UI, prefab: 'hotupdate/prefab/hotupdate', bundle: 'resources' },
    [UIID.Login]: { layer: LayerType.UI, prefab: 'gui/prefab/login', bundle: 'game' },
    [UIID.Game]: { layer: LayerType.UI, prefab: 'gui/prefab/game', bundle: 'game' },
    [UIID.Collection]: { layer: LayerType.PopUp, prefab: 'gui/prefab/collection', bundle: 'game', mask: true },
    [UIID.Refill]: { layer: LayerType.Dialog, prefab: 'gui/prefab/refill', bundle: 'game', mask: true },
    [UIID.Complete]: { layer: LayerType.Dialog, prefab: 'gui/prefab/complete', bundle: 'game', mask: true },
    [UIID.Gm]: { layer: LayerType.Dialog, prefab: 'gui/prefab/gm', bundle: 'game', mask: true },
};

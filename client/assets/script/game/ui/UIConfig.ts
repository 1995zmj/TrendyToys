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
}

/** Oops GUI 界面配置 */
export const UIConfigData: { [key: number]: UIConfig } = {
    [UIID.Login]: { layer: LayerType.UI, prefab: 'gui/prefab/login' },
    [UIID.Game]: { layer: LayerType.UI, prefab: 'gui/prefab/game' },
    [UIID.Collection]: { layer: LayerType.PopUp, prefab: 'gui/prefab/collection', mask: true },
    [UIID.Refill]: { layer: LayerType.Dialog, prefab: 'gui/prefab/refill', mask: true },
    [UIID.Complete]: { layer: LayerType.Dialog, prefab: 'gui/prefab/complete', mask: true },
    [UIID.Gm]: { layer: LayerType.Dialog, prefab: 'gui/prefab/gm', mask: true },
};

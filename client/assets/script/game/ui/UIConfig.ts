import { LayerType } from 'db://oops-framework/core/gui/layer/LayerEnum';
import { UIConfig } from 'db://oops-framework/core/gui/layer/UIConfig';
import { Component } from 'cc';
import { HotUpdateView } from '../../hotupdate/view/HotUpdateView';
import { LoginView } from '../view/LoginView';
import { HomeView } from '../view/HomeView';
import { PointsView } from '../view/PointsView';
import { ExchangeView } from '../view/ExchangeView';
import { CommonDialog } from './CommonDialog';
import { pageAssets, UIID } from './UIAssets';

export { UIID, WishStageAsset, requiredGamePrefabs } from './UIAssets';

/** 统一声明页面入口，支持预制体自带的 View 和运行时挂载的 View。 */
export interface PageController extends Component {
    onAdded(data?: any): boolean | Promise<boolean>;
}
export type PageConfig<T extends PageController = PageController> = UIConfig & {
    view: new () => T;
    preload?: string[];
};
const page = <T extends PageController>(config: PageConfig<T>): PageConfig<T> => config;

/** 同时供 Oops 和 Pages 使用，页面只登记一次。 */
export const UIConfigData = {
    [UIID.HotUpdate]: page({ ...pageAssets[UIID.HotUpdate], layer: LayerType.UI, view: HotUpdateView }),
    [UIID.Login]: page({ ...pageAssets[UIID.Login], layer: LayerType.UI, view: LoginView }),
    [UIID.Home]: page({ ...pageAssets[UIID.Home], layer: LayerType.UI, view: HomeView }),
    [UIID.Points]: page({ ...pageAssets[UIID.Points], layer: LayerType.PopUp,
        view: PointsView, mask: false, vacancy: false }),
    [UIID.Exchange]: page({ ...pageAssets[UIID.Exchange], layer: LayerType.PopUp,
        view: ExchangeView, mask: false, vacancy: false }),
    // 内容自带主题遮罩；同一弹窗中的后续提示直接替换当前内容。
    [UIID.CommonDialog]: page({ ...pageAssets[UIID.CommonDialog], layer: LayerType.PopUp,
        view: CommonDialog, mask: false, vacancy: false }),
};

import { LayerType } from 'db://oops-framework/core/gui/layer/LayerEnum';
import { UIConfig } from 'db://oops-framework/core/gui/layer/UIConfig';
import { Component } from 'cc';
import { HotUpdateView } from '../../hotupdate/view/HotUpdateView';
import { LoginView } from '../view/LoginView';
import { HomeView } from '../view/HomeView';
import { CommonDialog } from './CommonDialog';

/** 大厅内的祈愿与图鉴首次打开时实例化，共用一个实时立绘。 */
export const WishStageAsset = {
    bundle: 'game', prefab: 'ui/shared/wish/WishStage', preview: 'portraits/PortraitScene',
} as const;

/** 界面唯一标识 */
export enum UIID {
    Login = 1,
    HotUpdate,
    Home,
    CommonDialog,
}

/** 设计导出保持纯资源；通过配置关联 View，避免手工修改 Prefab。 */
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
    // 热更启动页必须在 resources 首包里，否则还没下载 game 包就无界面可用
    [UIID.HotUpdate]: page({ layer: LayerType.UI, prefab: 'ui/hotupdate/hotupdate', bundle: 'resources', view: HotUpdateView }),
    [UIID.Login]: page({ layer: LayerType.UI, prefab: 'ui/login/login', bundle: 'game', view: LoginView }),
    [UIID.Home]: page({ layer: LayerType.UI, prefab: 'ui/home/home', bundle: 'game', view: HomeView }),
    // 内容自带主题遮罩；同一弹窗中的后续提示直接替换当前内容。
    [UIID.CommonDialog]: page({ layer: LayerType.PopUp, prefab: 'ui/shared/dialog/CommonDialog', bundle: 'game',
        view: CommonDialog, mask: false, vacancy: false, preload: ['common/prefab/mask'] }),
};

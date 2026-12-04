import { _decorator, Prefab } from 'cc';
import { oops } from '../../extensions/oops-plugin-framework/assets/core/Oops';
import { Root } from '../../extensions/oops-plugin-framework/assets/core/Root';
import { UIConfigData, UIID } from './game/ui/UIConfig';

const { ccclass } = _decorator;

/**
 * 客户端入口。
 *
 * Root 负责加载 resources/config.json、初始化 oops 核心模块（资源、音频、
 * 本地存储、消息、定时器、GUI 分层），初始化完成后调用 run()。
 */
@ccclass('Main')
export class Main extends Root {
    protected initGui(): void {
        oops.gui.init(UIConfigData);
    }

    protected async run(): Promise<void> {
        // 弹窗层的遮罩是通过同步 get 取资源的，必须先预加载
        await oops.res.load('common/prefab/mask', Prefab);
        await oops.gui.open(UIID.Login);
    }
}

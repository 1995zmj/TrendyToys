import { _decorator, Prefab } from 'cc';
import { oops } from '../../extensions/oops-plugin-framework/assets/core/Oops';
import { Root } from '../../extensions/oops-plugin-framework/assets/core/Root';
import { HotUpdateManager } from './hotupdate/HotUpdateManager';
import { CardTable } from './game/config/CardTable';
import { DEFAULT_CARD_SET, initToyTypes } from './game/ToyTypes';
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
        // 热更管理器负责：拉版本 → 加载/更新 game 包 → 把默认包切到 game。
        // 失败时会停在启动页等待玩家重试。
        const ready = await new HotUpdateManager().run();
        if (!ready) {
            return;
        }

        // 卡牌配置表由 config/tables/Cards.xlsx 生成，登录前载入，失败不阻塞进入游戏。
        await CardTable.load();
        initToyTypes(DEFAULT_CARD_SET);

        // 弹窗层的遮罩是通过同步 get 取资源的，必须先预加载
        await oops.res.load('common/prefab/mask', Prefab);
        await oops.gui.open(UIID.Login);
    }
}

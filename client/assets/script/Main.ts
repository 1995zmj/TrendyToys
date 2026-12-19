import { _decorator } from 'cc';
import { oops } from '../../extensions/oops-plugin-framework/assets/core/Oops';
import { Root } from '../../extensions/oops-plugin-framework/assets/core/Root';
import { HotUpdateManager } from './hotupdate/HotUpdateManager';
import { UIConfigData, UIID } from './game/ui/UIConfig';
import { auth, PlayerSession } from './game/AuthService';
import { Pages } from './game/ui/Pages';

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
        // 登录预制体及背景加载完并完成绑定后，才移除首包启动页。
        await new HotUpdateManager().run(() => this.showLogin());
    }

    private async showLogin(): Promise<void> {
        await Pages.open(UIID.Login, { enter: session => this.showHome(session) });
    }

    private async showHome(session: PlayerSession): Promise<void> {
        await Pages.open(UIID.Home, {
            session,
            logout: async () => {
                await this.showLogin();
                auth.logout();
                Pages.close(UIID.Home);
            },
        });
        Pages.close(UIID.Login);
    }
}

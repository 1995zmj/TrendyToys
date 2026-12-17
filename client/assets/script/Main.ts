import { _decorator, Node, Prefab } from 'cc';
import { oops } from '../../extensions/oops-plugin-framework/assets/core/Oops';
import { Root } from '../../extensions/oops-plugin-framework/assets/core/Root';
import { HotUpdateManager } from './hotupdate/HotUpdateManager';
import { UIConfigData, UIID } from './game/ui/UIConfig';
import { CommonDialog } from './game/ui/CommonDialog';
import { auth, PlayerSession } from './game/AuthService';
import { LoginView } from './game/view/LoginView';
import { HomeView } from './game/view/HomeView';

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
        await this.openPage(UIID.Login, node => {
            const login = node.getComponent(LoginView) ?? node.addComponent(LoginView);
            login.init(session => this.showHome(session));
        });
    }

    private async showHome(session: PlayerSession): Promise<void> {
        const dialogPrefab = await CommonDialog.loadPrefab();
        await this.openPage(UIID.Home, node => {
            const home = node.getComponent(HomeView) ?? node.addComponent(HomeView);
            home.init(session, CommonDialog.attach(node, dialogPrefab), async () => {
                await this.showLogin();
                auth.logout();
                oops.gui.remove(UIID.Home);
            });
        });
        oops.gui.remove(UIID.Login);
    }

    // 保留导出器生成的纯资源 Prefab。新页面准备完成后再关闭上一页。
    private async openPage(id: UIID, bind: (node: Node) => void): Promise<void> {
        const config = UIConfigData[id];
        // Oops 的 open 在资源缺失时可能不返回，先确认资源可加载。
        const prefab = await oops.res.load(config.bundle!, config.prefab, Prefab);
        if (!prefab) throw new Error('无法加载页面 ' + config.prefab);
        const node = await oops.gui.open(id);
        try {
            bind(node);
        } catch (error) {
            oops.gui.remove(id);
            throw error;
        }
    }
}

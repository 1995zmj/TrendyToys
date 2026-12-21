import { _decorator, sys } from 'cc';
import { PREVIEW } from 'cc/env';
import { oops } from 'db://oops-framework/core/Oops';
import { Root } from 'db://oops-framework/core/Root';
import { StringUtil } from 'db://oops-framework/core/utils/StringUtil';
import { HotUpdateManager } from './hotupdate/HotUpdateManager';
import { UIConfigData, UIID } from './game/ui/UIConfig';
import { AuthService, GUEST_LOGIN_MODE, PlayerSession } from './game/AuthService';
import { PointsApi } from './game/PointsApi';
import { NetworkManager } from './network/NetworkManager';
import { OopsChannels } from './network/OopsChannels';
import { AccountWish } from './game/wish/AccountWish';
import { WishApi } from './game/wish/WishApi';
import { platform } from './platform/Platform';
import { SafeStorage } from './SafeStorage';
import { configureEnvironment, GAME_ENV, STORAGE_PREFIX } from './GameEnvironment';
import { CommonDialog } from './game/ui/CommonDialog';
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
    private auth!: AuthService;
    private net!: NetworkManager;
    private storage!: SafeStorage;

    protected initGui(): void {
        Pages.init(UIConfigData);
    }

    protected async run(): Promise<void> {
        const error = configureEnvironment(oops.config.game);
        if (error) {
            console.error('[Environment]', GAME_ENV, error);
            const view = await Pages.open(UIID.HotUpdate);
            view.setText(error, '请检查当前安装包的环境配置');
            return;
        }
        const { httpServer, httpTimeout } = oops.config.game;
        console.info('[Environment]', GAME_ENV, httpServer);
        this.storage = new SafeStorage(oops.storage, PREVIEW ? undefined : sys.localStorage, STORAGE_PREFIX);
        this.net = new NetworkManager(platform.http, httpServer, httpTimeout, {
            resources: oops.res,
            channels: new OopsChannels(),
            log: message => oops.log.logNet(message),
        });
        this.auth = new AuthService(platform.auth, this.net, this.storage);
        // 热更管理器负责：拉版本 → 加载/更新 game 包 → 把默认包切到 game。
        // 失败时会停在启动页等待玩家重试。
        // 登录预制体及背景加载完并完成绑定后，才移除首包启动页。
        await new HotUpdateManager(this.net).run(() => this.showLogin());
    }

    protected onDestroy(): void {
        this.net?.channels?.closeAll();
    }

    private async showLogin(): Promise<void> {
        await Pages.open(UIID.Login, {
            auth: this.auth,
            dialog: CommonDialog.scope(),
            enter: session => this.showHome(session),
        });
    }

    private homeAccount(session: PlayerSession) {
        // 新登录和绑定成功都会切换令牌，旧会话的推送不能进入新角色。
        this.net.channels?.closeAll();
        return {
            playerId: session.playerId,
            displayName: session.displayName,
            guest: session.mode === GUEST_LOGIN_MODE,
            balance: session.balance,
            inventory: session.inventory,
            pointsApi: new PointsApi(this.net, session),
            accountWish: new AccountWish(
                new WishApi(this.net, session), this.storage, session.playerId,
                (inventory, balance) => this.auth.updateInventory(session, inventory, balance), StringUtil.guid,
            ),
        };
    }

    private async showHome(session: PlayerSession): Promise<void> {
        const option = platform.auth.option;
        const account = this.homeAccount(session);
        await Pages.open(UIID.Home, {
            ...account,
            accountLabel: option.label,
            bindPlatform: account.guest && option.available
                ? async () => this.homeAccount(await this.auth.bindPlatform(session)) : undefined,
            logout: async () => {
                await this.showLogin();
                this.net.channels?.closeAll();
                this.auth.logout();
                Pages.close(UIID.Home);
            },
        }).catch(error => {
            account.accountWish.dispose();
            throw error;
        });
        Pages.close(UIID.Login);
    }
}

import { _decorator, sys } from 'cc';
import { PREVIEW } from 'cc/env';
import { oops } from 'db://oops-framework/core/Oops';
import { Root } from 'db://oops-framework/core/Root';
import { StringUtil } from 'db://oops-framework/core/utils/StringUtil';
import { HotUpdateManager } from './hotupdate/HotUpdateManager';
import { UIConfigData, UIID } from './game/ui/UIConfig';
import { AuthService, GUEST_LOGIN_MODE, PlayerSession } from './game/AuthService';
import { TrialSession } from './game/TrialSession';
import { GameApi } from './game/GameApi';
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
    private api!: GameApi;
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
        this.api = new GameApi(platform.http, httpServer, httpTimeout);
        this.auth = new AuthService(platform.auth, this.api, this.storage);
        // 热更管理器负责：拉版本 → 加载/更新 game 包 → 把默认包切到 game。
        // 失败时会停在启动页等待玩家重试。
        // 登录预制体及背景加载完并完成绑定后，才移除首包启动页。
        await new HotUpdateManager().run(() => this.showLogin());
    }

    private async showLogin(): Promise<void> {
        await Pages.open(UIID.Login, {
            auth: this.auth,
            dialog: CommonDialog.scope(),
            enter: session => this.showHome(session),
            // 仅供 Creator 网页预览。发布包始终需要服务端登录成功。
            preview: PREVIEW && !platform.auth.option.available ? () => this.showHome(null) : undefined,
        });
    }

    private async showHome(session: PlayerSession | null): Promise<void> {
        const guest = !session || session.mode === GUEST_LOGIN_MODE;
        const option = platform.auth.option;
        const accountWish = session && !guest ? new AccountWish(
            new WishApi(this.api, session), this.storage, session.playerId,
            inventory => this.auth.updateInventory(session, inventory), StringUtil.guid,
        ) : undefined;
        await Pages.open(UIID.Home, {
            playerId: session?.playerId ?? null,
            displayName: session?.displayName ?? '本地试玩',
            inventory: session?.inventory,
            accountWish,
            accountLabel: option.label,
            bindPlatform: session && guest && option.available ? () => this.auth.bindPlatform(session) : undefined,
            trial: new TrialSession(
                guest,
                (source, change) => oops.message.dispatchEvent(TrialSession.Changed, source, change),
                () => oops.random.getRandomFloat(),
            ),
            logout: async () => {
                await this.showLogin();
                if (session) this.auth.logout();
                Pages.close(UIID.Home);
            },
        }).catch(error => {
            accountWish?.dispose();
            throw error;
        });
        Pages.close(UIID.Login);
    }
}

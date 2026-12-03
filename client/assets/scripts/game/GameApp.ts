import {
    _decorator,
    Component,
    Graphics,
    Node,
    profiler,
    ResolutionPolicy,
    screen,
    view,
} from 'cc';
import { events } from '../core/EventBus';
import { ui } from '../core/UIManager';
import { platform } from '../platform/Platform';
import { auth, PlayerSession } from './AuthService';
import { ClawGame } from './ClawGame';
import { GameConfig, Palette } from './GameConfig';
import { GameEvents } from './GameEvents';
import { LoginScreen } from './LoginScreen';
import { hex, makeNode } from './ui/UiKit';

const { ccclass } = _decorator;

/**
 * 客户端启动入口。
 *
 * 竖屏 750 设计宽，机台高度按真机比例自适应。
 * 登录页 ↔ 游戏在同一个根节点内切换，不重载场景（微信小游戏里更稳）。
 */
@ccclass('GameApp')
export class GameApp extends Component {
    game: ClawGame | null = null;

    private root: Node | null = null;
    private rootWidth = 750;
    private rootHeight = 1334;
    private login: LoginScreen | null = null;

    start(): void {
        profiler.hideStats();
        const canvas = this.node;
        ui.init(canvas);

        const { rootWidth, rootHeight, scale } = this._setupResolution();
        this.rootWidth = rootWidth;
        this.rootHeight = rootHeight;
        this._clearPlaceholderNodes(canvas);
        this._buildBackdrop(canvas);

        const root = makeNode('game-root', canvas, rootWidth, rootHeight);
        root.setScale(scale, scale, 1);
        this.root = root;

        this._showLogin();
    }

    onDestroy(): void {
        events.clear();
        delete (globalThis as any).__trendytoys;
    }

    private _showLogin(): void {
        if (!this.root) {
            return;
        }
        this.login = new LoginScreen(this.root, this.rootWidth, this.rootHeight, (session) => {
            this.login = null;
            this._startGame(session);
        });
    }

    private _startGame(session: PlayerSession): void {
        if (!this.root) {
            return;
        }
        const game = this.root.addComponent(ClawGame);
        game.init(this.rootWidth, this.rootHeight, session, () => {
            this._switchAccount();
        });
        this.game = game;

        // 本地预览/自动化调试入口；微信小游戏里也保留，方便真机排查。
        (globalThis as any).__trendytoys = {
            game,
            state: game.state,
            session,
            info: () => game.debugInfo(),
            setCoins: (value: number) => game.debugSetCoins(value),
            grab: () => game.debugGrab(),
            logout: () => auth.logout(),
        };

        console.log(
            `[GameApp] booted, platform=${platform.name}, login=${session.mode}, size=${this.rootWidth}x${this.rootHeight}`
        );
        events.emit(GameEvents.READY, {
            platform: platform.name,
            width: this.rootWidth,
            height: this.rootHeight,
            session,
        });
    }

    /**
     * 切换账号：销毁当前游戏节点，原地重建登录页。
     * 不走 director.loadScene，避免微信小游戏重载场景时的资源/状态问题。
     */
    private _switchAccount(): void {
        if (!this.root) {
            return;
        }
        delete (globalThis as any).__trendytoys;
        if (this.game) {
            this.game.destroy();
            this.game = null;
        }
        if (this.login) {
            this.login.destroy();
            this.login = null;
        }
        for (const child of [...this.root.children]) {
            child.destroy();
        }
        this._showLogin();
    }

    private _setupResolution(): { rootWidth: number; rootHeight: number; scale: number } {
        const width = GameConfig.designWidth;
        const frame = screen.windowSize;
        const frameWidth = Math.max(1, frame.width);
        const frameHeight = Math.max(1, frame.height);
        const screenHeight = Math.round((width * frameHeight) / frameWidth);
        const rootHeight = Math.max(1150, screenHeight);

        view.setDesignResolutionSize(width, rootHeight, ResolutionPolicy.FIXED_WIDTH);
        const visible = view.getVisibleSize();
        const scale = Math.min(1, visible.height / rootHeight);
        return { rootWidth: width, rootHeight, scale };
    }

    private _clearPlaceholderNodes(canvas: Node): void {
        for (const child of [...canvas.children]) {
            if (child.name !== 'Camera') {
                child.destroy();
            }
        }
    }

    private _buildBackdrop(canvas: Node): void {
        const visible = view.getVisibleSize();
        const backdrop = makeNode('backdrop', canvas, visible.width, visible.height);
        const g = backdrop.addComponent(Graphics);
        g.fillColor = hex(Palette.cream);
        g.rect(-visible.width / 2, -visible.height / 2, visible.width, visible.height);
        g.fill();
    }
}

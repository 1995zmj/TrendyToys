import { _decorator, Component, Graphics, Label, Node, sys, UITransform, view } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { platform } from '../../platform/Platform';
import { auth, AuthError, PlayerSession } from '../AuthService';
import { Palette } from '../GameConfig';
import { createToyNode, getToyType } from '../ToyTypes';
import { PrefabButton } from '../ui/PrefabButton';
import { UIID } from '../ui/UIConfig';
import {
    animateValue,
    drawRounded,
    drawStar,
    fade,
    hex,
} from '../ui/UiKit';

const { ccclass } = _decorator;

/**
 * 登录门禁窗口（prefab: gui/prefab/login）。
 *
 * 静态结构（背景、标题、卡片、按钮、协议文案）全部在 prefab 中；
 * 这里只负责按设备高度调整位置、绘制装饰图形和绑定登录逻辑。
 */
@ccclass('LoginView')
export class LoginView extends Component {
    private root!: Node;
    private card!: Node;
    private loginBtn!: PrefabButton;
    private guestBtn!: PrefabButton;
    private errorLabel!: Label;

    private decor!: Node;
    private hero!: Node;
    private titleNode!: Node;
    private subtitle!: Label;
    private tagNode!: Node;

    private W = 750;
    private H = 1334;
    private top = 667;
    private bottom = -667;
    private cardY = -387;
    private heroCenter = 0;

    private busy = false;
    private finished = false;

    async onAdded(): Promise<boolean> {
        this.root = this.node;
        const visible = view.getVisibleSize();
        this.W = Math.max(600, Math.round(visible.width));
        this.H = Math.max(1000, Math.round(visible.height));

        const tf = this.node.getComponent(UITransform);
        if (tf) {
            tf.setContentSize(this.W, this.H);
        }

        this.top = this.H / 2;
        this.bottom = -this.H / 2;
        this._applySafeArea();
        this.cardY = this.bottom + 280;
        this.heroCenter = (this.top - 275 + (this.cardY + 215)) / 2 - 8;

        this.decor = this._find('decor')!;
        this.hero = this._find('hero')!;
        this.titleNode = this._find('title')!;
        this.subtitle = this._find('subtitle')!.getComponent(Label)!;
        this.tagNode = this._find('tag')!;
        this.card = this._find('card')!;
        this.errorLabel = this._find('error')!.getComponent(Label)!;

        this._layout();
        this._drawBackground();
        this._drawHero();
        this._drawTitle();
        this._drawCard();
        this._setupButtons();

        this._refreshButtons();
        return true;
    }

    private _find(name: string, root: Node = this.node): Node | null {
        if (root.name === name) {
            return root;
        }
        for (const child of root.children) {
            const found = this._find(name, child);
            if (found) {
                return found;
            }
        }
        return null;
    }

    private _graphics(node: Node): Graphics {
        const g = node.getComponent(Graphics) ?? node.addComponent(Graphics);
        g.clear();
        return g;
    }

    private _applySafeArea(): void {
        try {
            const visible = view.getVisibleSize();
            if (visible.height < this.H - 2) {
                return;
            }
            const safe = sys.getSafeAreaRect();
            if (safe && safe.height > 0) {
                const topInset = Math.max(0, this.H - (safe.y + safe.height));
                const bottomInset = Math.max(0, safe.y);
                this.top = this.H / 2 - Math.min(topInset, 120);
                this.bottom = -this.H / 2 + Math.min(bottomInset, 110);
            }
        } catch (err) {
            // 非异形屏/取不到安全区时保持全屏
        }
    }

    /** 按设备高度摆放 prefab 里的标题/标签/卡片 */
    private _layout(): void {
        this.titleNode.setPosition(0, this.top - 128, 0);
        this.subtitle.node.setPosition(0, this.top - 202, 0);
        this.tagNode.setPosition(0, this.top - 250, 0);
        this.card.setPosition(0, this.cardY, 0);
    }

    // ---------------------------------------------------------------- 背景 / 主视觉

    private _drawBackground(): void {
        const g = this._graphics(this.decor);

        g.fillColor = hex(Palette.mint, 42);
        g.circle(-this.W / 2 + 20, this.top - 70, 250);
        g.fill();
        g.fillColor = hex(Palette.rose, 52);
        g.circle(this.W / 2 - 6, this.top - 230, 200);
        g.fill();
        g.fillColor = hex(Palette.butter, 55);
        g.circle(-this.W / 2 + 50, this.bottom + 90, 230);
        g.fill();

        g.fillColor = hex(Palette.rose, 60);
        for (const [x, y] of [
            [-310, 300],
            [320, 360],
            [-300, 80],
            [300, 110],
            [-290, -160],
            [310, -210],
            [-180, -330],
            [220, -350],
            [60, 330],
        ]) {
            g.circle(x, y, 6);
            g.fill();
        }
        g.fillColor = hex(Palette.mint, 55);
        for (const [x, y] of [
            [-320, 210],
            [300, 250],
            [-260, -60],
            [280, -80],
        ]) {
            g.circle(x, y, 4);
            g.fill();
        }

        // 玩具展示台
        g.fillColor = hex(Palette.mint, 48);
        g.ellipse(0, this.heroCenter - 112, 270, 52);
        g.fill();
        g.fillColor = hex('#FFFFFF', 90);
        g.ellipse(0, this.heroCenter - 100, 220, 34);
        g.fill();
    }

    private _drawHero(): void {
        const g = this._graphics(this.hero);

        // 顶部滑轨
        drawRounded(g, -230, this.heroCenter + 202, 460, 15, 7, hex('#B9C2CE'), hex(Palette.ink), 3);
        drawRounded(g, -245, this.heroCenter + 198, 22, 23, 6, hex('#8E97A3'), hex(Palette.ink), 3);
        drawRounded(g, 223, this.heroCenter + 198, 22, 23, 6, hex('#8E97A3'), hex(Palette.ink), 3);

        // 吊绳 + 爪子
        g.strokeColor = hex('#4A4752');
        g.lineWidth = 4;
        g.moveTo(0, this.heroCenter + 206);
        g.lineTo(0, this.heroCenter + 112);
        g.stroke();

        drawRounded(g, -30, this.heroCenter + 82, 60, 30, 12, hex('#D7DCE3'), hex(Palette.ink), 3);
        g.fillColor = hex(Palette.coral);
        g.circle(0, this.heroCenter + 97, 5);
        g.fill();

        g.strokeColor = hex('#8E97A3');
        g.lineWidth = 10;
        g.lineCap = Graphics.LineCap.ROUND;
        g.moveTo(-12, this.heroCenter + 84);
        g.lineTo(-34, this.heroCenter + 42);
        g.lineTo(-54, this.heroCenter + 12);
        g.stroke();
        g.moveTo(12, this.heroCenter + 84);
        g.lineTo(34, this.heroCenter + 42);
        g.lineTo(54, this.heroCenter + 12);
        g.stroke();
        g.lineCap = Graphics.LineCap.BUTT;

        g.fillColor = hex(Palette.coral);
        g.circle(-54, this.heroCenter + 12, 7);
        g.fill();
        g.circle(54, this.heroCenter + 12, 7);
        g.fill();
        g.strokeColor = hex(Palette.ink);
        g.lineWidth = 2;
        g.circle(-54, this.heroCenter + 12, 7);
        g.stroke();
        g.circle(54, this.heroCenter + 12, 7);
        g.stroke();

        // 主角潮玩
        const secret = createToyNode(getToyType('secret'), this.hero, 1.25);
        secret.setPosition(0, this.heroCenter - 38, 0);
        const bear = createToyNode(getToyType('bear'), this.hero, 1.12);
        bear.setPosition(-148, this.heroCenter - 62, 0);
        const rabbit = createToyNode(getToyType('rabbit'), this.hero, 1.12);
        rabbit.setPosition(148, this.heroCenter - 62, 0);
        const star = createToyNode(getToyType('star'), this.hero, 0.92);
        star.setPosition(-62, this.heroCenter - 108, 0);
        const unicorn = createToyNode(getToyType('unicorn'), this.hero, 0.92);
        unicorn.setPosition(64, this.heroCenter - 108, 0);

        // 漂浮的小星星
        const sparks: Array<[number, number, number, string]> = [
            [-230, this.heroCenter + 40, 9, Palette.butter],
            [235, this.heroCenter + 10, 7, Palette.rose],
            [-205, this.heroCenter - 80, 6, Palette.mint],
            [215, this.heroCenter - 95, 5, Palette.butter],
        ];
        for (const [x, y, r, color] of sparks) {
            g.fillColor = hex(color);
            drawStar(g, x, y, r, r * 0.4, 4);
            g.fill();
        }
    }

    private _drawTitle(): void {
        const g = this._graphics(this.titleNode);
        drawRounded(g, -300, -54, 600, 108, 36, hex(Palette.ink, 28));
        drawRounded(g, -300, -48, 600, 108, 36, hex(Palette.coralDeep), hex(Palette.ink), 6);
        g.fillColor = hex('#FFFFFF', 110);
        g.roundRect(-258, 24, 516, 8, 4);
        g.fill();
        g.fillColor = hex(Palette.butter);
        for (const x of [-266, 266]) {
            drawStar(g, x, 4, 11, 4.5, 4);
            g.fill();
        }

        const tg = this._graphics(this.tagNode);
        drawRounded(tg, -190, -24, 380, 48, 24, hex(Palette.paper), hex(Palette.ink, 160), 3);
    }

    // ---------------------------------------------------------------- 登录卡片

    private _drawCard(): void {
        const tf = this.card.getComponent(UITransform);
        const w = tf ? tf.width : 666;
        const h = tf ? tf.height : 430;
        const g = this._graphics(this.card);
        drawRounded(g, -w / 2 + 8, -h / 2 - 10, w, h, 38, hex(Palette.ink, 55));
        drawRounded(g, -w / 2, -h / 2, w, h, 38, hex(Palette.paper), hex(Palette.ink), 6);
        drawRounded(
            g,
            -w / 2 + 18,
            h / 2 - 110,
            w - 36,
            90,
            24,
            hex(Palette.cream),
            hex(Palette.ink, 50),
            2
        );
    }

    private _setupButtons(): void {
        const option = platform.auth.option;
        const theme = option.theme;

        this.loginBtn = this._find('loginBtn')!.getComponent(PrefabButton)!;
        this.loginBtn.setup({
            label: option.buttonLabel,
            baseColor: theme.baseColor,
            depthColor: theme.depthColor,
            labelColor: theme.textColor,
            labelSize: option.available ? 30 : 24,
            radius: 30,
            onClick: () => {
                void this._loginPlatform();
            },
        });
        const labelNode = this.loginBtn.getLabelNode();
        if (labelNode) {
            const offset = option.available ? theme.labelOffsetX ?? 0 : 0;
            labelNode.setPosition(offset, 6, 0);
        }
        if (option.available && theme.icon === 'wechat') {
            this._drawWechatIcon(this.loginBtn.getFace());
        }

        this.guestBtn = this._find('guestBtn')!.getComponent(PrefabButton)!;
        this.guestBtn.setup({
            label: '游客试玩',
            baseColor: Palette.paper,
            depthColor: '#E4D7BE',
            labelColor: Palette.ink,
            labelSize: 28,
            radius: 28,
            onClick: () => {
                this._loginGuest();
            },
        });
    }

    private _drawWechatIcon(face: Node): void {
        const g = face.getComponent(Graphics);
        if (!g) {
            return;
        }
        g.fillColor = hex('#FFFFFF');
        g.circle(-186, 12, 19);
        g.fill();
        g.moveTo(-198, -4);
        g.lineTo(-206, -20);
        g.lineTo(-186, -8);
        g.close();
        g.fill();
        g.circle(-158, -8, 12);
        g.fill();

        g.fillColor = hex('#07C160');
        g.circle(-193, 12, 3);
        g.fill();
        g.circle(-179, 12, 3);
        g.fill();
        g.circle(-162, -8, 2.4);
        g.fill();
    }

    // ---------------------------------------------------------------- 登录

    private async _loginPlatform(): Promise<void> {
        await this._loginWith(() => auth.loginPlatform());
    }

    private async _loginWith(run: () => Promise<PlayerSession>): Promise<void> {
        if (this.busy || this.finished) {
            return;
        }
        this._setError('');
        this._setBusy(true);
        try {
            const session = await run();
            await this._finish(session);
        } catch (err) {
            this._setBusy(false);
            this._setError(this._messageFor(err));
            this._shake();
        }
    }

    private _loginGuest(): void {
        if (this.busy || this.finished) {
            return;
        }
        this._setError('');
        this._setBusy(true);
        const session = auth.loginGuest();
        void this._finish(session);
    }

    private async _finish(session: PlayerSession): Promise<void> {
        if (this.finished) {
            return;
        }
        this.finished = true;
        this.busy = true;
        try {
            // 先确认游戏窗口打开成功，再移除登录页，避免加载失败后黑屏
            const game = await oops.gui.open(UIID.Game, { data: { session } });
            if (!game) {
                throw new Error('game window open failed');
            }
            await Promise.all([
                fade(this.root, 0, 0.3),
                animateValue(0.3, (ratio) => {
                    const scale = 1 + ratio * 0.035;
                    this.root.setScale(scale, scale, 1);
                }),
            ]);
            if (this.node.isValid) {
                oops.gui.removeByNode(this.node);
            }
        } catch (err) {
            console.error('[LoginView] 进入游戏失败', err);
            this.finished = false;
            this._setBusy(false);
            this._setError('进入游戏失败，请重试');
        }
    }

    private _setBusy(busy: boolean): void {
        this.busy = busy;
        if (busy) {
            this.loginBtn.setEnabled(false);
            this.guestBtn.setEnabled(false);
            if (platform.auth.option.available) {
                this.loginBtn.setLabel('登录中...');
            }
            this.guestBtn.setLabel('请稍候');
        } else {
            this._refreshButtons();
        }
    }

    private _refreshButtons(): void {
        const option = platform.auth.option;
        this.loginBtn.setEnabled(option.available && !this.busy);
        this.guestBtn.setEnabled(!this.busy);
        this.loginBtn.setLabel(option.buttonLabel);
        this.guestBtn.setLabel('游客试玩');
    }

    private _setError(message: string): void {
        if (this.errorLabel && this.errorLabel.isValid) {
            this.errorLabel.string = message;
        }
    }

    private _shake(): void {
        const baseX = 0;
        void animateValue(0.36, (ratio) => {
            if (!this.card || !this.card.isValid) {
                return;
            }
            const offset = Math.sin(ratio * Math.PI * 6) * 7 * (1 - ratio);
            this.card.setPosition(baseX + offset, this.cardY, 0);
        });
    }

    private _messageFor(err: unknown): string {
        // AuthService 已把平台异常和后端错误码转换成面向玩家的文案。
        if (err instanceof AuthError) {
            return err.message || '登录失败，请先游客试玩';
        }
        return '登录失败，请先游客试玩';
    }
}

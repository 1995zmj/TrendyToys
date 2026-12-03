import { Graphics, Label, Node, sys, view } from 'cc';
import { platform } from '../platform/Platform';
import { auth, AuthError, PlayerSession } from './AuthService';
import { Palette } from './GameConfig';
import { createToyNode, getToyType } from './ToyTypes';
import {
    animateValue,
    CandyButton,
    drawRounded,
    drawStar,
    fade,
    hex,
    makeLabel,
    makeNode,
} from './ui/UiKit';

/**
 * 登录门禁：按平台显示微信 / 抖音一键登录，另提供游客试玩。
 * 微信走后端 `/v1/auth/wechat`，抖音走 `/v1/auth/douyin`；游客只落本地身份。
 */
export class LoginScreen {
    private readonly root: Node;
    private readonly card: Node;
    private readonly loginBtn: CandyButton;
    private readonly guestBtn: CandyButton;
    private readonly errorLabel: Label;
    private readonly onLogin: (session: PlayerSession) => void;

    private readonly W: number;
    private readonly H: number;
    private top: number;
    private bottom: number;
    private readonly cardY: number;
    private readonly heroCenter: number;

    private busy = false;
    private finished = false;

    constructor(
        parent: Node,
        width: number,
        height: number,
        onLogin: (session: PlayerSession) => void
    ) {
        this.W = width;
        this.H = height;
        this.top = height / 2;
        this.bottom = -height / 2;
        this._applySafeArea();
        this.cardY = this.bottom + 280;
        this.heroCenter = (this.top - 275 + (this.cardY + 215)) / 2 - 8;
        this.onLogin = onLogin;

        this.root = makeNode('login-screen', parent, width, height);
        this._buildBackground();
        this._buildHero();
        this._buildTitle();

        this.card = this._buildCard();
        this.loginBtn = this._buildLoginButton();
        this.guestBtn = this._buildGuestButton();
        this.errorLabel = makeLabel(this.card, '', 18, hex(Palette.coralDeep), { x: 0, y: -120 }, false);
        makeLabel(
            this.card,
            '登录即表示同意《用户协议》与《隐私政策》',
            15,
            hex(Palette.muted),
            { x: 0, y: -178 },
            false
        );

        this._refreshButtons();
    }

    destroy(): void {
        if (this.root && this.root.isValid) {
            this.root.destroy();
        }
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

    // ---------------------------------------------------------------- 背景 / 主视觉

    private _buildBackground(): void {
        const bg = makeNode('login-bg', this.root, this.W, this.H);
        const g = bg.addComponent(Graphics);

        g.fillColor = hex(Palette.cream);
        g.rect(-this.W / 2, -this.H / 2, this.W, this.H);
        g.fill();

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

    private _buildHero(): void {
        const hero = makeNode('login-hero', this.root, this.W, this.H);
        const g = hero.addComponent(Graphics);

        // 顶部滑轨
        drawRounded(
            g,
            -230,
            this.heroCenter + 202,
            460,
            15,
            7,
            hex('#B9C2CE'),
            hex(Palette.ink),
            3
        );
        drawRounded(
            g,
            -245,
            this.heroCenter + 198,
            22,
            23,
            6,
            hex('#8E97A3'),
            hex(Palette.ink),
            3
        );
        drawRounded(
            g,
            223,
            this.heroCenter + 198,
            22,
            23,
            6,
            hex('#8E97A3'),
            hex(Palette.ink),
            3
        );

        // 吊绳 + 爪子
        g.strokeColor = hex('#4A4752');
        g.lineWidth = 4;
        g.moveTo(0, this.heroCenter + 206);
        g.lineTo(0, this.heroCenter + 112);
        g.stroke();

        drawRounded(
            g,
            -30,
            this.heroCenter + 82,
            60,
            30,
            12,
            hex('#D7DCE3'),
            hex(Palette.ink),
            3
        );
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
        const secret = createToyNode(getToyType('secret'), hero, 1.25);
        secret.setPosition(0, this.heroCenter - 38, 0);
        const bear = createToyNode(getToyType('bear'), hero, 1.12);
        bear.setPosition(-148, this.heroCenter - 62, 0);
        const rabbit = createToyNode(getToyType('rabbit'), hero, 1.12);
        rabbit.setPosition(148, this.heroCenter - 62, 0);
        const star = createToyNode(getToyType('star'), hero, 0.92);
        star.setPosition(-62, this.heroCenter - 108, 0);
        const unicorn = createToyNode(getToyType('unicorn'), hero, 0.92);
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

    private _buildTitle(): void {
        const badge = makeNode('login-title', this.root, 620, 112);
        badge.setPosition(0, this.top - 128, 0);
        const g = badge.addComponent(Graphics);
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
        makeLabel(badge, '潮玩抓抓乐', 62, hex('#FFFFFF'), { x: 0, y: 2 });

        makeLabel(
            this.root,
            'T R E N D Y   T O Y S',
            21,
            hex(Palette.ink, 190),
            { x: 0, y: this.top - 202 },
            true
        );

        const tag = makeNode('login-tag', this.root, 380, 48);
        tag.setPosition(0, this.top - 250, 0);
        const tg = tag.addComponent(Graphics);
        drawRounded(tg, -190, -24, 380, 48, 24, hex(Palette.paper), hex(Palette.ink, 160), 3);
        makeLabel(tag, '抓娃娃 · 集图鉴 · 赢金币', 20, hex(Palette.ink), { x: 0, y: 1 }, false);
    }

    // ---------------------------------------------------------------- 登录卡片

    private _buildCard(): Node {
        const w = this.W - 84;
        const h = 430;
        const card = makeNode('login-card', this.root, w, h);
        card.setPosition(0, this.cardY, 0);
        const g = card.addComponent(Graphics);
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
        makeLabel(card, '开始收集', 36, hex(Palette.ink), { x: 0, y: 160 });
        makeLabel(
            card,
            '登录后保存图鉴与金币进度',
            21,
            hex(Palette.muted),
            { x: 0, y: 122 },
            false
        );
        return card;
    }

    private _buildLoginButton(): CandyButton {
        if (platform.name === 'douyin') {
            const btn = new CandyButton(this.card, { x: 0, y: 48 }, {
                width: 540,
                height: 92,
                radius: 30,
                baseColor: '#161823',
                depthColor: '#000000',
                label: '抖音一键登录',
                labelSize: 30,
                labelColor: '#FFFFFF',
                onClick: () => {
                    void this._loginDouyin();
                },
            });
            if (btn.label) {
                btn.label.node.setPosition(0, 6, 0);
            }
            return btn;
        }

        const available = platform.name === 'wechat';
        const btn = new CandyButton(this.card, { x: 0, y: 48 }, {
            width: 540,
            height: 92,
            radius: 30,
            baseColor: '#07C160',
            depthColor: '#059A4C',
            label: available ? '微信一键登录' : '请在小游戏内登录',
            labelSize: available ? 30 : 24,
            onClick: () => {
                void this._loginWechat();
            },
        });
        if (btn.label) {
            btn.label.node.setPosition(available ? 24 : 0, 6, 0);
        }
        if (available) {
            this._drawWechatIcon(btn.face);
        }
        return btn;
    }

    private _buildGuestButton(): CandyButton {
        return new CandyButton(this.card, { x: 0, y: -52 }, {
            width: 540,
            height: 84,
            radius: 28,
            baseColor: Palette.paper,
            depthColor: '#E4D7BE',
            label: '游客试玩',
            labelColor: Palette.ink,
            labelSize: 28,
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

    private async _loginWechat(): Promise<void> {
        await this._loginWith(() => auth.loginWechat());
    }

    private async _loginDouyin(): Promise<void> {
        await this._loginWith(() => auth.loginDouyin());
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
        await Promise.all([
            fade(this.root, 0, 0.3),
            animateValue(0.3, (ratio) => {
                const scale = 1 + ratio * 0.035;
                this.root.setScale(scale, scale, 1);
            }),
        ]);
        if (this.root.isValid) {
            this.root.destroy();
        }
        this.onLogin(session);
    }

    private _setBusy(busy: boolean): void {
        this.busy = busy;
        if (busy) {
            this.loginBtn.setEnabled(false);
            this.guestBtn.setEnabled(false);
            if (platform.name === 'wechat' || platform.name === 'douyin') {
                this.loginBtn.setLabel('登录中...');
            }
            this.guestBtn.setLabel('请稍候');
        } else {
            this._refreshButtons();
        }
    }

    private _refreshButtons(): void {
        const isWechat = platform.name === 'wechat';
        const isDouyin = platform.name === 'douyin';
        this.loginBtn.setEnabled((isWechat || isDouyin) && !this.busy);
        this.guestBtn.setEnabled(!this.busy);
        if (isDouyin) {
            this.loginBtn.setLabel('抖音一键登录');
        } else if (isWechat) {
            this.loginBtn.setLabel('微信一键登录');
        } else {
            this.loginBtn.setLabel('请在小游戏内登录');
        }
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
        const label = platform.name === 'douyin' ? '抖音' : '微信';
        if (err instanceof AuthError) {
            switch (err.code) {
                case 'NOT_WECHAT':
                    return '请在微信小游戏内使用微信登录';
                case 'NOT_DOUYIN':
                    return '请在抖音小游戏内使用抖音登录';
                case 'LOGIN_NOT_CONFIGURED':
                case 'WECHAT_LOGIN_UNAVAILABLE':
                case 'DOUYIN_LOGIN_UNAVAILABLE':
                    return `${label}登录暂未开通，请先游客试玩`;
                case 'NETWORK_ERROR':
                    return '网络连接失败，请先游客试玩';
                case 'PLAYER_BLOCKED':
                    return '该账号已被限制登录';
                case 'WECHAT_SERVICE_UNAVAILABLE':
                case 'DOUYIN_SERVICE_UNAVAILABLE':
                    return `${label}登录服务暂不可用，请先游客试玩`;
                case 'WECHAT_LOGIN_FAILED':
                case 'DOUYIN_LOGIN_FAILED':
                    return err.message || `${label}登录失败，请重试`;
                default:
                    return `${label}登录失败，请先游客试玩`;
            }
        }
        return '登录失败，请先游客试玩';
    }
}

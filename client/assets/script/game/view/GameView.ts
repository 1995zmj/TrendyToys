import {
    _decorator,
    AudioClip,
    Component,
    Graphics,
    Input,
    input,
    KeyCode,
    Label,
    Node,
    sys,
    tween,
    UIOpacity,
    UITransform,
    Vec3,
    view,
} from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { platform } from '../../platform/Platform';
import { auth, PlayerSession } from '../AuthService';
import { CardLabView } from '../card/CardLabView';
import { GameConfig, Palette } from '../GameConfig';
import { GameState } from '../GameState';
import { UIID } from '../ui/UIConfig';
import { PrefabButton } from '../ui/PrefabButton';
import {
    animateValue,
    delay,
    drawRounded,
    drawStar,
    fade,
    hex,
    makeLabel,
    makeNode,
    moveTo,
    setLabelText,
    shade,
} from '../ui/UiKit';
import {
    createToyNode,
    pickRandomToyType,
    TOY_TYPES,
    ToyType,
} from '../ToyTypes';
import { PanelContext } from './PanelContext';

const { ccclass } = _decorator;

interface ToyItem {
    id: number;
    type: ToyType;
    node: Node;
    x: number;
    y: number;
    slot: number;
}

interface Slot {
    x: number;
    y: number;
    used: boolean;
}

@ccclass('GameView')
export class GameView extends Component {
    state!: GameState;
    session!: PlayerSession;

    private W = 750;
    private H = 1334;
    private top = 667;
    private bottom = -667;

    private machineLeft = 0;
    private machineRight = 0;
    private machineTop = 0;
    private machineBottom = 0;
    private innerLeft = 0;
    private innerRight = 0;
    private glassTop = 0;
    private glassBottom = 0;
    private railY = 0;
    private floorY = 0;
    private clawHomeY = 0;
    private clawDropY = 0;
    private chuteX = 0;
    private minClawX = 0;
    private maxClawX = 0;
    private controlsY = 0;

    private root!: Node;
    private toyRoot!: Node;
    private clawGraphics!: Graphics;
    private effectsRoot!: Node;
    private toastRoot!: Node;

    private coinLabel!: Label;
    private albumLabel!: Label;
    private leftBtn!: PrefabButton;
    private rightBtn!: PrefabButton;
    private grabBtn!: PrefabButton;
    private albumPill!: Node;

    private slots: Slot[] = [];
    private toys: ToyItem[] = [];
    private nextToyId = 1;

    private clawX = 0;
    private clawY = 0;
    private prongOpen = 1;
    private grabbedToy: ToyItem | null = null;

    private busy = false;
    private paused = false;
    private leftHeld = false;
    private rightHeld = false;
    private panelOpen = false;
    private lab: CardLabView | null = null;

    // ---------------------------------------------------------------- 初始化

    async onAdded(data: { session: PlayerSession }): Promise<boolean> {
        if (!data || !data.session) {
            console.error('[GameView] 缺少登录会话，无法进入游戏');
            return false;
        }
        this.session = data.session;
        const visible = view.getVisibleSize();
        this.W = Math.max(600, Math.round(visible.width));
        this.H = Math.max(1000, Math.round(visible.height));
        this.top = this.H / 2;
        this.bottom = -this.H / 2;
        this.root = this.node;

        const tf = this.node.getComponent(UITransform);
        if (tf) {
            tf.setContentSize(this.W, this.H);
        }

        this.state = new GameState(this.session.accountId);
        this._applySafeArea();
        this._layoutMetrics();
        this._buildBackground();
        this._buildMachine();
        this._buildHud();
        this._buildControls();
        this._buildRoots();
        this._spawnInitialToys();
        this._refreshHud();
        this._refreshButtons();

        this.clawX = 0;
        this.clawY = this.clawHomeY;
        this._drawClaw();

        input.on(Input.EventType.KEY_DOWN, this._onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this._onKeyUp, this);
        oops.res.loadDir('audio', AudioClip, (err: Error | null) => {
            if (err) {
                console.warn('[GameView] 音效预加载失败', err);
            }
        });
        this._installDebug();
        this.showToast(`欢迎，${this.session.displayName}`, 1.8, Palette.mint);
        return true;
    }

    onDestroy(): void {
        input.off(Input.EventType.KEY_DOWN, this._onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this._onKeyUp, this);
        delete (globalThis as any).__trendytoys;
    }

    private playSfx(name: string): void {
        void oops.audio.playEffect(`audio/${name}`, { volume: 0.7 });
    }

    private _installDebug(): void {
        (globalThis as any).__trendytoys = {
            game: this,
            state: this.state,
            session: this.session,
            info: () => this.debugInfo(),
            setCoins: (value: number) => this.debugSetCoins(value),
            grab: () => this.debugGrab(),
            collection: () => this.openCollection(),
            cardLab: () => this.openCardLab(),
            unlockAll: () => this.debugUnlockAll(),
            logout: () => auth.logout(),
        };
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
        this.top = this.H / 2;
        this.bottom = -this.H / 2;
        try {
            const visible = view.getVisibleSize();
            if (visible.height < this.H - 2) {
                // 窗口比设计矮时会整体缩放，安全区坐标不再与根节点对齐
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
            // 非异形屏/部分平台取不到安全区时保持全屏布局
        }
    }

    private _layoutMetrics(): void {
        this.machineLeft = -this.W / 2 + 26;
        this.machineRight = this.W / 2 - 26;
        this.machineTop = this.top - 178;
        this.machineBottom = this.bottom + 126;
        this.innerLeft = this.machineLeft + 20;
        this.innerRight = this.machineRight - 20;
        this.glassTop = this.machineTop - 74;
        this.glassBottom = this.machineBottom + 34;
        this.railY = this.glassTop - 34;
        this.floorY = this.glassBottom + 36;
        this.clawHomeY = this.railY - 64;
        this.clawDropY = this.floorY + 46;
        this.chuteX = this.machineLeft + 84;
        this.minClawX = this.machineLeft + 56;
        this.maxClawX = this.machineRight - 56;
        this.controlsY = this.bottom + 68;

        const rows: Array<{ y: number; xs: number[] }> = [
            { y: this.floorY + 60, xs: [-100, 20, 140, 245] },
            { y: this.floorY + 120, xs: [-40, 80, 200] },
            { y: this.floorY + 180, xs: [-100, 20, 140, 245] },
        ];
        this.slots = [];
        for (const row of rows) {
            for (const x of row.xs) {
                this.slots.push({ x, y: row.y, used: false });
            }
        }
    }

    // ---------------------------------------------------------------- 渲染：背景与机台

    private _buildBackground(): void {
        const decor = this._find('decor');
        if (!decor) {
            return;
        }
        const g = this._graphics(decor);

        g.fillColor = hex(Palette.mint, 40);
        g.circle(-this.W / 2 + 20, this.top - 60, 240);
        g.fill();
        g.fillColor = hex(Palette.rose, 48);
        g.circle(this.W / 2 - 10, this.top - 200, 190);
        g.fill();
        g.fillColor = hex(Palette.butter, 52);
        g.circle(-this.W / 2 + 40, this.bottom + 60, 220);
        g.fill();

        // 奶油底上的糖果点点
        g.fillColor = hex(Palette.rose, 55);
        const dots: number[][] = [
            [-310, 250],
            [315, 320],
            [-280, 40],
            [300, 60],
            [-320, -180],
            [320, -230],
            [-250, -400],
            [260, -430],
            [30, 300],
            [-70, -300],
        ];
        for (const [x, y] of dots) {
            g.circle(x, y, 6);
            g.fill();
        }
        g.fillColor = hex(Palette.mint, 48);
        for (const [x, y] of [
            [-300, 170],
            [290, 150],
            [-300, -260],
            [300, -330],
            [70, 250],
        ]) {
            g.circle(x, y, 4);
            g.fill();
        }
    }

    private _buildMachine(): void {
        const machine = this._find('machine') ?? makeNode('machine', this.root, this.W, this.H);
        const back = makeNode('machine-back', machine, this.W, this.H);
        const g = back.addComponent(Graphics);

        const width = this.machineRight - this.machineLeft;
        const height = this.machineTop - this.machineBottom;

        // 机台投影
        drawRounded(
            g,
            this.machineLeft + 10,
            this.machineBottom - 16,
            width,
            height,
            42,
            hex(Palette.ink, 32)
        );
        // 外壳
        drawRounded(
            g,
            this.machineLeft,
            this.machineBottom,
            width,
            height,
            40,
            hex('#FFE9CD'),
            hex(Palette.ink),
            7
        );
        // 外壳内圈高光
        drawRounded(
            g,
            this.machineLeft + 12,
            this.machineBottom + 12,
            width - 24,
            height - 24,
            32,
            hex('#FFF3DE', 0),
            hex('#FFFFFF', 150),
            3
        );

        // 顶部招牌
        const marqueeH = 52;
        const marqueeY = this.machineTop - 66;
        drawRounded(
            g,
            this.innerLeft + 4,
            marqueeY,
            this.innerRight - this.innerLeft - 8,
            marqueeH,
            18,
            hex(Palette.coral),
            hex(Palette.ink),
            5
        );
        g.fillColor = hex(Palette.butter);
        for (let i = 0; i < 7; i++) {
            const x = this.innerLeft + 34 + i * ((this.innerRight - this.innerLeft - 68) / 6);
            g.circle(x, marqueeY + marqueeH - 8, 4);
            g.fill();
        }
        const marqueeLabel = makeLabel(
            machine,
            'TRENDY TOYS',
            27,
            hex('#FFFFFF'),
            { x: 0, y: marqueeY + marqueeH / 2 },
            true
        );
        marqueeLabel.node.setSiblingIndex(99);

        // 玻璃内舱
        drawRounded(
            g,
            this.innerLeft,
            this.glassBottom,
            this.innerRight - this.innerLeft,
            this.glassTop - this.glassBottom,
            26,
            hex(Palette.glass),
            hex(Palette.ink),
            5
        );
        // 内舱竖向柔光
        g.fillColor = hex('#FFFFFF', 50);
        g.rect(this.innerLeft + 26, this.glassBottom + 12, 62, this.glassTop - this.glassBottom - 24);
        g.fill();
        g.fillColor = hex(Palette.mint, 18);
        g.rect(this.innerRight - 130, this.glassBottom + 12, 104, this.glassTop - this.glassBottom - 24);
        g.fill();

        // 顶部滑轨
        drawRounded(
            g,
            this.innerLeft + 14,
            this.railY - 8,
            this.innerRight - this.innerLeft - 28,
            16,
            8,
            hex('#B9C2CE'),
            hex(Palette.ink),
            3
        );
        drawRounded(g, this.innerLeft + 6, this.railY - 12, 20, 24, 6, hex('#8E97A3'), hex(Palette.ink), 3);
        drawRounded(g, this.innerRight - 26, this.railY - 12, 20, 24, 6, hex('#8E97A3'), hex(Palette.ink), 3);

        // 地板
        drawRounded(
            g,
            this.innerLeft,
            this.floorY - 26,
            this.innerRight - this.innerLeft,
            70,
            18,
            hex('#FFE3B3'),
            hex(Palette.ink),
            4
        );
        g.strokeColor = hex('#F3CE8F');
        g.lineWidth = 2;
        for (let i = 1; i < 6; i++) {
            const x = this.innerLeft + ((this.innerRight - this.innerLeft) / 6) * i;
            g.moveTo(x, this.floorY - 24);
            g.lineTo(x - 12, this.floorY + 8);
            g.stroke();
        }

        // 出物口
        drawRounded(
            g,
            this.chuteX - 56,
            this.floorY - 18,
            112,
            48,
            20,
            hex('#3A3742'),
            hex(Palette.ink),
            4
        );
        g.fillColor = hex('#17151C');
        g.ellipse(this.chuteX, this.floorY + 2, 42, 14);
        g.fill();
        g.fillColor = hex('#FFFFFF', 35);
        g.ellipse(this.chuteX, this.floorY + 7, 28, 7);
        g.fill();
        makeLabel(back, '出口', 18, hex('#FFFFFF', 210), { x: this.chuteX, y: this.floorY + 26 }, false);

        // 机台底部说明
        makeLabel(
            back,
            `单次 ${GameConfig.grabCost} 金币 · 抓中即得`,
            19,
            hex(Palette.muted),
            { x: 0, y: this.machineBottom + 28 },
            false
        );

        // 玻璃反光（需要盖在玩具上面，单独一层）
        const front = makeNode('machine-front', machine, this.W, this.H);
        const fg = front.addComponent(Graphics);
        fg.fillColor = hex('#FFFFFF', 30);
        fg.moveTo(this.innerLeft + 18, this.glassTop - 18);
        fg.lineTo(this.innerLeft + 108, this.glassTop - 18);
        fg.lineTo(this.innerLeft + 318, this.glassBottom + 20);
        fg.lineTo(this.innerLeft + 228, this.glassBottom + 20);
        fg.close();
        fg.fill();
        fg.fillColor = hex('#FFFFFF', 22);
        fg.moveTo(this.innerLeft + 146, this.glassTop - 18);
        fg.lineTo(this.innerLeft + 188, this.glassTop - 18);
        fg.lineTo(this.innerLeft + 398, this.glassBottom + 20);
        fg.lineTo(this.innerLeft + 356, this.glassBottom + 20);
        fg.close();
        fg.fill();

        this.toyRoot = makeNode('toys', machine, this.W, this.H);
        this._buildClawLayer(machine);
        front.setSiblingIndex(machine.children.length - 1);
        this.effectsRoot = makeNode('machine-effects', machine, this.W, this.H);
    }

    private _buildClawLayer(machine: Node): void {
        const clawNode = makeNode('claw', machine, this.W, this.H);
        this.clawGraphics = clawNode.addComponent(Graphics);
        // 让爪子盖在玩具上方
        clawNode.setSiblingIndex(machine.children.length - 1);
    }

    // ---------------------------------------------------------------- HUD 与按钮

    private _buildHud(): void {
        // 标题贴纸
        const titleNode = this._find('title')!;
        titleNode.setPosition(0, this.top - 58, 0);
        const tg = this._graphics(titleNode);
        drawRounded(tg, -186, -35, 372, 70, 28, hex(Palette.coralDeep), hex(Palette.ink), 5);
        tg.fillColor = hex('#FFFFFF', 120);
        tg.roundRect(-162, 14, 324, 8, 4);
        tg.fill();
        tg.fillColor = hex(Palette.butter);
        tg.circle(-160, 0, 5);
        tg.fill();
        tg.circle(160, 0, 5);
        tg.fill();

        // 金币
        const coinPill = this._find('coinPill')!;
        coinPill.setPosition(-228, this.top - 132, 0);
        const cg = this._graphics(coinPill);
        drawRounded(cg, -115, -32, 230, 64, 30, hex(Palette.paper), hex(Palette.ink), 4);
        this._drawCoin(cg, -82, 0, 20);
        this.coinLabel = this._find('coinLabel')!.getComponent(Label)!;
        coinPill.on(Node.EventType.TOUCH_END, () => {
            if (!this.paused) {
                this.showToast('抓一次 15 金币，新玩具 +10，重复款 +5', 2.2);
            }
        });

        // 图鉴
        this.albumPill = this._find('albumPill')!;
        this.albumPill.setPosition(210, this.top - 132, 0);
        const ag = this._graphics(this.albumPill);
        drawRounded(ag, -130, -32, 260, 64, 30, hex(Palette.paper), hex(Palette.ink), 4);
        this._drawBook(ag, -96, 0);
        this.albumLabel = this._find('albumLabel')!.getComponent(Label)!;
        this.albumPill.on(Node.EventType.TOUCH_END, () => {
            if (!this.busy && !this.paused) {
                this.openCollection();
            }
        });

        // GM
        const gmNode = this._find('gmBtn')!;
        gmNode.active = GameConfig.gmEnabled;
        if (GameConfig.gmEnabled) {
            gmNode.setPosition(this.W / 2 - 50, this.top - 44, 0);
            const gmBtn = gmNode.getComponent(PrefabButton)!;
            gmBtn.setup({
                label: 'GM',
                baseColor: Palette.ink,
                depthColor: '#1F1C26',
                labelColor: Palette.butter,
                labelSize: 20,
                radius: 18,
                onClick: () => {
                    this.openGmPanel();
                },
            });

            // P0 卡片实验室入口（仅开发期显示）
            const labNode = makeNode('labBtn', this.root, 92, 40);
            labNode.setPosition(-this.W / 2 + 62, this.top - 44, 0);
            const labBtn = labNode.addComponent(PrefabButton);
            labBtn.setup({
                label: 'LAB',
                baseColor: Palette.sky,
                depthColor: shade(Palette.sky, -0.2),
                labelColor: Palette.ink,
                labelSize: 19,
                radius: 16,
                onClick: () => {
                    this.openCardLab();
                },
            });
        }
    }

    private _buildControls(): void {
        this.leftBtn = this._find('leftBtn')!.getComponent(PrefabButton)!;
        this.leftBtn.node.setPosition(-260, this.controlsY, 0);
        this.leftBtn.setup({
            baseColor: Palette.paper,
            depthColor: '#E4D7BE',
            radius: 26,
            onClick: () => undefined,
            onDown: () => {
                this.leftHeld = true;
            },
            onUp: () => {
                this.leftHeld = false;
            },
        });
        this._drawArrow(this.leftBtn.getFace(), -1);

        this.rightBtn = this._find('rightBtn')!.getComponent(PrefabButton)!;
        this.rightBtn.node.setPosition(260, this.controlsY, 0);
        this.rightBtn.setup({
            baseColor: Palette.paper,
            depthColor: '#E4D7BE',
            radius: 26,
            onClick: () => undefined,
            onDown: () => {
                this.rightHeld = true;
            },
            onUp: () => {
                this.rightHeld = false;
            },
        });
        this._drawArrow(this.rightBtn.getFace(), 1);

        this.grabBtn = this._find('grabBtn')!.getComponent(PrefabButton)!;
        this.grabBtn.node.setPosition(0, this.controlsY - 4, 0);
        this.grabBtn.setup({
            label: '抓取',
            labelSize: 40,
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            radius: 34,
            onClick: () => {
                void this._grab();
            },
        });
        this.grabBtn.getLabelNode()?.setPosition(0, 12, 0);
        const cost = this._find('cost')?.getComponent(Label);
        if (cost) {
            cost.string = `${GameConfig.grabCost} 金币`;
        }
    }

    private _drawArrow(face: Node, direction: number): void {
        const g = face.getComponent(Graphics);
        if (!g) {
            return;
        }
        g.fillColor = hex(Palette.ink);
        const apex = 20 * direction;
        const base = -12 * direction;
        g.moveTo(base, 16);
        g.lineTo(apex, 0);
        g.lineTo(base, -16);
        g.close();
        g.fill();
    }

    private _drawCoin(g: Graphics, x: number, y: number, r: number): void {
        g.fillColor = hex(Palette.butter);
        g.circle(x, y, r);
        g.fill();
        g.strokeColor = hex(Palette.ink);
        g.lineWidth = 3;
        g.circle(x, y, r);
        g.stroke();
        g.strokeColor = hex('#E0A32E');
        g.lineWidth = 2;
        g.circle(x, y, r * 0.66);
        g.stroke();
        g.fillColor = hex('#E0A32E');
        drawStar(g, x, y + 1, r * 0.42, r * 0.17, 4);
        g.fill();
    }

    private _drawBook(g: Graphics, x: number, y: number): void {
        drawRounded(g, x - 17, y - 22, 34, 44, 8, hex(Palette.mint), hex(Palette.ink), 3);
        g.strokeColor = hex('#FFFFFF', 210);
        g.lineWidth = 2;
        g.moveTo(x - 6, y + 12);
        g.lineTo(x + 8, y + 12);
        g.stroke();
        g.moveTo(x - 6, y + 4);
        g.lineTo(x + 8, y + 4);
        g.stroke();
        g.moveTo(x - 6, y - 4);
        g.lineTo(x + 2, y - 4);
        g.stroke();
    }

    private _buildRoots(): void {
        this.toastRoot = this._find('toast')!;
    }

    // ---------------------------------------------------------------- 玩具

    private _spawnInitialToys(): void {
        // 首屏从当前卡池随机取若干款，尽量不重复；其余靠补货随机出现
        const types = [...TOY_TYPES];
        for (let i = types.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [types[i], types[j]] = [types[j], types[i]];
        }
        for (let i = 0; i < this.slots.length; i++) {
            this._spawnToy(i, i < types.length ? types[i] : undefined);
        }
    }

    private _spawnToy(slotIndex: number, forcedType?: ToyType): ToyItem | null {
        const slot = this.slots[slotIndex];
        if (!slot || slot.used) {
            return null;
        }
        const type = forcedType ?? pickRandomToyType();
        const node = createToyNode(type, this.toyRoot, 1);
        const jitterX = (Math.random() - 0.5) * 12;
        const jitterY = (Math.random() - 0.5) * 8;
        const x = slot.x + jitterX;
        const y = slot.y + jitterY;
        node.setPosition(x, y, 0);
        node.setScale(0.15, 0.15, 1);
        slot.used = true;
        const item: ToyItem = { id: this.nextToyId++, type, node, x, y, slot: slotIndex };
        this.toys.push(item);
        // 后排先画，前排后画
        node.setSiblingIndex(slotIndex);
        tween(node)
            .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
            .start();
        return item;
    }

    private _refillIfNeeded(): void {
        if (this.toys.length > 6) {
            return;
        }
        this.scheduleOnce(() => {
            if (!this.isValid) {
                return;
            }
            const free = this.slots
                .map((slot, index) => ({ slot, index }))
                .filter((entry) => !entry.slot.used);
            const addCount = Math.min(free.length, 11 - this.toys.length);
            for (let i = 0; i < addCount; i++) {
                const pick = free.splice(Math.floor(Math.random() * free.length), 1)[0];
                if (pick) {
                    this._spawnToy(pick.index);
                }
            }
            if (addCount > 0) {
                this.showToast('补货啦，新款上架', 1.4);
            }
        }, 0.7);
    }

    // ---------------------------------------------------------------- 主循环

    update(dt: number): void {
        if (!this.paused && !this.busy) {
            let direction = 0;
            if (this.leftHeld && !this.rightHeld) {
                direction = -1;
            } else if (this.rightHeld && !this.leftHeld) {
                direction = 1;
            }
            if (direction !== 0) {
                this.clawX += direction * GameConfig.clawSpeed * dt;
                this.clawX = Math.max(this.minClawX, Math.min(this.maxClawX, this.clawX));
            }
        }
        this._drawClaw();
        if (this.grabbedToy) {
            this.grabbedToy.node.setPosition(this.clawX, this.clawY - 42, 0);
        }
    }

    private _drawClaw(): void {
        if (!this.clawGraphics) {
            return;
        }
        const g = this.clawGraphics;
        g.clear();

        // 吊绳
        g.strokeColor = hex('#4A4752');
        g.lineWidth = 4;
        g.moveTo(this.clawX, this.railY + 6);
        g.lineTo(this.clawX, this.clawY + 24);
        g.stroke();

        // 滑轨滑块
        drawRounded(
            g,
            this.clawX - 20,
            this.railY - 12,
            40,
            22,
            8,
            hex(Palette.butter),
            hex(Palette.ink),
            3
        );

        // 爪子上座
        drawRounded(
            g,
            this.clawX - 27,
            this.clawY - 2,
            54,
            28,
            11,
            hex('#D7DCE3'),
            hex(Palette.ink),
            3
        );
        g.fillColor = hex('#FFFFFF', 180);
        g.roundRect(this.clawX - 18, this.clawY + 16, 28, 4, 2);
        g.fill();
        g.fillColor = hex(Palette.coral);
        g.circle(this.clawX, this.clawY + 6, 4);
        g.fill();

        // 两根爪臂
        const spread = 15 + this.prongOpen * 39;
        const elbow = 20 + this.prongOpen * 16;
        g.strokeColor = hex('#8E97A3');
        g.lineWidth = 10;
        g.lineCap = Graphics.LineCap.ROUND;
        g.moveTo(this.clawX - 12, this.clawY + 2);
        g.lineTo(this.clawX - elbow, this.clawY - 28);
        g.lineTo(this.clawX - spread, this.clawY - 52);
        g.stroke();
        g.moveTo(this.clawX + 12, this.clawY + 2);
        g.lineTo(this.clawX + elbow, this.clawY - 28);
        g.lineTo(this.clawX + spread, this.clawY - 52);
        g.stroke();
        g.lineCap = Graphics.LineCap.BUTT;

        // 爪尖软垫
        g.fillColor = hex(Palette.coral);
        g.circle(this.clawX - spread, this.clawY - 52, 7);
        g.fill();
        g.circle(this.clawX + spread, this.clawY - 52, 7);
        g.fill();
        g.strokeColor = hex(Palette.ink);
        g.lineWidth = 2;
        g.circle(this.clawX - spread, this.clawY - 52, 7);
        g.stroke();
        g.circle(this.clawX + spread, this.clawY - 52, 7);
        g.stroke();
    }

    // ---------------------------------------------------------------- 抓取流程

    private async _grab(): Promise<void> {
        if (this.busy || this.paused) {
            return;
        }
        if (!this.state.canAffordGrab()) {
            this._showRefillModal();
            return;
        }
        if (!this.state.spendGrab()) {
            return;
        }

        this.busy = true;
        this.leftHeld = false;
        this.rightHeld = false;
        this._refreshHud();
        this._refreshButtons();
        this.playSfx('click');

        const candidate = this._findCandidate();
        const targetY = candidate ? candidate.y + 6 : this.clawDropY;
        const dropDuration = candidate ? 0.55 : 0.68;

        this.prongOpen = 1;
        this._drawClaw();
        this.playSfx('drop');
        await this._animateClawY(targetY, dropDuration, 'quadIn');
        await this._animateProng(0, 0.22);
        this.playSfx('clunk');

        if (candidate) {
            this.grabbedToy = candidate;
            this.grabbedToy.node.setPosition(this.clawX, this.clawY - 42, 0);
            platform.device.vibrateShort();
            await this._animateClawY(this.clawHomeY, 0.9, 'quadOut');
            await this._animateClawX(this.chuteX, 0.62, 'quadInOut');
            await this._animateProng(1, 0.2);
            await this._releaseToy(candidate);
            await this._animateClawX(0, 0.5, 'quadInOut');
        } else {
            await this._animateClawY(this.clawHomeY, 0.8, 'quadOut');
            await this._animateClawX(0, 0.45, 'quadInOut');
            await this._animateProng(1, 0.18);
            this.playSfx('fail');
            this.showToast('差一点点，再试试', 1.5);
        }

        this.busy = false;
        this._refreshButtons();
        this._refillIfNeeded();
    }

    private _findCandidate(): ToyItem | null {
        let best: ToyItem | null = null;
        let bestScore = Number.POSITIVE_INFINITY;
        for (const toy of this.toys) {
            if (toy === this.grabbedToy) {
                continue;
            }
            const dx = Math.abs(toy.x - this.clawX);
            if (dx > GameConfig.grabRadius) {
                continue;
            }
            // 同一水平位置优先抓前排
            const dy = Math.abs(toy.y - this.clawDropY);
            const score = dx + dy * 0.12;
            if (score < bestScore) {
                best = toy;
                bestScore = score;
            }
        }
        return best;
    }

    private async _releaseToy(toy: ToyItem): Promise<void> {
        const startY = toy.node.position.y;
        this.grabbedToy = null;
        const opacity = toy.node.getComponent(UIOpacity) ?? toy.node.addComponent(UIOpacity);
        opacity.opacity = 255;
        const drop = Math.max(0.35, Math.min(0.7, (startY - (this.floorY - 28)) / 900));
        await Promise.all([
            moveTo(toy.node, this.chuteX, this.floorY - 30, drop, 'quadIn'),
            animateValue(drop, (ratio) => {
                if (!toy.node.isValid) {
                    return;
                }
                toy.node.setScale(1 - ratio * 0.55, 1 - ratio * 0.55, 1);
                opacity.opacity = Math.round(255 * (1 - ratio));
            }, 'quadIn'),
        ]);

        const result = this.state.collect(toy.type.id);
        toy.node.destroy();
        const index = this.toys.indexOf(toy);
        if (index >= 0) {
            this.toys.splice(index, 1);
        }
        const slot = this.slots[toy.slot];
        if (slot) {
            slot.used = false;
        }
        this._refreshHud();
        this._burst(this.chuteX, this.floorY + 12);

        if (result.isNew) {
            this.playSfx('win');
            platform.device.vibrateShort();
            this.showToast(`新玩具「${toy.type.name}」 +${result.reward} 金币`, 2, Palette.butter);
        } else {
            this.playSfx('coin');
            this.showToast(`重复「${toy.type.name}」回收 +${result.reward} 金币`, 1.8, Palette.butter);
        }

        if (result.completedSet) {
            this.scheduleOnce(() => {
                if (!this.paused) {
                    this._showCompleteModal();
                }
            }, 1.1);
        }
    }

    // ---------------------------------------------------------------- 动画

    private _animateClawY(target: number, duration: number, easingName: string): Promise<void> {
        const start = this.clawY;
        return animateValue(duration, (ratio) => {
            this.clawY = start + (target - start) * ratio;
            this._drawClaw();
        }, easingName);
    }

    private _animateClawX(target: number, duration: number, easingName: string): Promise<void> {
        const start = this.clawX;
        return animateValue(duration, (ratio) => {
            this.clawX = start + (target - start) * ratio;
            if (this.grabbedToy) {
                this.grabbedToy.node.setPosition(this.clawX, this.clawY - 42, 0);
            }
            this._drawClaw();
        }, easingName);
    }

    private _animateProng(target: number, duration: number): Promise<void> {
        const start = this.prongOpen;
        return animateValue(duration, (ratio) => {
            this.prongOpen = start + (target - start) * ratio;
            this._drawClaw();
        }, 'quadInOut');
    }

    // ---------------------------------------------------------------- HUD 刷新

    private _refreshHud(): void {
        setLabelText(this.coinLabel, `${this.state.coins}`);
        setLabelText(this.albumLabel, `图鉴 ${this.state.uniqueCount}/${this.state.toyTotal}`);
    }

    private _refreshButtons(): void {
        const enabled = !this.busy && !this.paused;
        this.leftBtn.setEnabled(enabled);
        this.rightBtn.setEnabled(enabled);
        this.grabBtn.setEnabled(enabled);
    }

    // ---------------------------------------------------------------- 提示 / 特效

    showToast(text: string, seconds = 1.6, accent: string = Palette.ink): void {
        if (!this.toastRoot) {
            return;
        }
        const width = Math.min(this.W - 80, Math.max(320, text.length * 27 + 76));
        const node = makeNode('toast', this.toastRoot, width, 76);
        node.setPosition(0, this.floorY + 190, 0);
        const g = node.addComponent(Graphics);
        drawRounded(g, -width / 2, -38, width, 76, 34, hex(accent, 238), hex(Palette.ink), 4);
        makeLabel(node, text, 26, hex('#FFFFFF'), { x: 0, y: 1 });
        const opacity = node.addComponent(UIOpacity);
        opacity.opacity = 0;
        node.setScale(0.85, 0.85, 1);
        void (async () => {
            await Promise.all([
                fade(node, 255, 0.12),
                animateValue(0.16, (ratio) => {
                    if (!node.isValid) {
                        return;
                    }
                    const s = 0.85 + 0.18 * ratio;
                    node.setScale(s, s, 1);
                }),
            ]);
            await delay(seconds);
            if (!node.isValid) {
                return;
            }
            await Promise.all([
                fade(node, 0, 0.3),
                moveTo(node, 0, this.floorY + 250, 0.3, 'quadIn'),
            ]);
            if (node.isValid) {
                node.destroy();
            }
        })();
    }

    private _burst(x: number, y: number): void {
        const colors = [Palette.butter, Palette.coral, Palette.mint, '#FFFFFF'];
        for (let i = 0; i < 10; i++) {
            const node = makeNode('spark', this.effectsRoot, 40, 40);
            node.setPosition(x, y, 0);
            const g = node.addComponent(Graphics);
            g.fillColor = hex(colors[i % colors.length]);
            drawStar(g, 0, 0, 12, 4, 4);
            g.fill();
            const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.3;
            const distance = 70 + Math.random() * 70;
            const opacity = node.addComponent(UIOpacity);
            void (async () => {
                await Promise.all([
                    moveTo(node, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, 0.55, 'quadOut'),
                    animateValue(0.55, (ratio) => {
                        if (!node.isValid) {
                            return;
                        }
                        const s = 1 - ratio * 0.8;
                        node.setScale(s, s, 1);
                        opacity.opacity = Math.round(255 * (1 - ratio));
                    }),
                ]);
                if (node.isValid) {
                    node.destroy();
                }
            })();
        }
    }

    // ---------------------------------------------------------------- 弹窗窗口

    /** 打开图鉴窗口 */
    openCollection(): void {
        if (this.panelOpen || this.busy) {
            return;
        }
        this.playSfx('click');
        this._openPanel(UIID.Collection, {
            state: this.state,
            session: this.session,
            playSfx: (name: string) => this.playSfx(name),
            refreshHud: () => this._refreshHud(),
            toast: (text: string, seconds?: number, accent?: string) =>
                this.showToast(text, seconds, accent),
            switchAccount: () => this._switchAccount(),
        });
    }

    /** P0：打开卡片实验室（开发期用） */
    openCardLab(): void {
        if (this.panelOpen || this.busy || this.lab) {
            return;
        }
        this.paused = true;
        this.leftHeld = false;
        this.rightHeld = false;
        this._refreshButtons();
        this.playSfx('click');
        this.lab = CardLabView.open(this.root, () => {
            this.lab = null;
            this.paused = false;
            this.leftHeld = false;
            this.rightHeld = false;
            this._refreshButtons();
        });
    }

    /** 打开 GM 面板 */
    private openGmPanel(): void {
        if (this.panelOpen || this.busy) {
            return;
        }
        this.playSfx('click');
        this._openPanel(UIID.Gm, {
            state: this.state,
            session: this.session,
            playSfx: (name: string) => this.playSfx(name),
            refreshHud: () => this._refreshHud(),
            toast: (text: string, seconds?: number, accent?: string) =>
                this.showToast(text, seconds, accent),
            switchAccount: () => this._switchAccount(),
        });
    }

    private _showRefillModal(): void {
        if (this.panelOpen) {
            return;
        }
        this._openPanel(UIID.Refill, {
            state: this.state,
            playSfx: (name: string) => this.playSfx(name),
            refreshHud: () => this._refreshHud(),
            toast: (text: string, seconds?: number, accent?: string) =>
                this.showToast(text, seconds, accent),
        });
    }

    private _showCompleteModal(): void {
        if (this.panelOpen) {
            return;
        }
        this._openPanel(UIID.Complete, {
            state: this.state,
            playSfx: (name: string) => this.playSfx(name),
            refreshHud: () => this._refreshHud(),
            toast: (text: string, seconds?: number, accent?: string) =>
                this.showToast(text, seconds, accent),
        });
    }

    private _openPanel(uiid: UIID, data: PanelContext): void {
        if (oops.gui.has(uiid)) {
            return;
        }
        this.panelOpen = true;
        this.paused = true;
        this.leftHeld = false;
        this.rightHeld = false;
        this._refreshButtons();
        oops.gui
            .open(uiid, {
                data,
                onRemoved: () => this._onPanelClosed(),
            })
            .then((node) => {
                if (!node) {
                    console.error(`[GameView] 打开界面失败: ${uiid}`);
                    this._onPanelClosed();
                }
            })
            .catch((err) => {
                console.error(`[GameView] 打开界面异常: ${uiid}`, err);
                this._onPanelClosed();
            });
    }

    private _onPanelClosed(): void {
        if (!this.isValid) {
            return;
        }
        this.panelOpen = false;
        this.paused = false;
        this.leftHeld = false;
        this.rightHeld = false;
        this._refreshButtons();
    }

    private _switchAccount(): void {
        if (this.busy) {
            return;
        }
        auth.logout();
        oops.gui.removeByNode(this.node);
        void oops.gui.open(UIID.Login);
    }
    // ---------------------------------------------------------------- 键盘（本地预览用）

    private _onKeyDown(event: { keyCode: number }): void {
        if (event.keyCode === KeyCode.ARROW_LEFT) {
            this.leftHeld = true;
        } else if (event.keyCode === KeyCode.ARROW_RIGHT) {
            this.rightHeld = true;
        } else if (event.keyCode === KeyCode.SPACE) {
            void this._grab();
        } else if (event.keyCode === KeyCode.KEY_C) {
            this.openCardLab();
        }
    }

    private _onKeyUp(event: { keyCode: number }): void {
        if (event.keyCode === KeyCode.ARROW_LEFT) {
            this.leftHeld = false;
        } else if (event.keyCode === KeyCode.ARROW_RIGHT) {
            this.rightHeld = false;
        }
    }

    // ---------------------------------------------------------------- 调试

    debugInfo(): Record<string, unknown> {
        return {
            account: this.session.accountId,
            loginMode: this.session.mode,
            displayName: this.session.displayName,
            coins: this.state.coins,
            unique: this.state.uniqueCount,
            total: this.state.toyTotal,
            toys: this.toys.length,
            clawX: Math.round(this.clawX),
            clawY: Math.round(this.clawY),
            busy: this.busy,
            paused: this.paused,
            panel: this.panelOpen,
            collection: { ...this.state.collection },
        };
    }

    debugSetCoins(coins: number): void {
        this.state.setCoins(coins);
        this._refreshHud();
    }

    debugGrab(): void {
        void this._grab();
    }

    /** 调试：解锁当前轮的全部图鉴，方便逐张看卡。执行后重新打开图鉴面板。 */
    debugUnlockAll(): void {
        for (const type of TOY_TYPES) {
            if (this.state.countOf(type.id) === 0) {
                this.state.collect(type.id);
            }
        }
        this._refreshHud();
    }
}

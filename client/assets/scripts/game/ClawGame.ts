import {
    _decorator,
    Component,
    director,
    EventTouch,
    Graphics,
    Input,
    input,
    KeyCode,
    Label,
    Node,
    sys,
    tween,
    UIOpacity,
    Vec3,
    view,
} from 'cc';
import { platform } from '../platform/Platform';
import { auth, postPlayer, PlayerSession } from './AuthService';
import { GameConfig, Palette } from './GameConfig';
import { GameState } from './GameState';
import { Sfx } from './Sfx';
import {
    animateValue,
    CandyButton,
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
} from './ui/UiKit';
import {
    createToyNode,
    pickRandomToyType,
    RARITY_COLOR,
    RARITY_LABEL,
    TOY_TYPES,
    ToyType,
} from './ToyTypes';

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

@ccclass('ClawGame')
export class ClawGame extends Component {
    state!: GameState;
    session!: PlayerSession;
    private readonly sfx = new Sfx();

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
    private hudRoot!: Node;
    private controlsRoot!: Node;
    private toastRoot!: Node;
    private overlayRoot!: Node;

    private coinLabel!: Label;
    private albumLabel!: Label;
    private leftBtn!: CandyButton;
    private rightBtn!: CandyButton;
    private grabBtn!: CandyButton;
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
    private overlay: Node | null = null;
    private onSwitchAccount: (() => void) | null = null;
    private gmCoinLabel: Label | null = null;
    private gmErrorLabel: Label | null = null;
    private gmAdding = false;

    // ---------------------------------------------------------------- 初始化

    init(
        width: number,
        height: number,
        session: PlayerSession,
        onSwitchAccount?: () => void
    ): void {
        this.onSwitchAccount = onSwitchAccount || null;
        this.W = Math.max(600, Math.round(width));
        this.H = Math.max(1000, Math.round(height));
        this.top = this.H / 2;
        this.bottom = -this.H / 2;
        this.root = this.node;
        this.session = session;
        this.state = new GameState(session.accountId);
        this.sfx.init(this.root);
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
        this.showToast(`欢迎，${session.displayName}`, 1.8, Palette.mint);
    }

    onDestroy(): void {
        input.off(Input.EventType.KEY_DOWN, this._onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this._onKeyUp, this);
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
        const bg = makeNode('bg', this.root, this.W, this.H);
        const g = bg.addComponent(Graphics);
        g.fillColor = hex(Palette.cream);
        g.rect(-this.W / 2, -this.H / 2, this.W, this.H);
        g.fill();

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
        const machine = makeNode('machine', this.root, this.W, this.H);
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
        this.hudRoot = makeNode('hud', this.root, this.W, this.H);

        // 标题贴纸
        const titleNode = makeNode('title', this.hudRoot, 380, 76);
        titleNode.setPosition(0, this.top - 58, 0);
        const tg = titleNode.addComponent(Graphics);
        drawRounded(tg, -186, -35, 372, 70, 28, hex(Palette.coralDeep), hex(Palette.ink), 5);
        tg.fillColor = hex('#FFFFFF', 120);
        tg.roundRect(-162, 14, 324, 8, 4);
        tg.fill();
        tg.fillColor = hex(Palette.butter);
        tg.circle(-160, 0, 5);
        tg.fill();
        tg.circle(160, 0, 5);
        tg.fill();
        makeLabel(titleNode, '潮玩抓抓乐', 38, hex('#FFFFFF'), { x: 0, y: 4 });

        // 金币
        const coinPill = makeNode('coin-pill', this.hudRoot, 230, 64);
        coinPill.setPosition(-228, this.top - 132, 0);
        const cg = coinPill.addComponent(Graphics);
        drawRounded(cg, -115, -32, 230, 64, 30, hex(Palette.paper), hex(Palette.ink), 4);
        this._drawCoin(cg, -82, 0, 20);
        this.coinLabel = makeLabel(coinPill, '0', 30, hex(Palette.ink), { x: 8, y: 8 });
        makeLabel(coinPill, '金币', 16, hex(Palette.muted), { x: 28, y: -18 }, false);
        coinPill.on(Node.EventType.TOUCH_END, () => {
            if (!this.paused) {
                this.showToast('抓一次 15 金币，新玩具 +10，重复款 +5', 2.2);
            }
        });

        // 图鉴
        this.albumPill = makeNode('album-pill', this.hudRoot, 260, 64);
        this.albumPill.setPosition(210, this.top - 132, 0);
        const ag = this.albumPill.addComponent(Graphics);
        drawRounded(ag, -130, -32, 260, 64, 30, hex(Palette.paper), hex(Palette.ink), 4);
        this._drawBook(ag, -96, 0);
        this.albumLabel = makeLabel(this.albumPill, '图鉴 0/8', 26, hex(Palette.ink), { x: 22, y: 1 });
        this.albumPill.on(Node.EventType.TOUCH_END, () => {
            if (!this.busy && !this.paused) {
                this.openCollection();
            }
        });

        if (GameConfig.gmEnabled) {
            new CandyButton(this.hudRoot, { x: this.W / 2 - 50, y: this.top - 44 }, {
                width: 78,
                height: 50,
                radius: 18,
                baseColor: Palette.ink,
                depthColor: '#1F1C26',
                label: 'GM',
                labelColor: Palette.butter,
                labelSize: 20,
                onClick: () => {
                    this.openGmPanel();
                },
            });
        }
    }

    private _albumBarFill: Graphics | null = null;

    private _refreshAlbumBar(): void {
        if (!this._albumBarFill) {
            return;
        }
        this._albumBarFill.clear();
        const ratio = this.state.uniqueCount / this.state.toyTotal;
        const w = Math.max(0, 212 * ratio);
        if (w <= 2) {
            return;
        }
        drawRounded(this._albumBarFill, -106, -7, w, 14, 7, hex(Palette.mint), undefined, 0);
    }

    private _buildControls(): void {
        this.controlsRoot = makeNode('controls', this.root, this.W, this.H);

        this.leftBtn = new CandyButton(this.controlsRoot, { x: -260, y: this.controlsY }, {
            width: 150,
            height: 96,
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
        this._drawArrow(this.leftBtn.face, -1);

        this.rightBtn = new CandyButton(this.controlsRoot, { x: 260, y: this.controlsY }, {
            width: 150,
            height: 96,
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
        this._drawArrow(this.rightBtn.face, 1);

        this.grabBtn = new CandyButton(this.controlsRoot, { x: 0, y: this.controlsY - 4 }, {
            width: 194,
            height: 112,
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            radius: 34,
            label: '抓取',
            labelSize: 40,
            onClick: () => {
                void this._grab();
            },
        });
        if (this.grabBtn.label) {
            this.grabBtn.label.node.setPosition(0, 12, 0);
        }
        makeLabel(this.grabBtn.face, `${GameConfig.grabCost} 金币`, 18, hex('#FFFFFF', 230), {
            x: 0,
            y: -26,
        }, false);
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
        this.toastRoot = makeNode('toast', this.root, this.W, this.H);
        this.overlayRoot = makeNode('overlay-root', this.root, this.W, this.H);
    }

    // ---------------------------------------------------------------- 玩具

    private _spawnInitialToys(): void {
        // 首屏保证 8 款各出现一次，剩余位置随机，图鉴一定可集齐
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
        this.sfx.play('click');

        const candidate = this._findCandidate();
        const targetY = candidate ? candidate.y + 6 : this.clawDropY;
        const dropDuration = candidate ? 0.55 : 0.68;

        this.prongOpen = 1;
        this._drawClaw();
        this.sfx.play('drop');
        await this._animateClawY(targetY, dropDuration, 'quadIn');
        await this._animateProng(0, 0.22);
        this.sfx.play('clunk');

        if (candidate) {
            this.grabbedToy = candidate;
            this.grabbedToy.node.setPosition(this.clawX, this.clawY - 42, 0);
            platform.vibrateShort();
            await this._animateClawY(this.clawHomeY, 0.9, 'quadOut');
            await this._animateClawX(this.chuteX, 0.62, 'quadInOut');
            await this._animateProng(1, 0.2);
            await this._releaseToy(candidate);
            await this._animateClawX(0, 0.5, 'quadInOut');
        } else {
            await this._animateClawY(this.clawHomeY, 0.8, 'quadOut');
            await this._animateClawX(0, 0.45, 'quadInOut');
            await this._animateProng(1, 0.18);
            this.sfx.play('fail');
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
        const startX = toy.node.position.x;
        const startY = toy.node.position.y;
        this.grabbedToy = null;
        const opacity = toy.node.getComponent(UIOpacity) ?? toy.node.addComponent(UIOpacity);
        opacity.opacity = 255;
        const drop = Math.max(0.35, Math.min(0.7, (startY - (this.floorY - 28)) / 900));
        await Promise.all([
            moveTo(toy.node, this.chuteX, this.floorY - 30, drop, 'quadIn'),
            animateValue(drop, (ratio) => {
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
        this._refreshAlbumBar();
        this._burst(this.chuteX, this.floorY + 12);

        if (result.isNew) {
            this.sfx.play('win');
            platform.vibrateShort();
            this.showToast(`新玩具「${toy.type.name}」 +${result.reward} 金币`, 2, Palette.butter);
        } else {
            this.sfx.play('coin');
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
        this._refreshAlbumBar();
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
                    const s = 0.85 + 0.18 * ratio;
                    node.setScale(s, s, 1);
                }),
            ]);
            await delay(seconds);
            await Promise.all([
                fade(node, 0, 0.3),
                moveTo(node, 0, this.floorY + 250, 0.3, 'quadIn'),
            ]);
            node.destroy();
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
                        const s = 1 - ratio * 0.8;
                        node.setScale(s, s, 1);
                        opacity.opacity = Math.round(255 * (1 - ratio));
                    }),
                ]);
                node.destroy();
            })();
        }
    }

    // ---------------------------------------------------------------- 图鉴

    openCollection(): void {
        if (this.overlay || this.busy) {
            return;
        }
        this.sfx.play('click');
        const overlay = this._createOverlay();
        const panelW = 660;
        const panelH = 880;
        const panel = this._createPanel(overlay, panelW, panelH);
        const title = makeLabel(panel, '潮玩图鉴', 42, hex(Palette.ink), { x: 0, y: panelH / 2 - 72 });
        title.node.setSiblingIndex(30);
        makeLabel(
            panel,
            `第 ${this.state.albumRound} 轮 · 已收集 ${this.state.uniqueCount}/${this.state.toyTotal}`,
            22,
            hex(Palette.muted),
            { x: 0, y: panelH / 2 - 136 },
            false
        );

        const cellW = 142;
        const cellH = 206;
        const gapX = 16;
        const startX = -((cellW + gapX) * 4 - gapX) / 2 + cellW / 2;
        const rowY = [126, -92];
        for (let i = 0; i < TOY_TYPES.length; i++) {
            const type = TOY_TYPES[i];
            const count = this.state.countOf(type.id);
            const x = startX + (i % 4) * (cellW + gapX);
            const y = rowY[Math.floor(i / 4)];
            this._buildCollectionCell(panel, type, count, x, y, cellW, cellH);
        }

        const ratio = this.state.uniqueCount / this.state.toyTotal;
        const barY = -238;
        const bar = makeNode('progress', panel, 500, 22);
        bar.setPosition(0, barY, 0);
        const bg = bar.addComponent(Graphics);
        drawRounded(bg, -250, -11, 500, 22, 11, hex('#E9DFC9'), hex(Palette.ink, 150), 2);
        if (ratio > 0) {
            const fillW = Math.max(22, 496 * ratio);
            drawRounded(bg, -248, -9, fillW, 18, 9, hex(Palette.mint), undefined, 0);
        }
        makeLabel(
            panel,
            ratio >= 1 ? '图鉴已集齐，可以开启新一轮' : `集齐 8 款奖励 ${GameConfig.setCompleteBonus} 金币`,
            21,
            hex(Palette.muted),
            { x: 0, y: -270 },
            false
        );

        if (this.state.isAlbumComplete) {
            new CandyButton(panel, { x: 0, y: -330 }, {
                width: 340,
                height: 84,
                baseColor: Palette.mint,
                depthColor: Palette.mintDark,
                labelColor: Palette.ink,
                label: '开启新图鉴',
                labelSize: 32,
                onClick: () => {
                    this._startNewAlbum();
                },
            });
        } else {
            makeLabel(
                panel,
                '重复款回收 5 金币 · 金币可在机台继续抓取',
                21,
                hex(Palette.muted),
                { x: 0, y: -316 },
                false
            );
        }

        // 当前账号 / 切换账号
        makeLabel(
            panel,
            `账号：${this.session.displayName}`,
            19,
            hex(Palette.muted),
            { x: -96, y: -405 },
            false
        );
        new CandyButton(panel, { x: 206, y: -405 }, {
            width: 190,
            height: 48,
            radius: 18,
            baseColor: Palette.rose,
            depthColor: shade(Palette.rose, -0.2),
            label: '切换账号',
            labelSize: 20,
            onClick: () => {
                this._switchAccount();
            },
        });

        // 关闭
        const close = new CandyButton(panel, { x: panelW / 2 - 54, y: panelH / 2 - 54 }, {
            width: 62,
            height: 62,
            radius: 31,
            baseColor: Palette.rose,
            depthColor: shade(Palette.rose, -0.2),
            onClick: () => {
                this._closeOverlay();
            },
        });
        const cg = close.face.getComponent(Graphics);
        if (cg) {
            cg.strokeColor = hex(Palette.ink);
            cg.lineWidth = 5;
            cg.moveTo(-10, -10);
            cg.lineTo(10, 10);
            cg.stroke();
            cg.moveTo(10, -10);
            cg.lineTo(-10, 10);
            cg.stroke();
        }
    }

    private _buildCollectionCell(
        panel: Node,
        type: ToyType,
        count: number,
        x: number,
        y: number,
        w: number,
        h: number
    ): void {
        const card = makeNode(`cell-${type.id}`, panel, w, h);
        card.setPosition(x, y, 0);
        const g = card.addComponent(Graphics);
        drawRounded(
            g,
            -w / 2,
            -h / 2,
            w,
            h,
            20,
            hex(count > 0 ? '#FFFFFF' : '#F2EADB'),
            hex(Palette.ink, count > 0 ? 255 : 90),
            3
        );

        const icon = createToyNode(type, card, 0.86);
        icon.setPosition(0, 30, 0);
        if (count <= 0) {
            const op = icon.addComponent(UIOpacity);
            op.opacity = 44;
            makeLabel(card, '?', 58, hex(Palette.ink, 120), { x: 0, y: 34 });
        }

        const tag = makeNode('tag', card, 64, 24);
        tag.setPosition(-w / 2 + 38, h / 2 - 22, 0);
        const tg = tag.addComponent(Graphics);
        drawRounded(tg, -32, -12, 64, 24, 12, hex(RARITY_COLOR[type.rarity]), undefined, 0);
        makeLabel(tag, RARITY_LABEL[type.rarity], 15, hex(Palette.ink), { x: 0, y: 1 }, false);

        makeLabel(card, type.name, 21, hex(Palette.ink), { x: 0, y: -60 });
        makeLabel(
            card,
            count > 0 ? `已收集 ×${count}` : '未收集',
            17,
            hex(count > 0 ? Palette.mintDark : Palette.muted),
            { x: 0, y: -86 },
            false
        );
    }

    private _startNewAlbum(): void {
        this.state.startNewAlbum();
        this.sfx.play('win');
        this._refreshHud();
        this._closeOverlay();
        this.showToast(`第 ${this.state.albumRound} 轮图鉴开启！`, 1.8, Palette.mint);
    }

    private openGmPanel(): void {
        if (this.overlay || this.busy) {
            return;
        }
        this.sfx.play('click');
        const overlay = this._createOverlay();
        const panelW = 620;
        const panelH = 620;
        const panel = this._createPanel(overlay, panelW, panelH);
        makeLabel(panel, 'GM 调试', 38, hex(Palette.ink), { x: 0, y: panelH / 2 - 78 });
        makeLabel(
            panel,
            `账号：${this.session.displayName}`,
            20,
            hex(Palette.muted),
            { x: 0, y: panelH / 2 - 128 },
            false
        );
        makeLabel(
            panel,
            this.session.mode === 'wechat' ? '微信账号' : '游客账号',
            18,
            hex(Palette.muted),
            { x: 0, y: panelH / 2 - 158 },
            false
        );
        this.gmCoinLabel = makeLabel(
            panel,
            `当前金币：${this.state.coins}`,
            26,
            hex(Palette.ink),
            { x: 0, y: 100 }
        );
        this.gmErrorLabel = makeLabel(panel, '', 17, hex(Palette.muted), { x: 0, y: -210 }, false);
        this.gmAdding = false;

        new CandyButton(panel, { x: 0, y: 25 }, {
            width: 460,
            height: 88,
            baseColor: Palette.mint,
            depthColor: Palette.mintDark,
            labelColor: Palette.ink,
            label: '+1000 积分',
            labelSize: 30,
            onClick: () => {
                void this._gmAddPoints();
            },
        });

        new CandyButton(panel, { x: 0, y: -80 }, {
            width: 460,
            height: 88,
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            label: '删除自己的账号',
            labelSize: 28,
            onClick: () => {
                this._closeOverlay();
                this._showGmDeleteConfirm();
            },
        });

        makeLabel(
            panel,
            '微信账号同时加云端积分；金币为本机存档。',
            16,
            hex(Palette.muted),
            { x: 0, y: -170 },
            false
        );

        const close = new CandyButton(panel, { x: panelW / 2 - 54, y: panelH / 2 - 54 }, {
            width: 62,
            height: 62,
            radius: 31,
            baseColor: Palette.rose,
            depthColor: shade(Palette.rose, -0.2),
            onClick: () => {
                this._closeOverlay();
            },
        });
        const cg = close.face.getComponent(Graphics);
        if (cg) {
            cg.strokeColor = hex(Palette.ink);
            cg.lineWidth = 5;
            cg.moveTo(-10, -10);
            cg.lineTo(10, 10);
            cg.stroke();
            cg.moveTo(10, -10);
            cg.lineTo(-10, 10);
            cg.stroke();
        }
    }

    private async _gmAddPoints(): Promise<void> {
        if (this.gmAdding) {
            return;
        }
        this.gmAdding = true;
        if (this.gmErrorLabel) {
            this.gmErrorLabel.color = hex(Palette.muted);
            setLabelText(this.gmErrorLabel, '正在加积分…');
        }
        try {
            let serverBalance: number | null = null;
            if (this.session.mode === 'wechat' && this.session.token) {
                const json = await postPlayer(
                    '/v1/gm/self/points',
                    { points: 1000 },
                    this.session.token
                );
                if (!json || json.ok !== true) {
                    const message =
                        json && json.error && json.error.message
                            ? String(json.error.message)
                            : '加积分失败';
                    throw new Error(message);
                }
                serverBalance = Number(json.data.balance_after);
            }

            const coins = this.state.addCoins(1000);
            this.sfx.play('coin');
            this._refreshHud();
            if (this.gmCoinLabel) {
                setLabelText(this.gmCoinLabel, `当前金币：${coins}`);
            }
            if (this.gmErrorLabel) {
                this.gmErrorLabel.color = hex(Palette.mintDark);
                setLabelText(
                    this.gmErrorLabel,
                    serverBalance !== null
                        ? `云端积分余额：${serverBalance}`
                        : '游客账号：只加本机金币'
                );
            }
        } catch (err) {
            if (this.gmErrorLabel) {
                this.gmErrorLabel.color = hex(Palette.coralDeep);
                setLabelText(this.gmErrorLabel, (err as Error)?.message || '加积分失败');
            }
        } finally {
            this.gmAdding = false;
        }
    }

    private _showGmDeleteConfirm(): void {
        const overlay = this._createOverlay();
        const panelW = 600;
        const panelH = 480;
        const panel = this._createPanel(overlay, panelW, panelH);
        makeLabel(panel, '删除账号？', 38, hex(Palette.ink), { x: 0, y: 170 });
        makeLabel(
            panel,
            '会删除云端玩家、身份、余额、流水，并清除本机存档。',
            19,
            hex(Palette.muted),
            { x: 0, y: 110 },
            false
        );
        makeLabel(panel, '此操作不可恢复。', 19, hex(Palette.coralDeep), { x: 0, y: 78 });
        const errorLabel = makeLabel(panel, '', 18, hex(Palette.coralDeep), { x: 0, y: 20 }, false);

        const confirmBtn = new CandyButton(panel, { x: 0, y: -60 }, {
            width: 420,
            height: 84,
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            label: '确认删除',
            labelSize: 28,
            onClick: () => {
                void this._deleteSelfAccount(errorLabel, confirmBtn);
            },
        });
        new CandyButton(panel, { x: 0, y: -160 }, {
            width: 420,
            height: 72,
            baseColor: Palette.paper,
            depthColor: '#E4D7BE',
            label: '取消',
            labelColor: Palette.ink,
            labelSize: 24,
            onClick: () => {
                this._closeOverlay();
            },
        });
    }

    private async _deleteSelfAccount(errorLabel: Label, confirmBtn: CandyButton): Promise<void> {
        if (this.busy) {
            return;
        }
        this.busy = true;
        confirmBtn.setEnabled(false);
        setLabelText(errorLabel, '正在删除…');
        try {
            if (this.session.mode === 'wechat' && this.session.token) {
                const json = await postPlayer('/v1/gm/self/delete', {}, this.session.token);
                if (!json || json.ok !== true) {
                    const message =
                        json && json.error && json.error.message
                            ? String(json.error.message)
                            : '删除失败，请重试';
                    throw new Error(message);
                }
            }
            this.state.clearSave();
            auth.logout();
            this.busy = false;
            this._closeOverlay();
            if (this.onSwitchAccount) {
                this.onSwitchAccount();
            } else {
                director.loadScene('main');
            }
        } catch (err) {
            this.busy = false;
            confirmBtn.setEnabled(true);
            setLabelText(errorLabel, (err as Error)?.message || '删除失败，请重试');
        }
    }

    private _switchAccount(): void {
        if (this.busy) {
            return;
        }
        auth.logout();
        if (this.onSwitchAccount) {
            this.onSwitchAccount();
            return;
        }
        director.loadScene('main');
    }

    // ---------------------------------------------------------------- 弹窗

    private _createOverlay(): Node {
        this.paused = true;
        this._refreshButtons();
        const overlay = makeNode('overlay', this.overlayRoot, this.W, this.H);
        this.overlay = overlay;

        const dim = makeNode('dim', overlay, this.W, this.H);
        const dg = dim.addComponent(Graphics);
        dg.fillColor = hex('#1F1C26', 168);
        dg.rect(-this.W / 2, -this.H / 2, this.W, this.H);
        dg.fill();
        dim.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
            event.propagationStopped = true;
        });
        dim.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
            event.propagationStopped = true;
        });
        dim.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
            event.propagationStopped = true;
        });
        return overlay;
    }

    private _createPanel(overlay: Node, w: number, h: number): Node {
        const panel = makeNode('panel', overlay, w, h);
        panel.setPosition(0, 12, 0);
        const g = panel.addComponent(Graphics);
        drawRounded(g, -w / 2 + 8, -h / 2 - 10, w, h, 38, hex('#1F1C26', 60));
        drawRounded(g, -w / 2, -h / 2, w, h, 38, hex(Palette.paper), hex(Palette.ink), 7);
        drawRounded(g, -w / 2 + 16, h / 2 - 132, w - 32, 88, 24, hex(Palette.cream), hex(Palette.ink, 60), 2);
        // 顶部装饰小灯
        g.fillColor = hex(Palette.butter);
        for (let i = 0; i < 3; i++) {
            g.circle(-30 + i * 30, h / 2 - 20, 5);
            g.fill();
        }
        return panel;
    }

    private _closeOverlay(): void {
        if (!this.overlay) {
            return;
        }
        this.overlay.destroy();
        this.overlay = null;
        this.paused = false;
        this.leftHeld = false;
        this.rightHeld = false;
        this._refreshButtons();
    }

    private _showRefillModal(): void {
        if (this.overlay) {
            return;
        }
        const overlay = this._createOverlay();
        const panelW = 600;
        const panelH = 460;
        const panel = this._createPanel(overlay, panelW, panelH);
        makeLabel(panel, '金币用完啦', 40, hex(Palette.ink), { x: 0, y: 108 });
        makeLabel(
            panel,
            `领取 ${GameConfig.refillAmount} 金币，继续抓潮玩`,
            23,
            hex(Palette.muted),
            { x: 0, y: 58 },
            false
        );

        const coinNode = makeNode('big-coin', panel, 160, 160);
        coinNode.setPosition(0, -28, 0);
        const cg = coinNode.addComponent(Graphics);
        this._drawCoin(cg, 0, 0, 56);

        new CandyButton(panel, { x: 0, y: -158 }, {
            width: 330,
            height: 92,
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            label: `领取 ${GameConfig.refillAmount} 金币`,
            labelSize: 30,
            onClick: () => {
                this.state.refillCoins();
                this.sfx.play('coin');
                this._refreshHud();
                this._closeOverlay();
                this.showToast(`补给到账 +${GameConfig.refillAmount} 金币`, 1.8, Palette.mint);
            },
        });

        const close = new CandyButton(panel, { x: panelW / 2 - 50, y: panelH / 2 - 50 }, {
            width: 56,
            height: 56,
            radius: 28,
            baseColor: Palette.rose,
            depthColor: shade(Palette.rose, -0.2),
            onClick: () => {
                this._closeOverlay();
            },
        });
        const xg = close.face.getComponent(Graphics);
        if (xg) {
            xg.strokeColor = hex(Palette.ink);
            xg.lineWidth = 4.5;
            xg.moveTo(-9, -9);
            xg.lineTo(9, 9);
            xg.stroke();
            xg.moveTo(9, -9);
            xg.lineTo(-9, 9);
            xg.stroke();
        }
    }

    private _showCompleteModal(): void {
        if (this.overlay) {
            return;
        }
        const overlay = this._createOverlay();
        const panelW = 620;
        const panelH = 700;
        const panel = this._createPanel(overlay, panelW, panelH);
        makeLabel(panel, '图鉴集齐！', 46, hex(Palette.ink), { x: 0, y: panelH / 2 - 92 });

        const starNode = makeNode('big-star', panel, 220, 220);
        starNode.setPosition(0, 80, 0);
        const g = starNode.addComponent(Graphics);
        g.fillColor = hex(Palette.butter);
        drawStar(g, 0, 0, 88, 40, 5);
        g.fill();
        g.strokeColor = hex(Palette.ink);
        g.lineWidth = 6;
        drawStar(g, 0, 0, 88, 40, 5);
        g.stroke();
        this._drawFace(g);

        makeLabel(
            panel,
            `第 ${this.state.albumRound} 轮全部收集完成`,
            24,
            hex(Palette.muted),
            { x: 0, y: -44 },
            false
        );
        makeLabel(
            panel,
            `图鉴奖励 +${GameConfig.setCompleteBonus} 金币`,
            28,
            hex(Palette.coralDark),
            { x: 0, y: -88 }
        );

        new CandyButton(panel, { x: 0, y: -166 }, {
            width: 340,
            height: 90,
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            label: '开启新图鉴',
            labelSize: 30,
            onClick: () => {
                this._startNewAlbum();
            },
        });

        new CandyButton(panel, { x: 0, y: -262 }, {
            width: 260,
            height: 62,
            radius: 22,
            baseColor: Palette.mint,
            depthColor: Palette.mintDark,
            labelColor: Palette.ink,
            label: '继续抓',
            labelSize: 24,
            onClick: () => {
                this._closeOverlay();
            },
        });
    }

    private _drawFace(g: Graphics): void {
        g.fillColor = hex(Palette.ink);
        g.circle(-24, 14, 7);
        g.fill();
        g.circle(24, 14, 7);
        g.fill();
        g.fillColor = hex(Palette.rose);
        g.circle(-48, -8, 10);
        g.fill();
        g.circle(48, -8, 10);
        g.fill();
        g.strokeColor = hex(Palette.ink);
        g.lineWidth = 5;
        g.moveTo(-16, -12);
        g.quadraticCurveTo(0, -28, 16, -12);
        g.stroke();
    }

    // ---------------------------------------------------------------- 键盘（本地预览用）

    private _onKeyDown(event: { keyCode: number }): void {
        if (event.keyCode === KeyCode.ARROW_LEFT) {
            this.leftHeld = true;
        } else if (event.keyCode === KeyCode.ARROW_RIGHT) {
            this.rightHeld = true;
        } else if (event.keyCode === KeyCode.SPACE) {
            void this._grab();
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
            overlay: !!this.overlay,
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
}

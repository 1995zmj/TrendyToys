import {
    _decorator,
    Component,
    Graphics,
    Label,
    Material,
    Node,
    Sprite,
    UIOpacity,
    UITransform,
    Vec2,
} from 'cc';
import { Palette } from '../GameConfig';
import { createToyNode, RARITY_COLOR, RARITY_LABEL, Rarity, ToyType } from '../ToyTypes';
import { drawRounded, hex, makeLabel, makeNode } from '../ui/UiKit';
import { cardFxAssets } from './CardFxAssets';
import { CardTilt } from './CardTilt';
import { dotFrame, glareFrame, glowFrame, rainbowFrame, starFrame, whiteFrame } from './RuntimeTextures';

const { ccclass } = _decorator;

export type CardFxMode = 'shader' | 'simple';

export interface CardFxOptions {
    width: number;
    height: number;
    type: ToyType;
    count?: number;
    interactive?: boolean;
    autoIdle?: boolean;
    mode?: CardFxMode;
    /** 静止时是否常驻全息/星芒；图鉴网格里只有稀有/珍藏/隐藏卡常驻。 */
    restFx?: boolean;
    /** Hero 模式：详情大卡用，增强极光、发光和浮游碎钻。 */
    heroFx?: boolean;
    /** 轻点（非拖动）回调。 */
    onTap?: () => void;
}

interface CardStyle {
    face: string;
    depth: string;
    rim: string | null;
    holo: number;
    sparkle: number;
    sparkCount: number;
    glowColor: string;
    glowAlpha: number;
    moteCount: number;
}

const CARD_STYLE: Record<Rarity, CardStyle> = {
    common: {
        face: '#FFFFFF',
        depth: '#E6E0D2',
        rim: null,
        holo: 0.28,
        sparkle: 0.3,
        sparkCount: 1,
        glowColor: '#FFFFFF',
        glowAlpha: 45,
        moteCount: 2,
    },
    uncommon: {
        face: '#FFFFFF',
        depth: '#D9EBE6',
        rim: '#4ECDC4',
        holo: 0.45,
        sparkle: 0.5,
        sparkCount: 2,
        glowColor: '#4ECDC4',
        glowAlpha: 55,
        moteCount: 3,
    },
    rare: {
        face: '#FFFFFF',
        depth: '#F1D7D2',
        rim: '#FFD166',
        holo: 0.62,
        sparkle: 0.7,
        sparkCount: 3,
        glowColor: '#FFD166',
        glowAlpha: 70,
        moteCount: 5,
    },
    secret: {
        face: '#FFF8DE',
        depth: '#E3BF63',
        rim: '#FFD166',
        holo: 0.8,
        sparkle: 0.85,
        sparkCount: 4,
        glowColor: '#FFD166',
        glowAlpha: 85,
        moteCount: 7,
    },
};

interface Sparkle {
    node: Node;
    sprite: Sprite;
    phase: number;
    period: number;
    rotation: number;
}

interface Mote {
    node: Node;
    sprite: Sprite;
    baseX: number;
    baseY: number;
    phase: number;
    speed: number;
    drift: number;
}

/**
 * 一张带 2.5D 效果的卡片。
 *
 * 结构：
 *   cardRoot  (命中区，不旋转)
 *   ├─ shadow
 *   └─ tiltRoot (CardTilt 旋转)
 *      ├─ depth / face / rim
 *      ├─ art
 *      ├─ holo     全息 Shader 覆盖层
 *      ├─ simpleFx 无 Shader 降级：Mask + 扫光/彩虹
 *      ├─ info     标签、名字、数量
 *      └─ sparks   星芒/碎钻
 */
@ccclass('CardFx')
export class CardFx extends Component {
    private _w = 142;
    private _h = 206;
    private _s = 1;
    private _radius = 20;

    private _tiltRoot!: Node;
    private _shadowNode!: Node;
    private _artLayer!: Node;
    private _infoLayer!: Node;
    private _sparkRoot!: Node;

    private _glowNode: Node | null = null;
    private _holoNode!: Node;
    private _holoSprite: Sprite | null = null;
    private _simpleNode!: Node;
    private _glareNode: Node | null = null;
    private _rainbowNode: Node | null = null;

    private _sparks: Sparkle[] = [];
    private _motes: Mote[] = [];
    private _moteRoot: Node | null = null;
    private _toyAura: Node | null = null;
    private _holoMat: Material | null = null;
    private _additiveMat: Material | null = null;

    private _requestedMode: CardFxMode = 'shader';
    private _mode: CardFxMode = 'simple';
    private _style: CardStyle = CARD_STYLE.common;

    private _time = 0;
    private _tiltX = 0;
    private _tiltY = 0;
    private _tiltMag = 0;
    private _tiltVec = new Vec2();

    private _tilt: CardTilt | null = null;
    private _countLabel: Label | null = null;
    private _count = 0;
    private _parallax = true;

    private _restFx = true;
    private _heroFx = false;
    private _fxReady = false;
    private _fxActive = false;
    private _touchHeld = false;
    private _touchIdle = 99;
    private _onTap: (() => void) | null = null;
    private _bobY = 0;
    private _artPop = 1;

    get mode(): CardFxMode {
        return this._mode;
    }

    get tilt(): CardTilt | null {
        return this._tilt;
    }

    get sparklePower(): number {
        return this._style.sparkle;
    }

    init(opts: CardFxOptions): void {
        this._w = opts.width;
        this._h = opts.height;
        this._s = this._w / 142;
        this._radius = 20 * this._s;
        this._requestedMode = opts.mode ?? 'shader';
        this._count = opts.count ?? 0;
        this._restFx = opts.restFx !== false;
        this._heroFx = opts.heroFx === true;
        this._onTap = opts.onTap ?? null;
        this._fxActive = this._restFx;
        this._touchIdle = this._restFx ? 0 : 99;

        const tf = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
        tf.setContentSize(this._w, this._h);
        tf.setAnchorPoint(0.5, 0.5);

        this._style = CARD_STYLE[opts.type.rarity];
        if (opts.type.id === 'flower-bunny') {
            this._style = { ...this._style, face: '#FFF8EA', depth: '#A7B79A',
                rim: '#A7B79A', glowColor: '#EAB2B2' };
        }
        this._buildShadow();
        this._buildGlow();
        this._buildBody(opts.type);
        this._buildHolo();
        this._buildSimpleFx();
        this._buildInfo(opts.type);
        this._buildMotes();
        this._buildSparkles(opts.type.rarity);

        const tilt = this.node.addComponent(CardTilt);
        tilt.tiltRoot = this._tiltRoot;
        tilt.interactive = opts.interactive !== false;
        tilt.autoIdle = opts.autoIdle !== false;
        tilt.onTilt = (yaw, pitch, _yawDeg, _pitchDeg, magnitude) => {
            this._applyTilt(yaw, pitch, magnitude);
        };
        tilt.onTouchState = (held) => {
            this._touchHeld = held;
            if (held) {
                this._touchIdle = 0;
                this.setFxActive(true);
            }
        };
        tilt.onTap = () => this._onTap?.();
        this._tilt = tilt;

        this._applyTilt(0, 0, 0);
        this._applyFxVisibility();
        void cardFxAssets.load().then(() => this._onAssetsReady());
    }

    onDestroy(): void {
        if (this._holoMat) {
            if (this._holoSprite && this._holoSprite.isValid) {
                this._holoSprite.customMaterial = null;
            }
            this._holoMat.destroy();
            this._holoMat = null;
        }
        // 加法材质是全局共享的，不能在这里销毁。
        this._additiveMat = null;
    }

    setMode(mode: CardFxMode): void {
        this._requestedMode = mode;
        if (mode === 'shader' && this._fxActive) {
            this._ensureHoloMaterial();
        }
        this._applyFxVisibility();
    }

    setFxActive(active: boolean): void {
        if (this._fxActive === active) {
            return;
        }
        this._fxActive = active;
        if (active && this._requestedMode === 'shader') {
            this._ensureHoloMaterial();
        }
        this._applyFxVisibility();
    }

    setParallax(enabled: boolean): void {
        this._parallax = enabled;
        this._applyTilt(this._tiltX, this._tiltY, this._tiltMag);
    }

    resetTilt(): void {
        this._tilt?.reset();
    }

    // ---------------------------------------------------------------- 构建

    private _buildShadow(): void {
        const node = makeNode('shadow', this.node, this._w, this._h);
        const g = node.addComponent(Graphics);
        for (let i = 0; i < 3; i++) {
            const pad = i * 4 * this._s;
            drawRounded(
                g,
                -this._w / 2 - pad / 2,
                -this._h / 2 - 10 * this._s - i * 3 * this._s,
                this._w + pad,
                this._h + pad,
                this._radius + pad / 2,
                hex(Palette.ink, 18 - i * 5)
            );
        }
        node.addComponent(UIOpacity).opacity = 255;
        this._shadowNode = node;
    }

    private _buildGlow(): void {
        const frame = glowFrame();
        if (!frame) {
            return;
        }
        const hero = this._heroFx;
        const node = makeNode(
            'glow',
            this.node,
            this._w * (hero ? 1.9 : 1.25),
            this._h * (hero ? 1.6 : 1.2)
        );
        node.setSiblingIndex(1);
        const sprite = node.addComponent(Sprite);
        sprite.spriteFrame = frame;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        sprite.color = hex(this._style.glowColor);
        node.getComponent(UITransform)!.setContentSize(
            this._w * (hero ? 1.9 : 1.25),
            this._h * (hero ? 1.6 : 1.2)
        );
        node.addComponent(UIOpacity).opacity = 0;
        this._glowNode = node;
    }

    private _buildBody(type: ToyType): void {
        const s = this._s;
        const w = this._w;
        const h = this._h;
        const radius = this._radius;
        const inkWidth = Math.max(2, 3 * s);

        this._tiltRoot = makeNode('tilt-root', this.node, w, h);

        // 厚度 + 卡面 + 内高光 + 卡框合并到一个 Graphics，减少 draw call。
        const face = makeNode('face', this._tiltRoot, w, h);
        const fg = face.addComponent(Graphics);
        drawRounded(
            fg,
            -w / 2,
            -h / 2 - 6 * s,
            w,
            h,
            radius,
            hex(this._style.depth),
            hex(Palette.ink),
            inkWidth
        );
        drawRounded(fg, -w / 2, -h / 2, w, h, radius, hex(this._style.face), hex(Palette.ink), inkWidth);

        // 静止时的轻量斜向反光（全息层未激活时也有质感）。
        this._drawStaticSheen(fg);

        drawRounded(
            fg,
            -w / 2 + 3 * s,
            -h / 2 + 3 * s,
            w - 6 * s,
            h - 6 * s,
            Math.max(4, radius - 3 * s),
            hex('#FFFFFF', 0),
            hex('#FFFFFF', 135),
            2 * s
        );
        fg.strokeColor = hex(Palette.ink, 22);
        fg.lineWidth = 2 * s;
        fg.moveTo(-w / 2 + 8 * s, -h / 2 + 7 * s);
        fg.lineTo(w / 2 - 8 * s, -h / 2 + 7 * s);
        fg.stroke();

        if (this._style.rim) {
            drawRounded(
                fg,
                -w / 2 + 5 * s,
                -h / 2 + 5 * s,
                w - 10 * s,
                h - 10 * s,
                Math.max(4, radius - 5 * s),
                hex(this._style.rim, 0),
                hex(this._style.rim, 220),
                2.5 * s
            );
        }

        this._artLayer = makeNode('art', this._tiltRoot, w, h);

        // 玩偶底光：颜色跟稀有度走，让角色从卡面里“浮”出来。
        const auraFrame = glowFrame();
        if (auraFrame) {
            this._toyAura = makeNode('toy-aura', this._artLayer, w, h);
            this._toyAura.setPosition(0, 30 * s, 0);
            const aura = this._toyAura.addComponent(Sprite);
            aura.spriteFrame = auraFrame;
            aura.sizeMode = Sprite.SizeMode.CUSTOM;
            aura.type = Sprite.Type.SIMPLE;
            aura.color = hex(this._style.glowColor);
            this._toyAura.getComponent(UITransform)!.setContentSize(w * 0.9, h * 0.75);
            this._toyAura.addComponent(UIOpacity).opacity = 0;
        }

        // 玩偶
        const art = createToyNode(type, this._artLayer, 0.86 * s);
        art.setPosition(0, 30 * s, 0);
        if (this._count <= 0) {
            art.addComponent(UIOpacity).opacity = 40;

            // 未收集：玩偶淡化 + 问号圆牌；只给未收集卡加这一层。
            const locked = makeNode('locked', this._artLayer, w, h);
            locked.setPosition(0, 30 * s, 0);
            const lg = locked.addComponent(Graphics);
            const badgeR = 30 * s;
            lg.fillColor = hex(Palette.paper, 235);
            lg.circle(0, 0, badgeR);
            lg.fill();
            lg.strokeColor = hex(Palette.ink);
            lg.lineWidth = Math.max(2, 3 * s);
            lg.circle(0, 0, badgeR);
            lg.stroke();
            makeLabel(locked, '?', 36 * s, hex(Palette.ink, 200), { x: 0, y: 1 * s });
        }
    }

    private _drawStaticSheen(g: Graphics): void {
        const s = this._s;
        const w = this._w;
        const h = this._h;
        const yTop = h * 0.42;
        const yBottom = -h * 0.42;
        const bands: Array<[number, number, number, string, number]> = [
            [-w * 0.36, -w * 0.14, 10 * s, Palette.sky, 46],
            [-w * 0.16, w * 0.06, 16 * s, Palette.butter, 28],
        ];
        for (const [x0, x1, bw, color, alpha] of bands) {
            g.fillColor = hex(color, alpha);
            g.moveTo(x0, yTop);
            g.lineTo(x0 + bw, yTop);
            g.lineTo(x1 + bw, yBottom);
            g.lineTo(x1, yBottom);
            g.close();
            g.fill();
        }
    }

    private _buildHolo(): void {
        this._holoNode = makeNode('holo', this._tiltRoot, this._w, this._h);
        // 箔光在卡面之上、玩偶之下：人物保持清晰，背景泛虹彩。
        this._holoNode.setSiblingIndex(1);
        this._holoNode.active = false;
        const frame = whiteFrame();
        if (!frame) {
            return;
        }
        const sprite = this._holoNode.addComponent(Sprite);
        sprite.spriteFrame = frame;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        // Sprite 在默认 TRIMMED 模式下会把节点尺寸改成贴图尺寸（2×2），必须显式还原。
        this._holoNode.getComponent(UITransform)!.setContentSize(this._w, this._h);
        this._holoSprite = sprite;
    }

    private _buildSimpleFx(): void {
        // 无 Shader 降级：不使用 Mask，避免 stencil 在部分小游戏环境下的兼容问题；
        // 彩虹贴图自带边缘淡出，扫光带控制在卡面内部。
        const node = makeNode('simple-fx', this._tiltRoot, this._w, this._h);
        // 无 Shader 的扫光同样放在玩偶下面。
        node.setSiblingIndex(2);
        this._simpleNode = node;

        const rainbowSpriteFrame = rainbowFrame();
        if (rainbowSpriteFrame) {
            this._rainbowNode = makeNode('rainbow', node, this._w, this._h);
            const rainbow = this._rainbowNode.addComponent(Sprite);
            rainbow.spriteFrame = rainbowSpriteFrame;
            rainbow.sizeMode = Sprite.SizeMode.CUSTOM;
            rainbow.type = Sprite.Type.SIMPLE;
            this._rainbowNode.getComponent(UITransform)!.setContentSize(this._w, this._h);
            this._rainbowNode.addComponent(UIOpacity).opacity = 50;
        }

        const glareSpriteFrame = glareFrame();
        if (glareSpriteFrame) {
            const glareW = this._w * 0.4;
            const glareH = this._h * 0.8;
            this._glareNode = makeNode('glare', node, glareW, glareH);
            this._glareNode.angle = -22;
            this._glareNode.setPosition(0, 0, 0);
            const glare = this._glareNode.addComponent(Sprite);
            glare.spriteFrame = glareSpriteFrame;
            glare.sizeMode = Sprite.SizeMode.CUSTOM;
            glare.type = Sprite.Type.SIMPLE;
            this._glareNode.getComponent(UITransform)!.setContentSize(glareW, glareH);
        }

        node.active = false;
    }

    private _buildInfo(type: ToyType): void {
        const s = this._s;
        const w = this._w;
        const h = this._h;
        this._infoLayer = makeNode('info', this._tiltRoot, w, h);

        const tag = makeNode('tag', this._infoLayer, 64 * s, 24 * s);
        tag.setPosition(-w / 2 + 38 * s, h / 2 - 22 * s, 0);
        const tg = tag.addComponent(Graphics);
        drawRounded(
            tg,
            -32 * s,
            -12 * s,
            64 * s,
            24 * s,
            12 * s,
            hex(RARITY_COLOR[type.rarity]),
            undefined,
            0
        );
        makeLabel(tag, RARITY_LABEL[type.rarity], 15 * s, hex(Palette.ink), { x: 0, y: 1 * s }, false);

        makeLabel(this._infoLayer, type.name, 21 * s, hex(Palette.ink), { x: 0, y: -60 * s });
        this._countLabel = makeLabel(
            this._infoLayer,
            this._count > 0 ? `已收集 ×${this._count}` : '未收集',
            17 * s,
            hex(this._count > 0 ? Palette.mintDark : Palette.muted),
            { x: 0, y: -86 * s },
            false
        );
    }

    private _buildMotes(): void {
        const frame = dotFrame();
        const count = this._style.moteCount + (this._heroFx ? 3 : 0);
        if (!frame || count <= 0) {
            return;
        }
        this._moteRoot = makeNode('motes', this._tiltRoot, this._w, this._h);
        const seeds: Array<[number, number]> = [
            [-0.72, 0.62],
            [0.66, 0.72],
            [-0.6, -0.5],
            [0.74, -0.3],
            [0.05, 0.82],
            [-0.8, -0.7],
            [0.35, -0.78],
            [0.82, 0.35],
            [-0.25, 0.2],
            [0.5, -0.55],
            [-0.9, 0.1],
            [0.15, -0.15],
        ];
        const colors = [this._style.glowColor, '#FFFFFF', Palette.mint, Palette.rose];
        for (let i = 0; i < count; i++) {
            const seed = seeds[i % seeds.length];
            const size = (5 + (i % 3) * 3) * this._s;
            const node = makeNode(`mote-${i}`, this._moteRoot, size, size);
            const baseX = seed[0] * this._w * 0.42;
            const baseY = seed[1] * this._h * 0.42;
            node.setPosition(baseX, baseY, 0);
            const sprite = node.addComponent(Sprite);
            sprite.spriteFrame = frame;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.color = hex(colors[i % colors.length]);
            node.getComponent(UITransform)!.setContentSize(size, size);
            node.addComponent(UIOpacity).opacity = 0;
            this._motes.push({
                node,
                sprite,
                baseX,
                baseY,
                phase: i * 0.83 + (this._heroFx ? 0.4 : 0),
                speed: 0.45 + (i % 5) * 0.12,
                drift: (7 + (i % 4) * 4) * this._s,
            });
        }
    }

    private _buildSparkles(rarity: Rarity): void {
        this._sparkRoot = makeNode('sparkles', this._tiltRoot, this._w, this._h);
        const starSpriteFrame = starFrame();
        if (!starSpriteFrame) {
            return;
        }
        const points: Array<[number, number, number]> = [
            [0.33, 0.31, 42],
            [-0.3, 0.05, 34],
            [0.19, -0.33, 30],
            [-0.13, 0.39, 28],
        ];
        const count = Math.min(this._style.sparkCount, points.length);
        for (let i = 0; i < count; i++) {
            const [px, py, baseSize] = points[i];
            const size = baseSize * this._s;
            const node = makeNode(`spark-${i}`, this._sparkRoot, size, size);
            node.setPosition(px * this._w, py * this._h, 0);
            const sprite = node.addComponent(Sprite);
            sprite.spriteFrame = starSpriteFrame;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            node.getComponent(UITransform)!.setContentSize(size, size);
            node.angle = i * 41;
            node.addComponent(UIOpacity).opacity = 0;
            this._sparks.push({
                node,
                sprite,
                phase: i * 0.37 + (rarity === 'secret' ? 0.2 : 0),
                period: 1.05 + i * 0.23,
                rotation: node.angle,
            });
        }
    }

    // ---------------------------------------------------------------- 资源/模式

    private _onAssetsReady(): void {
        if (!this.isValid) {
            return;
        }

        try {
            this._additiveMat = cardFxAssets.createAdditiveMaterial();
            if (this._additiveMat) {
                for (const spark of this._sparks) {
                    spark.sprite.customMaterial = this._additiveMat;
                }
                for (const mote of this._motes) {
                    mote.sprite.customMaterial = this._additiveMat;
                }
                if (this._glowNode) {
                    const glowSprite = this._glowNode.getComponent(Sprite);
                    if (glowSprite) {
                        glowSprite.customMaterial = this._additiveMat;
                    }
                }
                if (this._toyAura) {
                    const auraSprite = this._toyAura.getComponent(Sprite);
                    if (auraSprite) {
                        auraSprite.customMaterial = this._additiveMat;
                    }
                }
            }
            this._fxReady = true;
            if (this._requestedMode === 'shader' && (this._fxActive || this._restFx)) {
                this._ensureHoloMaterial();
            }
        } catch (err) {
            console.error('[CardFx] 特效资源初始化失败，降级简单模式', err);
            this._fxReady = true;
        } finally {
            this._applyFxVisibility();
        }
    }

    /** 按需创建全息材质：普通卡静止时不占材质实例。 */
    private _ensureHoloMaterial(): void {
        if (!this._holoSprite || this._holoMat || !this._fxReady) {
            return;
        }
        try {
            this._holoMat = cardFxAssets.createHoloMaterial();
            if (!this._holoMat) {
                return;
            }
            this._holoMat.setProperty('cardSize', new Vec2(1, this._h / this._w));
            this._holoMat.setProperty('corner', this._radius / (this._w * 0.5));
            this._holoMat.setProperty(
                'holoStrength',
                this._style.holo + (this._heroFx ? 0.12 : 0)
            );
            this._holoMat.setProperty('sparkle', this._style.sparkle);
            this._holoMat.setProperty('seed', Math.random());
            this._holoMat.setProperty('hero', this._heroFx ? 1.0 : 0.25);
            this._holoMat.setProperty('tilt', this._tiltVec.set(this._tiltX, this._tiltY));
            this._holoSprite.customMaterial = this._holoMat;
        } catch (err) {
            console.error('[CardFx] 全息材质配置失败，降级简单模式', err);
            if (this._holoMat) {
                this._holoMat.destroy();
                this._holoMat = null;
            }
        }
    }

    private _applyFxVisibility(): void {
        const shader = this._requestedMode === 'shader' && !!this._holoMat && !!this._holoSprite;
        this._mode = shader ? 'shader' : 'simple';
        const active = this._fxReady && this._fxActive;
        if (this._holoNode) {
            this._holoNode.active = active && shader;
        }
        if (this._simpleNode) {
            this._simpleNode.active = active && !shader;
        }
        if (this._sparkRoot) {
            this._sparkRoot.active = active;
        }
        if (this._glowNode) {
            this._glowNode.active = active;
        }
        if (this._moteRoot) {
            this._moteRoot.active = active;
        }
        if (this._toyAura) {
            this._toyAura.active = active;
        }
    }

    // ---------------------------------------------------------------- 每帧/倾斜

    private _applyTilt(yaw: number, pitch: number, magnitude: number): void {
        this._tiltX = yaw;
        this._tiltY = pitch;
        this._tiltMag = magnitude;
        const s = this._s;
        const ox = this._parallax ? yaw : 0;
        const oy = this._parallax ? pitch : 0;
        const om = this._parallax ? magnitude : 0;

        if (this._artLayer) {
            this._artLayer.setPosition(ox * 5 * s, -oy * 5 * s + this._bobY, 0);
        }
        if (this._infoLayer) {
            this._infoLayer.setPosition(ox * 2.5 * s, -oy * 2.5 * s, 0);
        }
        if (this._sparkRoot) {
            this._sparkRoot.setPosition(ox * 7 * s, -oy * 7 * s, 0);
        }
        if (this._shadowNode) {
            this._shadowNode.setPosition(-ox * 6 * s, -oy * 3 * s, 0);
            const scale = 1 + om * 0.05;
            this._shadowNode.setScale(scale, scale, 1);
            const opacity = this._shadowNode.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(225 - om * 45);
            }
        }
        if (this._holoMat) {
            this._holoMat.setProperty('tilt', this._tiltVec.set(yaw, pitch));
        }
        if (this._glareNode) {
            this._glareNode.setPosition(yaw * this._w * 0.22, -pitch * this._h * 0.08, 0);
        }
        if (this._rainbowNode) {
            const opacity = this._rainbowNode.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(35 + magnitude * 70);
            }
        }
    }

    update(dt: number): void {
        this._time += dt;

        // 玩偶始终轻微漂浮；按住时轻微放大，增加“拿起来”的感觉。
        this._bobY = Math.sin(this._time * 1.5 + 0.6) * 2 * this._s;
        const popTarget = this._touchHeld ? 1.045 : 1;
        this._artPop += (popTarget - this._artPop) * (1 - Math.exp(-dt * 12));
        if (this._artLayer) {
            this._artLayer.setScale(this._artPop, this._artPop, 1);
        }

        if (!this._touchHeld) {
            this._touchIdle += dt;
        }
        const wantFx = this._restFx || this._touchHeld || this._touchIdle < 1.1;
        if (wantFx !== this._fxActive) {
            this.setFxActive(wantFx);
        }
        if (!this._fxActive) {
            return;
        }

        if (this._glowNode) {
            const pulse = 1 + Math.sin(this._time * 1.1) * 0.035;
            this._glowNode.setScale(pulse, pulse, 1);
            const opacity = this._glowNode.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(
                    this._style.glowAlpha +
                    (this._heroFx ? 20 : 0) +
                    this._tiltMag * 40 +
                    Math.sin(this._time * 2.0) * 8
                );
            }
        }

        if (this._toyAura) {
            const opacity = this._toyAura.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(
                    this._style.glowAlpha * 0.45 +
                    (this._heroFx ? 15 : 0) +
                    this._tiltMag * 22 +
                    Math.sin(this._time * 1.8) * 6
                );
            }
        }

        for (const mote of this._motes) {
            const t = this._time * mote.speed + mote.phase;
            mote.node.setPosition(
                mote.baseX + Math.sin(t) * mote.drift,
                mote.baseY + Math.cos(t * 0.8) * mote.drift,
                0
            );
            const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 1.7));
            mote.node.setScale(pulse, pulse, 1);
            const opacity = mote.node.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(165 * pulse * (0.55 + this._tiltMag * 0.75));
            }
        }

        const power = this._style.sparkle * (0.5 + this._tiltMag * 0.9);
        for (const spark of this._sparks) {
            const t = ((this._time + spark.phase) % spark.period) / spark.period;
            const wave = Math.sin(Math.PI * t);
            const scale = 0.22 + wave * 0.92;
            spark.node.setScale(scale, scale, 1);
            spark.node.angle = spark.rotation + t * 40;
            const opacity = spark.node.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(235 * wave * Math.min(1, power + 0.15));
            }
        }
    }
}

/** 建一张卡并挂到父节点。初始化失败时销毁半成品并抛给调用方降级。 */
export function createCardFx(parent: Node, opts: CardFxOptions): CardFx {
    const node = makeNode(`card-${opts.type.id}`, parent, opts.width, opts.height);
    const fx = node.addComponent(CardFx);
    try {
        fx.init(opts);
    } catch (err) {
        console.error('[CardFx] 卡片初始化失败', err);
        if (node.isValid) {
            node.destroy();
        }
        throw err;
    }
    return fx;
}

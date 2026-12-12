import {
    _decorator,
    Asset,
    Color,
    Component,
    EffectAsset,
    Graphics,
    Label,
    Material,
    Node,
    Sprite,
    SpriteFrame,
    Texture2D,
    Tween,
    UIOpacity,
    UITransform,
    Vec2,
    Vec3,
    resources,
    tween,
    view,
} from 'cc';
import { drawRounded, hex, makeLabel, makeNode } from '../game/ui/UiKit';
import { CardCssCard } from './CardCssCard';

const { ccclass } = _decorator;

interface EffectDef {
    /** 显示名称 */
    name: string;
    /** 对应 pokemon-cards-css 里的 data-rarity */
    rarity: string;
    /** card-css-holo.effect 的 mode */
    mode: number;
    /** 需要绑定的 foil 纹理 key */
    foil: string | null;
    /** 大卡详情页的光芒 / 光点主色 */
    tint: string;
}

/** 22 种效果，顺序与 card-css-holo.effect 的 mode 一致。 */
const EFFECTS: EffectDef[] = [
    { name: '普通卡', rarity: 'basic', mode: 0, foil: null, tint: '#FFFFFF' },
    { name: '普通闪卡', rarity: 'rare holo', mode: 1, foil: null, tint: '#9FE8FF' },
    { name: '反向闪卡', rarity: 'reverse holo', mode: 2, foil: null, tint: '#B7C7FF' },
    { name: '彩虹闪卡', rarity: 'rare rainbow', mode: 3, foil: 'illusionMask', tint: '#FF9BE0' },
    { name: '异画彩虹', rarity: 'rainbow alt', mode: 4, foil: null, tint: '#FFC2F0' },
    { name: '宇宙闪卡', rarity: 'rare holo cosmos', mode: 5, foil: null, tint: '#7FA8FF' },
    { name: '光辉闪卡', rarity: 'radiant rare', mode: 6, foil: 'trainerbg', tint: '#FFE28A' },
    { name: '惊奇稀有', rarity: 'amazing rare', mode: 7, foil: null, tint: '#B7FFE8' },
    { name: '金色秘藏', rarity: 'rare secret', mode: 8, foil: 'geometric', tint: '#FFD166' },
    { name: '亮闪稀有', rarity: 'rare shiny', mode: 9, foil: 'illusion', tint: '#9BFFE8' },
    { name: '亮闪 V', rarity: 'rare shiny v', mode: 10, foil: 'illusion', tint: '#8FF7FF' },
    { name: '亮闪 VMAX', rarity: 'rare shiny vmax', mode: 11, foil: 'vmaxbg', tint: '#A7FFDF' },
    { name: '皮卡丘特闪', rarity: 'swsh pikachu', mode: 12, foil: 'illusionMask', tint: '#FFE066' },
    { name: '训练家全图', rarity: 'trainer full art', mode: 13, foil: 'trainerbg', tint: '#FFD9A8' },
    { name: '画廊全息', rarity: 'trainer gallery holo', mode: 14, foil: null, tint: '#A8D8FF' },
    { name: '画廊金闪', rarity: 'trainer gallery secret', mode: 15, foil: 'geometric', tint: '#FFD166' },
    { name: '画廊 VMAX', rarity: 'trainer gallery vmax', mode: 16, foil: null, tint: '#B0FFE8' },
    { name: '画廊 V', rarity: 'trainer gallery v', mode: 17, foil: 'illusion', tint: '#9FE8FF' },
    { name: 'V 全图', rarity: 'v full art', mode: 18, foil: 'illusion', tint: '#C4B5FF' },
    { name: 'VMAX', rarity: 'v max', mode: 19, foil: 'vmaxbg', tint: '#FFB3C7' },
    { name: 'V', rarity: 'v regular', mode: 20, foil: null, tint: '#CCE5FF' },
    { name: 'VSTAR', rarity: 'v star', mode: 21, foil: 'ancient', tint: '#FFD9A8' },
];

const CARD_FILES = [
    'pgo-11',
    'pgo-43',
    'swsh10-177',
    'swsh11tg-TG03',
    'swsh12pt5-160',
    'sm10-33',
];

/** 每张效果挑一张对比度合适的卡面，避免亮色卡把光效吃掉。 */
const CARD_FOR_EFFECT = [
    3, // basic
    1, // regular holo
    2, // reverse holo
    4, // rainbow
    3, // rainbow alt
    5, // cosmos
    0, // radiant
    1, // amazing rare
    2, // secret rare
    3, // shiny rare
    1, // shiny v
    5, // shiny vmax
    4, // pikachu
    3, // trainer full art
    2, // trainer gallery holo
    3, // trainer gallery secret
    4, // trainer gallery vmax
    5, // trainer gallery v
    1, // v full art
    1, // v max
    2, // v regular
    3, // v star
];

const TEXTURE_FILES = [
    'glitter',
    'illusion',
    'illusion-mask',
    'geometric',
    'vmaxbg',
    'ancient',
    'trainerbg',
    'cosmos-bottom',
    'cosmos-middle-trans',
    'cosmos-top-trans',
];

/** EffectDef.foil -> TEXTURE_FILES 里的 key */
const FOIL_FILES: Record<string, string> = {
    illusion: 'illusion',
    illusionMask: 'illusion-mask',
    geometric: 'geometric',
    vmaxbg: 'vmaxbg',
    trainerbg: 'trainerbg',
    ancient: 'ancient',
};

const CARD_W = 200;
const CARD_H = 279;
const COLS = 3;
const ROWS = 3;
const PER_PAGE = COLS * ROWS;
const COL_X = [-230, 0, 230];
const ROW_Y = [290, -40, -370];

/** 大卡详情页的卡面尺寸与位置（约为列表卡的 2.5 倍）。 */
const HERO_CARD_W = 500;
const HERO_CARD_H = 698;
const HERO_CARD_Y = 55;

/** 详情页里围绕大卡漂浮的光点。 */
interface DetailMote {
    x: number;
    y: number;
    phase: number;
    speed: number;
    size: number;
}

/**
 * 卡牌全息特效测试场景。
 *
 * 挂在 Canvas 上，运行时自建 3 页 × 9 张卡的网格，每张卡对应
 * pokemon-cards-css 的一种 data-rarity 配方。所有卡都在自动扫光，
 * 也可以直接拖动卡面控制光照方向。
 *
 * 轻点任意卡会打开全屏大卡详情页：按卡牌主色绘制的旋转光芒、
 * 呼吸光环、浮游光点和开卡冲击波，大卡本身仍可拖动倾斜。
 */
@ccclass('CardCssEffectLab')
export class CardCssEffectLab extends Component {
    private _effect: EffectAsset | null = null;
    private _cardFrames: SpriteFrame[] = [];
    private _textures = new Map<string, Texture2D>();

    private _root!: Node;
    private _pages: Node[] = [];
    private _page = 0;
    private _pageLabel: Label | null = null;
    private _loading: Label | null = null;

    private _fpsLabel: Label | null = null;
    private _fpsAccum = 0;
    private _fpsFrames = 0;

    private _heroRoot!: Node;
    private _heroContent!: Node;
    private _heroCardRoot!: Node;
    private _heroSprite!: Sprite;
    private _heroCard!: CardCssCard;
    private _heroName!: Label;
    private _heroRarity!: Label;
    private _heroInfo!: Label;
    private _heroMat: Material | null = null;

    private _heroAmbientG: Graphics | null = null;
    private _heroRays: Node | null = null;
    private _heroRaysG: Graphics | null = null;
    private _heroHalo: Node | null = null;
    private _heroHaloG: Graphics | null = null;
    private _heroBurst: Node | null = null;
    private _heroMotesG: Graphics | null = null;
    private _heroMotes: DetailMote[] = [];
    private _heroTint = '#FFFFFF';
    private _heroTime = 0;
    private _heroActive = false;

    protected start(): void {
        this._root = makeNode('lab-root', this.node, 750, 1334);
        this._fitToScreen();
        this._loading = makeLabel(this._root, '正在加载卡牌特效…', 24, hex('#E8EAF2'), { x: 0, y: 0 });
        view.on('canvas-resize', this._fitToScreen, this);
        void this._bootstrap();
    }

    protected onDestroy(): void {
        view.off('canvas-resize', this._fitToScreen, this);
    }

    /**
     * 设计分辨率是 750×1334（fitWidth）。在 16:9 的桌面预览窗口里，可见高度
     * 只有 ~1178，底部翻页会跑出屏幕。这里按可见尺寸整体缩放一次。
     */
    private _fitToScreen(): void {
        if (!this._root || !this._root.isValid) {
            return;
        }
        const size = view.getVisibleSize();
        const scale = Math.min(1, size.width / 750, size.height / 1334);
        this._root.setScale(scale, scale, 1);
    }

    update(dt: number): void {
        if (this._heroActive) {
            this._updateHero(dt);
        }
        if (!this._fpsLabel) {
            return;
        }
        this._fpsAccum += dt;
        this._fpsFrames++;
        if (this._fpsAccum >= 0.5) {
            const fps = this._fpsFrames / this._fpsAccum;
            this._fpsLabel.string = `FPS ${Math.round(fps)}`;
            this._fpsAccum = 0;
            this._fpsFrames = 0;
        }
    }

    /** 详情页常驻动画：旋转光芒、呼吸光环、浮游光点、开卡冲击波。 */
    private _updateHero(dt: number): void {
        this._heroTime += dt;
        const t = this._heroTime;

        if (this._heroRays) {
            this._heroRays.angle = -t * 9;
        }
        if (this._heroHalo) {
            const pulse = 1 + Math.sin(t * 2.1) * 0.035;
            this._heroHalo.setScale(pulse, pulse, 1);
        }
        if (this._heroCardRoot) {
            this._heroCardRoot.setPosition(0, HERO_CARD_Y + Math.sin(t * 1.6) * 5, 0);
        }
        if (this._heroBurst) {
            if (t < 0.75) {
                const k = t / 0.75;
                const s = 0.5 + k * 1.35;
                this._heroBurst.setScale(s, s, 1);
                const op = this._heroBurst.getComponent(UIOpacity);
                if (op) {
                    op.opacity = Math.round((1 - k) * 230);
                }
            } else if (this._heroBurst.active) {
                this._heroBurst.active = false;
            }
        }
        this._drawHeroMotes(t);
    }

    private _drawHeroMotes(t: number): void {
        const g = this._heroMotesG;
        if (!g) {
            return;
        }
        g.clear();
        for (const m of this._heroMotes) {
            const x = m.x + Math.cos(t * m.speed + m.phase * 1.7) * 12;
            const y = m.y + Math.sin(t * m.speed * 1.7 + m.phase) * 16;
            const wave = Math.sin(t * 2.4 + m.phase * 3.1) * 0.5 + 0.5;
            const twinkle = 0.25 + 0.75 * wave * wave;
            const size = m.size * (0.6 + twinkle * 0.8);
            g.fillColor = hex(this._heroTint, Math.round(40 + 150 * twinkle));
            g.moveTo(x, y + size);
            g.lineTo(x + size * 0.52, y);
            g.lineTo(x, y - size);
            g.lineTo(x - size * 0.52, y);
            g.close();
            g.fill();
        }
    }

    private async _bootstrap(): Promise<void> {
        try {
            const [effect, frames, textures] = await Promise.all([
                this._load<EffectAsset>('card-effects/effect/card-css-holo', EffectAsset),
                Promise.all(
                    CARD_FILES.map((name) =>
                        this._load<SpriteFrame>(`card-effects/cards/${name}/spriteFrame`, SpriteFrame)
                    )
                ),
                Promise.all(
                    TEXTURE_FILES.map((name) =>
                        this._load<Texture2D>(`card-effects/textures/${name}/texture`, Texture2D)
                    )
                ),
            ]);

            this._effect = effect;
            this._cardFrames = frames;
            // 关掉动态合图：Shader 里的程序化纹样用 uv0 当 0..1 卡面坐标，
            // 合图后 uv0 会变成图集里的子矩形，导致光纹被压扁/出现大色块。
            frames.forEach((frame) => {
                frame.packable = false;
            });
            TEXTURE_FILES.forEach((name, i) => this._textures.set(name, textures[i]));

            if (this._loading && this._loading.node.isValid) {
                this._loading.node.destroy();
            }
            this._loading = null;

            this._build();
        } catch (err) {
            console.error('[CardCssEffectLab] 初始化失败', err);
            if (this._loading && this._loading.node.isValid) {
                this._loading.string = `加载失败：${(err as Error)?.message ?? err}`;
                this._loading.color = hex('#FF8A80');
            }
        }
    }

    private _load<T extends Asset>(path: string, type: new (...args: any[]) => T): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            (resources.load as any)(path, type, (err: Error | null, asset: T) => {
                if (err || !asset) {
                    reject(err ?? new Error(`资源不存在: ${path}`));
                } else {
                    resolve(asset);
                }
            });
        });
    }

    private _build(): void {
        this._makeBackground();
        this._makeHeader();

        this._pages = [];
        for (let p = 0; p < Math.ceil(EFFECTS.length / PER_PAGE); p++) {
            const page = makeNode(`page-${p}`, this._root, 750, 1200);
            this._pages.push(page);
            const start = p * PER_PAGE;
            const end = Math.min(EFFECTS.length, start + PER_PAGE);
            for (let i = start; i < end; i++) {
                this._makeCard(page, i, i - start);
            }
            page.active = p === 0;
        }

        this._pageLabel = makeLabel(this._root, '', 18, hex('#C9CEE0'), { x: 0, y: -608 }, false);
        this._makeArrow(-250, -608, '‹', () => this._setPage(this._page - 1));
        this._makeArrow(250, -608, '›', () => this._setPage(this._page + 1));
        this._setPage(0);
        this._makeHeroOverlay();
    }

    /**
     * 点击列表卡片后打开的全屏大卡详情页。
     *
     * 结构：压暗背景 → 按卡牌主色绘制的环境光/旋转光芒/呼吸光环 →
     * 500×698 大卡（可拖动倾斜）→ 卡前浮游光点 → 标题与配方信息。
     */
    private _makeHeroOverlay(): void {
        const root = makeNode('hero', this._root, 750, 1334);
        this._heroRoot = root;
        root.active = false;

        const backdrop = makeNode('hero-backdrop', root, 900, 1800);
        const bg = backdrop.addComponent(Graphics);
        bg.fillColor = new Color(3, 4, 7, 248);
        bg.rect(-450, -900, 900, 1800);
        bg.fill();
        backdrop.on(Node.EventType.TOUCH_END, this._closeHero, this);

        const content = makeNode('hero-content', root, 750, 1334);
        this._heroContent = content;

        // 环境光：随卡牌主色重绘的大面积柔光
        const ambient = makeNode('hero-ambient', content, 750, 1334);
        this._heroAmbientG = ambient.addComponent(Graphics);
        ambient.setPosition(0, 0, 0);

        // 卡背后的旋转光芒
        const rays = makeNode('hero-rays', content, 900, 900);
        rays.setPosition(0, HERO_CARD_Y, 0);
        this._heroRays = rays;
        this._heroRaysG = rays.addComponent(Graphics);

        // 呼吸光环
        const halo = makeNode('hero-halo', content, 800, 800);
        halo.setPosition(0, HERO_CARD_Y, 0);
        this._heroHalo = halo;
        this._heroHaloG = halo.addComponent(Graphics);

        // 开卡冲击波：打开时从卡中心扩散并淡出
        const burst = makeNode('hero-burst', content, 800, 800);
        burst.setPosition(0, HERO_CARD_Y, 0);
        this._heroBurst = burst;
        burst.addComponent(Graphics);
        burst.addComponent(UIOpacity);

        this._heroName = makeLabel(content, '', 38, hex('#F6F7FB'), { x: 0, y: 588 });
        this._heroRarity = makeLabel(content, '', 18, hex('#A6ADC0'), { x: 0, y: 541 }, false);
        this._heroInfo = makeLabel(content, '', 15, hex('#7D8499'), { x: 0, y: -348 }, false);

        const cardRoot = makeNode('hero-card', content, HERO_CARD_W, HERO_CARD_H);
        cardRoot.setPosition(0, HERO_CARD_Y, 0);
        this._heroCardRoot = cardRoot;

        const shadow = makeNode('shadow', cardRoot, HERO_CARD_W, HERO_CARD_H);
        shadow.setPosition(0, -12, 0);
        const sg = shadow.addComponent(Graphics);
        sg.fillColor = new Color(0, 0, 0, 96);
        sg.roundRect(
            -HERO_CARD_W / 2 - 4,
            -HERO_CARD_H / 2 - 10,
            HERO_CARD_W + 8,
            HERO_CARD_H + 10,
            40
        );
        sg.fill();
        sg.fillColor = new Color(0, 0, 0, 132);
        sg.roundRect(
            -HERO_CARD_W / 2 + 10,
            -HERO_CARD_H / 2 - 2,
            HERO_CARD_W - 20,
            HERO_CARD_H,
            32
        );
        sg.fill();

        const tilt = makeNode('tilt', cardRoot, HERO_CARD_W, HERO_CARD_H);
        const sprite = tilt.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        sprite.trim = false;
        tilt.getComponent(UITransform)?.setContentSize(HERO_CARD_W, HERO_CARD_H);

        this._heroSprite = sprite;
        this._heroCard = cardRoot.addComponent(CardCssCard);
        this._heroCard.init(tilt, sprite, null, 0.7);

        // 卡前浮游光点（单 Graphics 合批）
        const motes = makeNode('hero-motes', content, 900, 1000);
        motes.setPosition(0, HERO_CARD_Y, 0);
        this._heroMotesG = motes.addComponent(Graphics);
        this._makeHeroMotes();

        makeLabel(
            content,
            '按住卡面拖动查看光效 · 点击背景或 × 关闭',
            15,
            hex('#7D8499'),
            { x: 0, y: -608 },
            false
        );

        const close = makeNode('hero-close', content, 64, 64);
        close.setPosition(318, 596, 0);
        const cg = close.addComponent(Graphics);
        drawRounded(cg, -32, -32, 64, 64, 18, hex('#222633', 235), hex('#4A5168'), 2);
        makeLabel(close, '×', 34, hex('#E7EAF3'), { x: 0, y: 2 });
        close.on(Node.EventType.TOUCH_END, this._closeHero, this);
    }

    private _makeHeroMotes(): void {
        const rnd = (min: number, max: number): number => min + Math.random() * (max - min);
        this._heroMotes = [];
        for (let i = 0; i < 24; i++) {
            this._heroMotes.push({
                x: rnd(-340, 340),
                y: rnd(-340, 340),
                phase: rnd(0, Math.PI * 2),
                speed: rnd(0.25, 0.7),
                size: rnd(2.5, 6),
            });
        }
    }

    private _openHero(index: number): void {
        if (!this._heroRoot || !this._heroSprite || !this._heroCard) {
            return;
        }
        const def = EFFECTS[index];
        const mat = this._makeMaterial(def, index);
        if (mat) {
            // 大卡单独提高一点全息强度，和列表里的小卡拉开差异。
            mat.setProperty('boost', 1.12);
            mat.setProperty('aspect', HERO_CARD_W / HERO_CARD_H);
        }
        const cardIndex = CARD_FOR_EFFECT[index] ?? index;
        this._heroSprite.spriteFrame = this._cardFrames[cardIndex % this._cardFrames.length];
        this._heroSprite.customMaterial = mat;

        const old = this._heroMat;
        this._heroMat = mat;
        if (old && old.isValid) {
            old.destroy();
        }

        this._heroCard.material = mat;
        this._heroCard.phase = index * 0.61;
        this._heroCard.reset();
        this._heroName.string = def.name;
        this._heroRarity.string = def.rarity;
        this._heroInfo.string = `${def.rarity} · 配方 ${def.mode}`;
        this._heroTint = def.tint;
        this._redrawHeroFx();

        this._heroRoot.active = true;
        this._heroActive = true;
        this._heroTime = 0;
        this._playHeroEntrance();
    }

    private _closeHero(): void {
        if (this._heroRoot) {
            this._heroActive = false;
            this._heroRoot.active = false;
        }
    }

    /** 按当前卡牌主色重绘环境光、旋转光芒、光环和冲击波。 */
    private _redrawHeroFx(): void {
        const tint = this._heroTint;

        const ambientG = this._heroAmbientG;
        if (ambientG) {
            ambientG.clear();
            ambientG.fillColor = hex(tint, 34);
            ambientG.circle(0, 350, 420);
            ambientG.fill();
            ambientG.fillColor = hex(tint, 22);
            ambientG.circle(-280, -380, 330);
            ambientG.fill();
            ambientG.fillColor = hex(tint, 20);
            ambientG.circle(310, -160, 250);
            ambientG.fill();
        }

        const raysG = this._heroRaysG;
        if (raysG) {
            raysG.clear();
            const count = 18;
            for (let i = 0; i < count; i++) {
                const a0 = (i / count) * Math.PI * 2;
                const a1 = a0 + ((Math.PI * 2) / count) * 0.42;
                const r = i % 2 === 0 ? 430 : 350;
                raysG.fillColor = hex(tint, i % 2 === 0 ? 42 : 24);
                raysG.moveTo(0, 0);
                raysG.lineTo(Math.cos(a0) * r, Math.sin(a0) * r);
                raysG.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
                raysG.close();
                raysG.fill();
            }
            raysG.fillColor = hex(tint, 28);
            raysG.circle(0, 0, 250);
            raysG.fill();
            raysG.strokeColor = hex(tint, 80);
            raysG.lineWidth = 2;
            raysG.circle(0, 0, 300);
            raysG.stroke();
        }

        const haloG = this._heroHaloG;
        if (haloG) {
            haloG.clear();
            haloG.strokeColor = hex(tint, 85);
            haloG.lineWidth = 2;
            haloG.circle(0, 0, 330);
            haloG.stroke();
            haloG.strokeColor = hex(tint, 42);
            haloG.lineWidth = 6;
            haloG.circle(0, 0, 360);
            haloG.stroke();
        }

        const burstG = this._heroBurst?.getComponent(Graphics);
        if (burstG) {
            burstG.clear();
            burstG.strokeColor = hex(tint, 190);
            burstG.lineWidth = 3;
            burstG.circle(0, 0, 300);
            burstG.stroke();
            burstG.strokeColor = hex(tint, 90);
            burstG.lineWidth = 8;
            burstG.circle(0, 0, 288);
            burstG.stroke();
        }
    }

    /** 打开详情页时：整体淡入，大卡从 0.72 弹到 1，光芒从中心展开。 */
    private _playHeroEntrance(): void {
        const contentOp =
            this._heroContent.getComponent(UIOpacity) ?? this._heroContent.addComponent(UIOpacity);
        Tween.stopAllByTarget(contentOp);
        Tween.stopAllByTarget(this._heroContent);
        Tween.stopAllByTarget(this._heroCardRoot);
        if (this._heroRays) {
            Tween.stopAllByTarget(this._heroRays);
        }

        contentOp.opacity = 0;
        tween(contentOp).to(0.16, { opacity: 255 }, { easing: 'quadOut' }).start();

        this._heroContent.setScale(0.96, 0.96, 1);
        tween(this._heroContent)
            .to(0.34, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
            .start();

        this._heroCardRoot.setScale(0.72, 0.72, 1);
        tween(this._heroCardRoot)
            .to(0.46, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
            .start();

        if (this._heroRays) {
            this._heroRays.setScale(0.45, 0.45, 1);
            tween(this._heroRays)
                .to(0.6, { scale: new Vec3(1, 1, 1) }, { easing: 'quadOut' })
                .start();
        }
        if (this._heroBurst) {
            this._heroBurst.active = true;
            const op = this._heroBurst.getComponent(UIOpacity);
            if (op) {
                op.opacity = 230;
            }
        }
    }

    private _makeBackground(): void {
        const bg = makeNode('bg', this._root, 900, 1800);
        const g = bg.addComponent(Graphics);
        g.fillColor = hex('#14151B');
        g.rect(-450, -900, 900, 1800);
        g.fill();

        g.fillColor = new Color(96, 74, 158, 34);
        g.circle(0, 520, 380);
        g.fill();
        g.fillColor = new Color(40, 132, 122, 26);
        g.circle(-320, -500, 300);
        g.fill();
        g.fillColor = new Color(142, 70, 92, 22);
        g.circle(340, -120, 240);
        g.fill();
    }

    private _makeHeader(): void {
        makeLabel(this._root, '卡牌全息特效测试', 34, hex('#F5F6FA'), { x: 0, y: 596 });
        makeLabel(
            this._root,
            'pokemon-cards-css · 22 种全息配方',
            18,
            hex('#9AA2B8'),
            { x: 0, y: 558 },
            false
        );
        makeLabel(
            this._root,
            '拖动卡片控制光照，松手后恢复自动扫光',
            15,
            hex('#6F778C'),
            { x: 0, y: -646 },
            false
        );
        this._fpsLabel = makeLabel(this._root, 'FPS --', 14, hex('#6F778C'), { x: 300, y: 606 }, false);
    }

    private _makeCard(page: Node, index: number, slot: number): void {
        const def = EFFECTS[index];
        const x = COL_X[slot % COLS];
        const y = ROW_Y[Math.floor(slot / COLS)];

        const cardRoot = makeNode(`card-${index}`, page, CARD_W, CARD_H);
        cardRoot.setPosition(x, y, 0);

        // 静态阴影，不跟随 tiltRoot 旋转。
        const shadow = makeNode('shadow', cardRoot, CARD_W, CARD_H);
        shadow.setPosition(0, -7, 0);
        const sg = shadow.addComponent(Graphics);
        sg.fillColor = new Color(0, 0, 0, 36);
        sg.roundRect(-112, -150, 224, 296, 24);
        sg.fill();
        sg.fillColor = new Color(0, 0, 0, 78);
        sg.roundRect(-104, -144, 208, 285, 19);
        sg.fill();

        const tilt = makeNode('tilt', cardRoot, CARD_W, CARD_H);
        const sprite = tilt.addComponent(Sprite);
        const cardIndex = CARD_FOR_EFFECT[index] ?? index;
        sprite.spriteFrame = this._cardFrames[cardIndex % this._cardFrames.length];
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        sprite.trim = false;
        tilt.getComponent(UITransform)?.setContentSize(CARD_W, CARD_H);

        const material = this._makeMaterial(def, index);
        if (material) {
            sprite.customMaterial = material;
        }

        const card = cardRoot.addComponent(CardCssCard);
        card.init(tilt, sprite, material, index * 0.61);
        card.onTap = () => this._openHero(index);

        makeLabel(page, def.name, 21, hex('#F3F4F8'), { x, y: y - 153 });
        makeLabel(page, def.rarity, 14, hex('#8E95A8'), { x, y: y - 175 }, false);
    }

    private _makeMaterial(def: EffectDef, index: number): Material | null {
        if (!this._effect) {
            return null;
        }
        try {
            const mat = new Material();
            mat.initialize({
                effectAsset: this._effect,
                technique: 0,
                defines: { USE_TEXTURE: true },
            });
            mat.setProperty('mode', def.mode);
            mat.setProperty('cardOpacity', 1.0);
            mat.setProperty('boost', 1.0);
            mat.setProperty('seed', (index * 0.137) % 1);
            mat.setProperty('aspect', CARD_W / CARD_H);
            mat.setProperty('pointer', new Vec2(0.5, 0.5));
            mat.setProperty('background', new Vec2(0.5, 0.5));

            const glitter = this._textures.get('glitter');
            if (glitter) {
                mat.setProperty('glitterTex', glitter);
            }
            const bottom = this._textures.get('cosmos-bottom');
            const middle = this._textures.get('cosmos-middle-trans');
            const top = this._textures.get('cosmos-top-trans');
            if (bottom) {
                mat.setProperty('cosmosBottomTex', bottom);
            }
            if (middle) {
                mat.setProperty('cosmosMiddleTex', middle);
            }
            if (top) {
                mat.setProperty('cosmosTopTex', top);
            }

            if (def.foil) {
                const key = FOIL_FILES[def.foil];
                const tex = this._textures.get(key);
                if (tex) {
                    mat.setProperty('foilTex', tex);
                }
            }
            return mat;
        } catch (err) {
            console.error(`[CardCssEffectLab] ${def.name} 材质创建失败`, err);
            return null;
        }
    }

    private _makeArrow(x: number, y: number, text: string, onClick: () => void): void {
        const node = makeNode(`arrow-${text}`, this._root, 84, 52);
        node.setPosition(x, y, 0);
        const g = node.addComponent(Graphics);
        drawRounded(g, -42, -26, 84, 52, 14, hex('#222633'), hex('#3B4156'), 2);
        makeLabel(node, text, 30, hex('#E7EAF3'), { x: 0, y: 2 });
        node.on(Node.EventType.TOUCH_END, () => onClick());
    }

    private _setPage(page: number): void {
        const count = this._pages.length;
        if (count === 0) {
            return;
        }
        this._page = (page + count) % count;
        this._pages.forEach((p, i) => {
            p.active = i === this._page;
        });
        if (this._pageLabel) {
            this._pageLabel.string = `${this._page + 1} / ${count}`;
        }
    }
}

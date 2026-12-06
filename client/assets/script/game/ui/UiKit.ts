import {
    Color,
    Graphics,
    Label,
    Layers,
    Node,
    UITransform,
    Vec3,
    tween,
    UIOpacity,
} from 'cc';

export type Vec2Like = { x: number; y: number };

export function hex(value: string, alpha = 255): Color {
    const c = new Color();
    Color.fromHEX(c, value);
    c.a = alpha;
    return c;
}

export function makeNode(name: string, parent: Node | null, w = 0, h = 0): Node {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    if (parent) {
        node.parent = parent;
    }
    const transform = node.addComponent(UITransform);
    transform.setContentSize(w, h);
    transform.setAnchorPoint(0.5, 0.5);
    return node;
}

export function makeGraphics(name: string, parent: Node, w = 0, h = 0): Graphics {
    return makeNode(name, parent, w, h).addComponent(Graphics);
}

export function makeLabel(
    parent: Node,
    text: string,
    fontSize: number,
    color: Color,
    position: Vec2Like = { x: 0, y: 0 },
    bold = true
): Label {
    const node = makeNode(`label-${text.slice(0, 8)}`, parent, 0, 0);
    node.setPosition(position.x, position.y, 0);
    const label = node.addComponent(Label);
    label.string = text;
    label.fontSize = fontSize;
    label.lineHeight = Math.round(fontSize * 1.2);
    label.color = color;
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.NONE;
    label.enableWrapText = false;
    label.isBold = bold;
    return label;
}

export function setLabelText(label: Label | null, text: string): void {
    if (label && label.string !== text) {
        label.string = text;
    }
}

export function drawRounded(
    g: Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    fill: Color,
    stroke?: Color,
    lineWidth = 0
): void {
    g.fillColor = fill;
    g.roundRect(x, y, w, h, radius);
    g.fill();
    if (stroke && lineWidth > 0) {
        g.strokeColor = stroke;
        g.lineWidth = lineWidth;
        g.roundRect(x, y, w, h, radius);
        g.stroke();
    }
}

/** 带底部厚度和描边的"糖果按钮"。返回节点（UITransform 尺寸即命中区）。 */
export interface CandyButtonOptions {
    width: number;
    height: number;
    radius?: number;
    baseColor: string;
    depthColor?: string;
    strokeColor?: string;
    label?: string;
    labelColor?: string;
    labelSize?: number;
    onDown?: () => void;
    onUp?: () => void;
    onClick?: () => void;
}

export class CandyButton {
    readonly node: Node;
    readonly label: Label | null;
    readonly face: Node;
    private readonly _opts: CandyButtonOptions;
    private _enabled = true;
    private _pressed = false;

    constructor(parent: Node, position: Vec2Like, opts: CandyButtonOptions) {
        this._opts = opts;
        this.node = makeNode('candy-button', parent, opts.width, opts.height);
        this.node.setPosition(position.x, position.y, 0);

        const depth = opts.depthColor ?? shade(opts.baseColor, -0.18);
        const stroke = opts.strokeColor ?? '#2B2A33';
        const radius = opts.radius ?? Math.min(24, opts.height / 2);

        // 底部厚度
        const depthG = makeGraphics('depth', this.node, opts.width, opts.height);
        drawRounded(
            depthG,
            -opts.width / 2,
            -opts.height / 2 - 6,
            opts.width,
            opts.height,
            radius,
            hex(depth),
            hex(stroke),
            4
        );

        this.face = makeNode('face', this.node, opts.width, opts.height);
        const faceG = this.face.addComponent(Graphics);
        drawRounded(
            faceG,
            -opts.width / 2,
            -opts.height / 2 + 2,
            opts.width,
            opts.height - 2,
            radius,
            hex(opts.baseColor),
            hex(stroke),
            4
        );

        if (opts.label) {
            this.label = makeLabel(
                this.face,
                opts.label,
                opts.labelSize ?? Math.round(opts.height * 0.34),
                hex(opts.labelColor ?? '#FFFFFF'),
                { x: 0, y: 6 }
            );
        } else {
            this.label = null;
        }

        this.node.on(Node.EventType.TOUCH_START, this._onDown, this);
        this.node.on(Node.EventType.TOUCH_END, this._onUp, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this._onCancel, this);
    }

    setEnabled(enabled: boolean): void {
        if (this._enabled === enabled) {
            return;
        }
        this._enabled = enabled;
        const opacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        opacity.opacity = enabled ? 255 : 120;
        if (!enabled) {
            this._pressed = false;
            this.face.setScale(1, 1, 1);
        }
    }

    setLabel(text: string): void {
        setLabelText(this.label, text);
    }

    setVisible(visible: boolean): void {
        this.node.active = visible;
    }

    destroy(): void {
        this.node.destroy();
    }

    private _onDown(): void {
        if (!this._enabled) {
            return;
        }
        this._pressed = true;
        this.face.setScale(0.94, 0.9, 1);
        this._opts.onDown?.();
    }

    private _onUp(): void {
        if (!this._enabled || !this._pressed) {
            return;
        }
        this._pressed = false;
        this.face.setScale(1, 1, 1);
        this._opts.onUp?.();
        this._opts.onClick?.();
    }

    private _onCancel(): void {
        if (!this._pressed) {
            return;
        }
        this._pressed = false;
        this.face.setScale(1, 1, 1);
        this._opts.onUp?.();
    }
}

/** 简单的十六进制颜色明暗调整。 */
export function shade(value: string, amount: number): string {
    const c = hex(value);
    const adjust = (v: number): number => {
        const next = amount >= 0 ? v + (255 - v) * amount : v * (1 + amount);
        return Math.max(0, Math.min(255, Math.round(next)));
    };
    return `#${[adjust(c.r), adjust(c.g), adjust(c.b)]
        .map((v) => {
            const text = v.toString(16);
            return text.length === 1 ? `0${text}` : text;
        })
        .join('')}`;
}

export function fade(node: Node, to: number, duration: number): Promise<void> {
    // 节点可能在 await 期间被父级销毁，销毁后的 Node 再 getComponent 会读 null._components。
    if (!node || !node.isValid) {
        return Promise.resolve();
    }
    const opacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
    return new Promise((resolve) => {
        tween(opacity).to(duration, { opacity: to }).call(() => resolve()).start();
    });
}

export function moveTo(node: Node, x: number, y: number, duration: number, easing: any = 'quadOut'): Promise<void> {
    if (!node || !node.isValid) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        tween(node)
            .to(duration, { position: new Vec3(x, y, 0) }, { easing: easing as any })
            .call(() => resolve())
            .start();
    });
}

export function delay(seconds: number): Promise<void> {
    return new Promise((resolve) => {
        tween({ t: 0 }).delay(seconds).call(() => resolve()).start();
    });
}

export function animateValue(
    duration: number,
    onUpdate: (ratio: number) => void,
    easing: any = 'quadOut'
): Promise<void> {
    return new Promise((resolve) => {
        const target = { ratio: 0 };
        tween(target)
            .to(
                duration,
                { ratio: 1 },
                {
                    easing: easing as any,
                    onUpdate: () => onUpdate(target.ratio),
                }
            )
            .call(() => resolve())
            .start();
    });
}

export function drawStar(
    g: Graphics,
    cx: number,
    cy: number,
    outer: number,
    inner: number,
    points: number,
    rotation = 0
): void {
    for (let i = 0; i < points * 2; i++) {
        const radius = i % 2 === 0 ? outer : inner;
        const angle = rotation + (Math.PI * i) / points - Math.PI / 2;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        if (i === 0) {
            g.moveTo(x, y);
        } else {
            g.lineTo(x, y);
        }
    }
    g.close();
}

export function drawPolygon(g: Graphics, points: number[][]): void {
    points.forEach((p, i) => {
        if (i === 0) {
            g.moveTo(p[0], p[1]);
        } else {
            g.lineTo(p[0], p[1]);
        }
    });
    g.close();
}

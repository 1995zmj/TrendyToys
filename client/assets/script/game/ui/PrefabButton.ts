import { _decorator, Component, Graphics, Label, Node, UIOpacity, UITransform } from 'cc';
import { drawRounded, hex, makeLabel, setLabelText, shade } from './UiKit';

const { ccclass } = _decorator;

export interface PrefabButtonOptions {
    label?: string;
    baseColor?: string;
    depthColor?: string;
    labelColor?: string;
    labelSize?: number;
    radius?: number;
    /** 图标：close 绘制右上角关闭叉 */
    icon?: 'close';
    onClick?: () => void;
    onDown?: () => void;
    onUp?: () => void;
}

/**
 * 预制体按钮组件。
 *
 * 节点结构由 prefab 提供：
 *   button (UITransform + PrefabButton)
 *   ├─ depth (UITransform)
 *   └─ face (UITransform)
 *      └─ label (UITransform + Label)
 *
 * 运行时按节点尺寸绘制糖果按钮，并处理按下缩放/回调。
 */
@ccclass('PrefabButton')
export class PrefabButton extends Component {
    private _opts: PrefabButtonOptions = {};
    private _btnEnabled = true;
    private _pressed = false;
    private _drawn = false;
    private _eventsBound = false;

    private _depth!: Node;
    private _face!: Node;
    private _label!: Label | null;

    onLoad(): void {
        this._ensureNodes();
        // 窗口 onAdded 可能已经先调用过 setup，此时不要重绘，否则会擦掉
        // 窗口叠加绘制的图标（箭头/微信图标等）
        if (!this._drawn) {
            this._draw();
        }
        this._bindEvents();
    }

    onDestroy(): void {
        this.node.off(Node.EventType.TOUCH_START, this._onDown, this);
        this.node.off(Node.EventType.TOUCH_END, this._onUp, this);
        this.node.off(Node.EventType.TOUCH_CANCEL, this._onCancel, this);
    }

    setup(opts: PrefabButtonOptions): void {
        this._opts = { ...this._opts, ...opts };
        this._ensureNodes();
        this._draw();
        this._bindEvents();
        if (opts.label !== undefined && this._label) {
            setLabelText(this._label, opts.label);
        }
    }

    private _bindEvents(): void {
        if (this._eventsBound) {
            return;
        }
        this._eventsBound = true;
        this.node.on(Node.EventType.TOUCH_START, this._onDown, this);
        this.node.on(Node.EventType.TOUCH_END, this._onUp, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this._onCancel, this);
    }

    setEnabled(enabled: boolean): void {
        if (this._btnEnabled === enabled) {
            return;
        }
        this._btnEnabled = enabled;
        const opacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
        opacity.opacity = enabled ? 255 : 120;
        if (!enabled) {
            this._pressed = false;
            this._face.setScale(1, 1, 1);
        }
    }

    setLabel(text: string): void {
        setLabelText(this._label, text);
    }

    setVisible(visible: boolean): void {
        this.node.active = visible;
    }

    /** 按钮正面节点（用于叠加图标等） */
    getFace(): Node {
        return this._face;
    }

    /** 按钮文字节点（用于调整图标偏移） */
    getLabelNode(): Node | null {
        return this._label ? this._label.node : null;
    }

    private _ensureNodes(): void {
        const tf = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
        void tf;

        this._depth = this.node.getChildByName('depth') ?? this._createChild('depth');
        this._face = this.node.getChildByName('face') ?? this._createChild('face');

        let labelNode = this._face.getChildByName('label');
        if (!labelNode) {
            this._label = makeLabel(this._face, '', 28, hex('#FFFFFF'), { x: 0, y: 6 });
        } else {
            this._label = labelNode.getComponent(Label);
            if (!this._label) {
                this._label = labelNode.addComponent(Label);
            }
        }
    }

    private _createChild(name: string): Node {
        const node = new Node(name);
        node.layer = this.node.layer;
        node.addComponent(UITransform);
        node.parent = this.node;
        return node;
    }

    private _draw(): void {
        const tf = this.node.getComponent(UITransform)!;
        const width = tf.width;
        const height = tf.height;
        if (width <= 0 || height <= 0) {
            return;
        }

        const baseColor = this._opts.baseColor ?? '#E8503F';
        const depthColor = this._opts.depthColor ?? shade(baseColor, -0.18);
        const stroke = '#2B2A33';
        const radius = this._opts.radius ?? Math.min(24, height / 2);

        this._depth.setSiblingIndex(0);
        this._face.setSiblingIndex(1);
        const depthTf = this._depth.getComponent(UITransform) ?? this._depth.addComponent(UITransform);
        depthTf.setContentSize(width, height);
        const faceTf = this._face.getComponent(UITransform) ?? this._face.addComponent(UITransform);
        faceTf.setContentSize(width, height);

        const depthG = this._depth.getComponent(Graphics) ?? this._depth.addComponent(Graphics);
        depthG.clear();
        drawRounded(
            depthG,
            -width / 2,
            -height / 2 - 6,
            width,
            height,
            radius,
            hex(depthColor),
            hex(stroke),
            4
        );

        const faceG = this._face.getComponent(Graphics) ?? this._face.addComponent(Graphics);
        faceG.clear();
        drawRounded(
            faceG,
            -width / 2,
            -height / 2 + 2,
            width,
            height - 2,
            radius,
            hex(baseColor),
            hex(stroke),
            4
        );

        if (this._opts.icon === 'close') {
            const half = Math.min(width, height) * 0.16;
            faceG.strokeColor = hex('#2B2A33');
            faceG.lineWidth = Math.max(4, Math.min(width, height) * 0.08);
            faceG.moveTo(-half, -half);
            faceG.lineTo(half, half);
            faceG.stroke();
            faceG.moveTo(half, -half);
            faceG.lineTo(-half, half);
            faceG.stroke();
        }

        if (this._label) {
            const labelColor = this._opts.labelColor ?? '#FFFFFF';
            this._label.color = hex(labelColor);
            if (this._opts.labelSize) {
                this._label.fontSize = this._opts.labelSize;
                this._label.lineHeight = this._opts.labelSize + 2;
            }
            if (this._opts.label !== undefined) {
                setLabelText(this._label, this._opts.label);
            }
        }
        this._drawn = true;
    }

    private _onDown(): void {
        if (!this._btnEnabled) {
            return;
        }
        this._pressed = true;
        this._face.setScale(0.94, 0.9, 1);
        this._opts.onDown?.();
    }

    private _onUp(): void {
        if (!this._btnEnabled || !this._pressed) {
            return;
        }
        this._pressed = false;
        this._face.setScale(1, 1, 1);
        this._opts.onUp?.();
        this._opts.onClick?.();
    }

    private _onCancel(): void {
        if (!this._pressed) {
            return;
        }
        this._pressed = false;
        this._face.setScale(1, 1, 1);
        this._opts.onUp?.();
    }
}

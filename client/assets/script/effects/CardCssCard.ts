import {
    _decorator,
    Component,
    EventTouch,
    Material,
    Node,
    Sprite,
    UITransform,
    Vec2,
    Vec3,
} from 'cc';

const { ccclass } = _decorator;

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

/**
 * 测试场景里的一张卡。
 *
 * - 未触摸：pointer 沿李萨如轨迹自动扫光，卡片轻微呼吸倾斜；
 * - 拖动卡面：pointer 跟手，tiltRoot 做 ±12° 的伪 3D 倾斜；
 * - 松手：弹簧回正，继续自动扫光。
 *
 * 材质 uniform 与 pokemon-cards-css 的 CSS 变量一一对应：
 * pointer = --pointer-x/y，background = --background-x/y。
 */
@ccclass('CardCssCard')
export class CardCssCard extends Component {
    tiltRoot: Node | null = null;
    sprite: Sprite | null = null;
    material: Material | null = null;
    /** 自动扫光相位，按卡片序号错开。 */
    phase = 0;
    autoSpeed = 1;
    /** 轻点（未拖动）时触发，用于打开放大预览。 */
    onTap: (() => void) | null = null;

    private _tf: UITransform | null = null;
    private _time = 0;
    private _dragging = false;
    private _moved = false;
    private _startTime = 0;
    private _startX = 0;
    private _startY = 0;

    private _pointer = new Vec2(0.5, 0.5);
    private _target = new Vec2(0.5, 0.5);
    private _bg = new Vec2(0.5, 0.5);
    private _local = new Vec3();

    private _yaw = 0;
    private _pitch = 0;
    private _yawTarget = 0;
    private _pitchTarget = 0;

    init(tiltRoot: Node, sprite: Sprite, material: Material | null, phase: number): void {
        this.tiltRoot = tiltRoot;
        this.sprite = sprite;
        this.material = material;
        this.phase = phase;
        this._applyUniforms();
    }

    /** 打开放大预览时把姿态和光照复位。 */
    reset(): void {
        this._dragging = false;
        this._moved = false;
        this._pointer.set(0.5, 0.5);
        this._target.set(0.5, 0.5);
        this._yaw = 0;
        this._pitch = 0;
        this._yawTarget = 0;
        this._pitchTarget = 0;
        this._bg.set(0.5, 0.5);
        if (this.tiltRoot) {
            this.tiltRoot.setRotationFromEuler(0, 0, 0);
        }
        this._applyUniforms();
    }

    onEnable(): void {
        this._tf = this.node.getComponent(UITransform);
        this.node.on(Node.EventType.TOUCH_START, this._onTouchStart, this);
        this.node.on(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
        this.node.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
    }

    onDisable(): void {
        this.node.off(Node.EventType.TOUCH_START, this._onTouchStart, this);
        this.node.off(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
        this.node.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
        this.node.off(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
        this._dragging = false;
    }

    update(dt: number): void {
        if (!this._dragging) {
            this._time += dt * this.autoSpeed;
            const t = this._time + this.phase;
            this._target.set(
                0.5 + 0.30 * Math.sin(t * 0.62),
                0.5 + 0.29 * Math.sin(t * 0.47 + 1.7)
            );
            this._yawTarget = Math.sin(t * 0.45) * 3.2;
            this._pitchTarget = Math.cos(t * 0.53) * 2.4;
        } else {
            this._yawTarget = (this._pointer.x - 0.5) * 24;
            this._pitchTarget = -(this._pointer.y - 0.5) * 20;
        }

        const follow = 1 - Math.exp(-dt * (this._dragging ? 16 : 5));
        this._pointer.x += (this._target.x - this._pointer.x) * follow;
        this._pointer.y += (this._target.y - this._pointer.y) * follow;

        const rot = 1 - Math.exp(-dt * 7);
        this._yaw += (this._yawTarget - this._yaw) * rot;
        this._pitch += (this._pitchTarget - this._pitch) * rot;

        if (this.tiltRoot) {
            this.tiltRoot.setRotationFromEuler(this._pitch, this._yaw, 0);
        }

        this._applyUniforms();
    }

    private _applyUniforms(): void {
        if (!this.material) {
            return;
        }
        this._bg.set(
            0.5 + (this._pointer.x - 0.5) * 0.30,
            0.5 + (this._pointer.y - 0.5) * 0.30
        );
        this.material.setProperty('pointer', this._pointer);
        this.material.setProperty('background', this._bg);
    }

    private _onTouchStart(event: EventTouch): void {
        this._dragging = true;
        this._moved = false;
        const ui = event.getUILocation();
        this._startX = ui.x;
        this._startY = ui.y;
        this._startTime = Date.now();
        this._updateFromTouch(event);
        event.propagationStopped = true;
    }

    private _onTouchMove(event: EventTouch): void {
        if (!this._dragging) {
            return;
        }
        const ui = event.getUILocation();
        if (!this._moved && Math.hypot(ui.x - this._startX, ui.y - this._startY) > 10) {
            this._moved = true;
        }
        this._updateFromTouch(event);
        event.propagationStopped = true;
    }

    private _onTouchEnd(event: EventTouch): void {
        const tapped = this._dragging && !this._moved && Date.now() - this._startTime < 450;
        this._dragging = false;
        event.propagationStopped = true;
        if (tapped) {
            this.onTap?.();
        }
    }

    private _updateFromTouch(event: EventTouch): void {
        if (!this._tf) {
            this._tf = this.node.getComponent(UITransform);
        }
        if (!this._tf) {
            return;
        }
        const ui = event.getUILocation();
        this._tf.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0), this._local);
        const nx = clamp(this._local.x / this._tf.width + 0.5, 0, 1);
        const ny = clamp(this._local.y / this._tf.height + 0.5, 0, 1);
        this._target.set(nx, ny);
    }
}

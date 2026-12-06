import { _decorator, Component, EventTouch, Node, UITransform, Vec3 } from 'cc';

const { ccclass } = _decorator;

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

/**
 * 卡片的 2.5D 倾斜。
 *
 * - 手指在卡面拖动 → 目标 yaw/pitch，松手弹簧回正；
 * - 未触摸时做轻微呼吸；
 * - 3.8.8 运行时没有导出 UISkew，伪透视只依赖旋转 + 阴影/高光/视差；
 * - 通过 onTilt 回调把归一化角度交给 CardFx 做视差、阴影、材质 uniform。
 */
@ccclass('CardTilt')
export class CardTilt extends Component {
    /** 真正旋转的节点，默认是自身。命中区仍留在不旋转的父节点上。 */
    tiltRoot: Node | null = null;
    maxYaw = 14;
    maxPitch = 10;
    interactive = true;
    autoIdle = true;

    onTilt:
        | ((yaw: number, pitch: number, yawDeg: number, pitchDeg: number, magnitude: number) => void)
        | null = null;
    /** 按下/松开，用于按需开关全息层。 */
    onTouchState: ((held: boolean) => void) | null = null;
    /** 轻点（未拖动）时触发，用于打开卡详情。 */
    onTap: (() => void) | null = null;

    private _yaw = 0;
    private _pitch = 0;
    private _yawVel = 0;
    private _pitchVel = 0;
    private _targetYaw = 0;
    private _targetPitch = 0;
    private _dragging = false;
    private _time = 0;
    private _tf: UITransform | null = null;
    private _touch = new Vec3();
    private _startX = 0;
    private _startY = 0;
    private _startTime = 0;
    private _moved = false;

    private _displayYaw = 0;
    private _displayPitch = 0;

    get dragging(): boolean {
        return this._dragging;
    }

    get yawNorm(): number {
        return clamp(this._displayYaw / this.maxYaw, -1.2, 1.2);
    }

    get pitchNorm(): number {
        return clamp(this._displayPitch / this.maxPitch, -1.2, 1.2);
    }

    get magnitude(): number {
        return Math.min(1, Math.abs(this.yawNorm) + Math.abs(this.pitchNorm));
    }

    onEnable(): void {
        this._tf = this.node.getComponent(UITransform);
        this.node.on(Node.EventType.TOUCH_START, this._onTouchStart, this);
        this.node.on(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
        this.node.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this._onTouchCancel, this);
    }

    onDisable(): void {
        this.node.off(Node.EventType.TOUCH_START, this._onTouchStart, this);
        this.node.off(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
        this.node.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
        this.node.off(Node.EventType.TOUCH_CANCEL, this._onTouchCancel, this);
    }

    reset(): void {
        this._dragging = false;
        this._targetYaw = 0;
        this._targetPitch = 0;
        this._yaw = 0;
        this._pitch = 0;
        this._yawVel = 0;
        this._pitchVel = 0;
        this._displayYaw = 0;
        this._displayPitch = 0;
        this._applyRotation(0, 0);
        this.onTilt?.(0, 0, 0, 0, 0);
    }

    private _onTouchStart(event: EventTouch): void {
        if (!this.interactive) {
            return;
        }
        this._dragging = true;
        this._moved = false;
        this._startTime = Date.now();
        const ui = event.getUILocation();
        this._startX = ui.x;
        this._startY = ui.y;
        this.onTouchState?.(true);
        this._updateTarget(event);
    }

    private _onTouchMove(event: EventTouch): void {
        if (!this.interactive || !this._dragging) {
            return;
        }
        const ui = event.getUILocation();
        if (!this._moved && Math.hypot(ui.x - this._startX, ui.y - this._startY) > 10) {
            this._moved = true;
        }
        this._updateTarget(event);
    }

    private _onTouchEnd(): void {
        if (!this._dragging) {
            return;
        }
        const tapped = !this._moved && Date.now() - this._startTime < 450;
        this._dragging = false;
        this._targetYaw = 0;
        this._targetPitch = 0;
        this.onTouchState?.(false);
        if (tapped) {
            this.onTap?.();
        }
    }

    private _onTouchCancel(): void {
        if (!this._dragging) {
            return;
        }
        this._dragging = false;
        this._targetYaw = 0;
        this._targetPitch = 0;
        this.onTouchState?.(false);
    }

    private _updateTarget(event: EventTouch): void {
        if (!this._tf) {
            this._tf = this.node.getComponent(UITransform);
        }
        if (!this._tf) {
            return;
        }
        const ui = event.getUILocation();
        this._tf.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0), this._touch);
        const nx = clamp(this._touch.x / (this._tf.width * 0.5), -1, 1);
        const ny = clamp(this._touch.y / (this._tf.height * 0.5), -1, 1);
        this._targetYaw = nx * this.maxYaw;
        this._targetPitch = -ny * this.maxPitch;
    }

    update(dt: number): void {
        this._time += dt;

        // 弹簧：拖动时跟手，松手后回正。
        const stiffness = this._dragging ? 260 : 150;
        const damping = this._dragging ? 28 : 20;
        this._yawVel += ((this._targetYaw - this._yaw) * stiffness - this._yawVel * damping) * dt;
        this._pitchVel += ((this._targetPitch - this._pitch) * stiffness - this._pitchVel * damping) * dt;
        this._yaw += this._yawVel * dt;
        this._pitch += this._pitchVel * dt;

        let yaw = this._yaw;
        let pitch = this._pitch;
        if (this.autoIdle && !this._dragging) {
            yaw += Math.sin(this._time * 1.15) * 1.1;
            pitch += Math.cos(this._time * 1.45) * 0.7;
        }

        this._displayYaw = yaw;
        this._displayPitch = pitch;
        this._applyRotation(pitch, yaw);

        this.onTilt?.(this.yawNorm, this.pitchNorm, yaw, pitch, this.magnitude);
    }

    private _applyRotation(pitch: number, yaw: number): void {
        const root = this.tiltRoot || this.node;
        root.setRotationFromEuler(pitch, yaw, 0);
    }
}

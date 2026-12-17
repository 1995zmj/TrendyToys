import { _decorator, Node, sys, UITransform, Vec3, view } from 'cc';
import { IslandPage } from './IslandPage';

const { ccclass } = _decorator;
export const layouts = ['portrait', 'landscape'];

@ccclass('MoontidePage')
export class MoontidePage extends IslandPage {
    private readonly positions = new Map<Node, Vec3>();

    protected originalPosition(item: Node): Vec3 {
        if (!this.positions.has(item)) this.positions.set(item, item.position.clone());
        return this.positions.get(item)!;
    }

    // 插画覆盖全屏，交互区按安全区等比缩放。超长屏的上下两组按钮分别靠边。
    protected fitLayout(anchor: { portrait: number, landscape: number }) {
        const { width, height } = view.getVisibleSize();
        if (!width || !height) return;
        const area = sys.getSafeAreaRect();
        const safe = area.width > 0 && area.height > 0 && area.xMax <= width + 1 && area.yMax <= height + 1;
        const w = safe ? area.width : width, h = safe ? area.height : height;
        const x = safe ? area.center.x - width / 2 : 0;
        const y = safe ? area.center.y - height / 2 : 0;
        const portrait = h >= w;
        const current = portrait ? 'portrait' : 'landscape';
        for (const layout of layouts) this.part(layout).active = layout === current;
        const page = this.part(current);
        const design = page.getComponent(UITransform)!;
        const scale = Math.min(w / design.width, h / design.height);
        this.node.setPosition(x, y);
        this.node.setScale(scale, scale, 1);
        const screenW = width / scale, screenH = height / scale;
        const dx = (w / scale - design.width) / 2, dy = (h / scale - design.height) / 2;
        const bg = this.part(current + '/Background');
        const cover = Math.max(screenW / design.width, screenH / design.height);
        bg.setScale(cover, cover, 1);
        bg.setPosition(-x / scale, -y / scale - (design.height * cover - screenH) * (0.5 - anchor[current]));
        const fill = (path: string) => {
            const item = this.part(path);
            item.getComponent(UITransform)!.setContentSize(screenW, screenH);
            item.setPosition(-x / scale, -y / scale);
        };
        fill(current + '/Restore');
        return { current, portrait, design, dx, dy, screenW, centerX: -x / scale, fill };
    }

    protected showArt(hidden: boolean): void {
        for (const layout of layouts) {
            this.part(layout + '/HUD').active = !hidden;
            this.part(layout + '/Restore').active = hidden;
        }
    }
}

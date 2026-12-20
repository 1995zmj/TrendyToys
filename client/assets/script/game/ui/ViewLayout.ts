import { Node, UITransform, Vec3, view } from 'cc';
import { DeviceUtil } from 'db://oops-framework/core/utils/DeviceUtil';
import { AdaptiveLayout } from './AdaptiveLayout';

const positions = new WeakMap<Node, Vec3>();

/** 每次适配都从预制体坐标出发，避免反复旋屏时累加偏移。 */
export function originalPosition(node: Node): Vec3 {
    let position = positions.get(node);
    if (!position) {
        position = node.position.clone();
        positions.set(node, position);
    }
    return position;
}

export function readViewport() {
    const { width, height } = view.getVisibleSize();
    if (!width || !height) return;
    const area = DeviceUtil.getSafeAreaRect();
    // 旋屏中安全区可能仍是上一个方向的尺寸。
    const valid = area.width > 0 && area.height > 0 && area.xMin >= -1 && area.yMin >= -1
        && area.xMax <= width + 1 && area.yMax <= height + 1;
    const safeWidth = valid ? area.width : width;
    const safeHeight = valid ? area.height : height;
    const x = valid ? area.center.x - width / 2 : 0;
    const y = valid ? area.center.y - height / 2 : 0;
    return { width, height, safeWidth, safeHeight, x, y, portrait: safeHeight >= safeWidth };
}

/** 根节点适配安全区，背景、遮罩等仍可在根节点坐标系内覆盖整个画布。 */
export function fitRoot(root: Node, viewport: NonNullable<ReturnType<typeof readViewport>>,
    design: { width: number, height: number }) {
    const { width, height, safeWidth, safeHeight, x, y } = viewport;
    const scale = Math.min(safeWidth / design.width, safeHeight / design.height);
    root.setPosition(x, y);
    root.setScale(scale, scale, 1);
    const screenW = width / scale, screenH = height / scale;
    const centerX = -x / scale, centerY = -y / scale;
    const dx = (safeWidth / scale - design.width) / 2;
    const dy = (safeHeight / scale - design.height) / 2;
    const fill = (node: Node) => {
        node.getComponent(UITransform)!.setContentSize(screenW, screenH);
        node.setPosition(centerX, centerY);
    };
    return { dx, dy, screenW, screenH, centerX, centerY, fill };
}

/** 旋屏更新设计坐标后，再计算安全区与长屏偏移。 */
export function applyLayout(page: Node, portrait: boolean): Node {
    const layout = page.getComponent(AdaptiveLayout);
    if (!layout) throw new Error('缺少自适应布局组件 ' + page.name);
    layout.apply(portrait, positions);
    return page;
}

interface PageLayout {
    layout: Node;
    background: Node;
    restore?: Node;
}

/** 插画按指定的纵向焦点裁切，默认居中。 */
export function fitPage(root: Node, ui: PageLayout, anchor = { portrait: 0.5, landscape: 0.5 }) {
    const viewport = readViewport();
    if (!viewport) return;
    const { portrait } = viewport;
    const page = applyLayout(ui.layout, portrait);
    const design = page.getComponent(UITransform)!;
    const frame = fitRoot(root, viewport, design);
    const { screenW, screenH, centerX, centerY } = frame;
    const bg = ui.background;
    const cover = Math.max(screenW / design.width, screenH / design.height);
    bg.setScale(cover, cover, 1);
    const focus = portrait ? anchor.portrait : anchor.landscape;
    bg.setPosition(centerX, centerY - (design.height * cover - screenH) * (0.5 - focus));
    if (ui.restore) frame.fill(ui.restore);
    return { portrait, design, ...frame };
}

export function setArtMode(ui: { hud: Node; restore: Node }, viewing: boolean): void {
    ui.hud.active = !viewing;
    ui.restore.active = viewing;
}

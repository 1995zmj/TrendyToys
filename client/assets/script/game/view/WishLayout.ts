import { Node, UITransform } from 'cc';
import type { WishSkin } from '../WishState';
import type { WishBinding } from '../bindings/WishBinding';
import type { WishBookBinding } from '../bindings/WishBookBinding';
import type { WishResultBinding } from '../bindings/WishResultBinding';
import { hex } from '../ui/UiKit';
import { applyLayout, originalPosition, readViewport } from '../ui/ViewLayout';

interface WishLayout {
    homeLayout: Node;
    ui: WishBinding;
    book: WishBookBinding;
    results: WishResultBinding;
    skin: WishSkin;
    inBook: boolean;
    viewing: boolean;
    showingResult: boolean;
    revealing?: boolean;
    overlay?: { resize(w: number, h: number, x: number, y: number, safeW: number, safeH: number): void };
}

interface Viewport {
    tall: boolean;
    w: number;
    h: number;
    x: number;
    y: number;
}

/** 祈愿、图鉴和结算页在同一个大厅坐标系中取景。 */
export function fitWishLayout(layout: WishLayout): void {
    const { ui, book, skin, inBook, viewing, overlay } = layout;
    const root = ui.node, actor = ui.actor.node;
    const viewport = readViewport();
    if (!viewport || !root.parent) return;
    const { width, height, safeWidth, safeHeight, portrait: tall } = viewport;
    // 旋屏回调可能先于大厅。按同一安全区计算大厅最终缩放，不读取上一帧的变换。
    const base = applyLayout(layout.homeLayout, tall).getComponent(UITransform)!;
    const d = applyLayout(ui.layout, tall).getComponent(UITransform)!;
    const ratio = base.width / d.width;
    root.setScale(ratio, ratio, 1);
    const scale = Math.min(safeWidth / base.width, safeHeight / base.height) * ratio;
    const w = width / scale, h = height / scale;
    const x = -viewport.x / scale, y = -viewport.y / scale;
    root.getComponent(UITransform)!.setContentSize(w + 2 * Math.abs(x), h + 2 * Math.abs(y));
    const art = ui.background;
    const cover = Math.max(w / art.width, h / art.height);
    art.node.setScale(cover, cover, 1);
    art.node.setPosition(x + (tall ? (art.width * cover - w) * 0.19 : 0), y);
    fitPanels(layout, { tall, w, h, x, y });

    const dx = Math.max(0, (safeWidth / scale - d.width) / 2);
    const dy = Math.max(0, (safeHeight / scale - d.height) / 2);
    overlay?.resize(w, h, x, y, d.width + dx * 2, d.height + dy * 2);
    const move = (item: Node, offsetX: number, offsetY: number) => {
        const home = originalPosition(item);
        item.setPosition(home.x + offsetX, home.y + offsetY);
    };
    move(ui.back, -dx, dy);
    move(ui.wallet, dx, dy);
    move(ui.eye, dx, dy);
    // 长屏将抽取按钮靠近底部，保留角色、图鉴和说明文字之间的间距。
    for (const button of [ui.single, ui.ten, ui.bonus.node]) move(button, 0, -dy);
    move(ui.rates, 0, -dy * .6);
    move(ui.bookButton, 0, -dy * .6);
    move(book.gachaButton, 0, -dy * .45);
    move(book.action, !tall && skin.scene ? -86 : 0, 0);

    // 待机包围框用于全身欣赏，半身按眼睛定位，避免武器、过场特效拉远镜头。
    const { bounds, face } = skin;
    const full = viewing;
    const s = full ? Math.min((d.width - 42) / bounds.width, (h - 44 - 2 * Math.abs(y)) / bounds.height)
        : tall ? 1.24 : inBook ? 1.12 : 1.19;
    const center = full || tall ? 0 : inBook ? -309 : 202;
    const eyeY = d.height / 2 + dy * .6 - (tall ? 248 : 188);
    const actorX = center - (full ? bounds.centerX : face.x) * s;
    const actorY = full ? -bounds.centerY * s : eyeY - face.y * s;
    actor.setPosition(actorX, actorY);
    actor.setScale(s, s, 1);
    const hitY = (tall ? 270 : 0) + dy * .6;
    ui.interact.setPosition(center, hitY);
    ui.loading.node.setPosition(center, hitY);
}

function fitPanels(layout: WishLayout, { tall, w, h, x, y }: Viewport): void {
    const { ui, results, inBook, viewing, showingResult } = layout;
    const { restore, top, side, foot, backdrop } = ui;
    const { shade } = results;
    ui.hud.active = !viewing && !showingResult;
    restore.node.active = viewing;
    results.panel.active = showingResult && !layout.revealing;
    restore.setContentSize(w, h);
    restore.node.setPosition(x, y);
    shade.setContentSize(tall ? h * .86 : w * .77, tall ? w : h);
    shade.node.setPosition(x - (tall ? 0 : w * .115), y - (tall ? h * .07 : 0));
    top.height = w;
    top.node.setPosition(x, y + h / 2 - 83);
    side.node.active = !tall;
    side.node.angle = inBook ? 180 : 0;
    const sideSize = inBook ? 0.76 : 0.66;
    side.setContentSize(w * sideSize, h);
    side.node.setPosition(x + (inBook ? 1 : -1) * w * (1 - sideSize) / 2, y);
    const band = tall ? h * (inBook ? 0.76 : 0.68) : h * 0.43;
    foot.setContentSize(band, w);
    foot.node.setPosition(x, y - (h - band) / 2);
    ui.footImage.color = hex('#03102a');
    // 竖屏下文字直接叠在立绘上，加深档案区，保留上方角色原色。
    backdrop.node.active = tall;
    if (tall) {
        const depth = h * (inBook ? .78 : .7);
        backdrop.setContentSize(depth, w);
        backdrop.node.setPosition(x, y - (h - depth) / 2);
    }
}

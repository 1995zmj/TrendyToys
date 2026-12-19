import { Node, Sprite, sys, UITransform, Vec3, view } from 'cc';
import type { WishSkin } from '../WishState';
import { hex } from '../ui/UiKit';
import { layouts } from './MoontidePage';

interface WishLayout {
    root: Node;
    actor: Node;
    part(path: string): Node;
    originalPosition(item: Node): Vec3;
    skin: WishSkin;
    book: boolean;
    viewing: boolean;
    showingResult: boolean;
    scene?: { resize(w: number, h: number, x: number, y: number, safeW: number, safeH: number): void };
}

interface Viewport {
    dir: string;
    w: number;
    h: number;
    x: number;
    y: number;
}

/** 祈愿、图鉴和结算页在同一个大厅坐标系中取景。 */
export function fitWishLayout(layout: WishLayout): void {
    const { root, actor, part, originalPosition, skin, book, viewing, scene } = layout;
    const { width, height } = view.getVisibleSize();
    const parent = root.parent!;
    if (!width || !height || !parent.scale.x) return;
    // 大厅已经按安全区等比缩放，横屏设计是 1920，子页采用 1280。
    const tall = parent.getChildByName('portrait')!.active;
    const dir = tall ? 'portrait' : 'landscape';
    const d = part(dir).getComponent(UITransform)!;
    const base = parent.getChildByName(dir)!.getComponent(UITransform)!;
    const ratio = base.width / d.width;
    root.setScale(ratio, ratio, 1);
    const scale = parent.scale.x * ratio;
    const w = width / scale, h = height / scale;
    const x = -parent.position.x / scale, y = -parent.position.y / scale;
    root.getComponent(UITransform)!.setContentSize(w + 2 * Math.abs(x), h + 2 * Math.abs(y));
    const bg = part('Background');
    const art = bg.getComponent(UITransform)!;
    const cover = Math.max(w / art.width, h / art.height);
    bg.setScale(cover, cover, 1);
    bg.setPosition(x + (tall ? (art.width * cover - w) * 0.19 : 0), y);
    for (const name of layouts) part(name).active = name === dir;
    fitPanels(layout, { dir, w, h, x, y });

    const safe = sys.getSafeAreaRect();
    const dx = Math.max(0, (Math.min(width, safe.width) / scale - d.width) / 2);
    const dy = Math.max(0, (Math.min(height, safe.height) / scale - d.height) / 2);
    scene?.resize(w, h, x, y, d.width + dx * 2, d.height + dy * 2);
    const hud = dir + '/HUD';
    const move = (path: string, offsetX: number, offsetY: number) => {
        const item = part(hud + '/' + path);
        const home = originalPosition(item);
        item.setPosition(home.x + offsetX, home.y + offsetY);
    };
    move('back', -dx, dy);
    move('gem', dx, dy);
    move('eye', dx, dy);
    // 长屏将抽取按钮靠近底部，保留角色、图鉴和说明文字之间的间距。
    for (const key of ['single', 'ten', 'bonus', 'rates', 'book']) {
        move('gacha/' + key, 0, -dy * (key === 'rates' || key === 'book' ? .6 : 1));
    }
    move('book/gacha', 0, -dy * .45);

    // 待机包围框用于全身欣赏，半身按眼睛定位，避免武器、过场特效拉远镜头。
    const { bounds, face } = skin;
    const full = viewing;
    const s = full ? Math.min((d.width - 42) / bounds.width, (h - 44 - 2 * Math.abs(y)) / bounds.height)
        : tall ? 1.24 : book ? 1.12 : 1.19;
    const center = full || tall ? 0 : book ? -309 : 202;
    const eyeY = d.height / 2 + dy * .6 - (tall ? 248 : 188);
    const actorX = center - (full ? bounds.centerX : face.x) * s;
    const actorY = full ? -bounds.centerY * s : eyeY - face.y * s;
    actor.setPosition(actorX, actorY);
    actor.setScale(s, s, 1);
    const hitY = (tall ? 270 : 0) + dy * .6;
    part('Interact').setPosition(center, hitY);
    part('Loading').setPosition(center, hitY);
}

function fitPanels(layout: WishLayout, { dir, w, h, x, y }: Viewport): void {
    const { part, book, viewing, showingResult } = layout;
    const tall = dir === 'portrait';
    const hud = dir + '/HUD';
    part(hud).active = !viewing && !showingResult;
    part(dir + '/Restore').active = viewing;
    part(dir + '/Results').active = showingResult;
    const restore = part(dir + '/Restore');
    restore.getComponent(UITransform)!.setContentSize(w, h);
    restore.setPosition(x, y);
    const shade = part(dir + '/Results/shade');
    shade.getComponent(UITransform)!.setContentSize(tall ? h * .86 : w * .77, tall ? w : h);
    shade.setPosition(x - (tall ? 0 : w * .115), y - (tall ? h * .07 : 0));
    const top = part(hud + '/top');
    top.getComponent(UITransform)!.height = w;
    top.setPosition(x, y + h / 2 - 83);
    const side = part(hud + '/side');
    side.active = !tall;
    side.angle = book ? 180 : 0;
    const sideSize = book ? 0.76 : 0.66;
    side.getComponent(UITransform)!.setContentSize(w * sideSize, h);
    side.setPosition(x + (book ? 1 : -1) * w * (1 - sideSize) / 2, y);
    const foot = part(hud + '/foot');
    const band = tall ? h * (book ? 0.76 : 0.68) : h * 0.43;
    foot.getComponent(UITransform)!.setContentSize(band, w);
    foot.setPosition(x, y - (h - band) / 2);
    foot.getComponent(Sprite)!.color = hex('#03102a');
    // 竖屏下文字直接叠在立绘上，加深档案区，保留上方角色原色。
    const backdrop = part(hud + '/backdrop');
    backdrop.active = tall;
    if (tall) {
        const depth = h * (book ? .78 : .7);
        backdrop.getComponent(UITransform)!.setContentSize(depth, w);
        backdrop.setPosition(x, y - (h - depth) / 2);
    }
}

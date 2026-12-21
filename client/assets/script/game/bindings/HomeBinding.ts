// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node, Sprite, UITransform } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('HomeBinding')
export class HomeBinding extends Component {
    @property(Node) layout: Node = null!;
    @property(Node) background: Node = null!;
    @property(Node) hud: Node = null!;
    @property(Node) restore: Node = null!;
    @property(Node) workshop: Node = null!;
    @property(Node) vignette: Node = null!;
    @property(UITransform) footer: UITransform = null!;
    @property(Node) moreMenu: Node = null!;
    readonly buttonIds = [
        "profile", "energy", "coin", "gem", "bell", "mail",
        "settings", "menu", "notice", "home", "friends", "guild",
        "calendar", "chat", "heart", "order", "pass", "gift",
        "eye", "character", "promo", "promo-page-0", "promo-page-1", "promo-page-2",
        "gacha", "doll", "bag", "pack", "book", "task",
        "trophy", "event", "shop", "workshop", "chat", "heart",
        "doll", "trophy", "event", "book",
    ] as const;
    @property([Node]) buttons: Node[] = [];
    @property(Label) playerName: Label = null!;
    @property(Label) accountType: Label = null!;
    @property(Label) points: Label = null!;
    @property([Node]) guestProgress: Node[] = [];
    @property(Label) notice: Label = null!;
    @property(Label) clock: Label = null!;
    @property(Label) energy: Label = null!;
    @property(Node) energyLimit: Node = null!;
    @property(Label) coin: Label = null!;
    @property(Label) gem: Label = null!;
    @property(Label) packs: Label = null!;
    @property(Node) packBadge: Node = null!;
    @property([Node]) badges: Node[] = [];
    @property([Node]) bannerArt: Node[] = [];
    @property([Sprite]) bannerMarks: Sprite[] = [];
    @property([UITransform]) bannerSizes: UITransform[] = [];
    @property(Label) bannerTag: Label = null!;
    @property(Label) bannerTitle: Label = null!;
    @property(Label) bannerSubtitle: Label = null!;
}

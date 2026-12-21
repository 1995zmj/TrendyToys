// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node, Sprite } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('ExchangeBinding')
export class ExchangeBinding extends Component {
    @property(Node) layout: Node = null!;
    @property(Node) shade: Node = null!;
    @property(Node) closeBtn: Node = null!;
    @property(Label) balance: Label = null!;
    @property(Label) summary: Label = null!;
    @property(Node) refresh: Node = null!;
    @property(Label) refreshText: Label = null!;
    @property(Node) list: Node = null!;
    @property(Node) empty: Node = null!;
    @property(Label) note: Label = null!;
    @property([Node]) offers: Node[] = [];
    @property([Label]) itemNames: Label[] = [];
    @property([Label]) quantities: Label[] = [];
    @property([Label]) prices: Label[] = [];
    @property([Label]) states: Label[] = [];
    @property([Sprite]) itemIcons: Sprite[] = [];
    @property([Sprite]) halos: Sprite[] = [];
    readonly itemIds = [
        "gift", "energy", "coin", "gem", "cards", "packs",
        "toys",
    ] as const;
    @property([Sprite]) iconSources: Sprite[] = [];
    @property(Node) pager: Node = null!;
    @property(Node) previous: Node = null!;
    @property(Node) next: Node = null!;
    @property(Label) pageNumber: Label = null!;
    @property(Node) detail: Node = null!;
    @property(Sprite) detailIcon: Sprite = null!;
    @property(Sprite) detailHalo: Sprite = null!;
    @property(Label) detailName: Label = null!;
    @property(Label) detailQuantity: Label = null!;
    @property(Label) detailPrice: Label = null!;
    @property(Label) detailState: Label = null!;
    @property(Node) viewport: Node = null!;
    @property(Label) description: Label = null!;
    @property(Node) scrollHint: Node = null!;
    @property(Node) back: Node = null!;
    @property(Node) previousPrize: Node = null!;
    @property(Node) nextPrize: Node = null!;
}

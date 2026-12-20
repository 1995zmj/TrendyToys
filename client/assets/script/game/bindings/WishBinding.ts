// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node, Sprite, UITransform, sp } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('WishBinding')
export class WishBinding extends Component {
    @property(Node) layout: Node = null!;
    @property(UITransform) background: UITransform = null!;
    @property(sp.Skeleton) actor: sp.Skeleton = null!;
    @property(Label) loading: Label = null!;
    @property(Node) interact: Node = null!;
    @property(UITransform) restore: UITransform = null!;
    @property(Node) hud: Node = null!;
    @property(UITransform) top: UITransform = null!;
    @property(UITransform) side: UITransform = null!;
    @property(UITransform) foot: UITransform = null!;
    @property(Sprite) footImage: Sprite = null!;
    @property(UITransform) backdrop: UITransform = null!;
    @property(Node) back: Node = null!;
    @property(Label) caption: Label = null!;
    @property(Node) eye: Node = null!;
    @property(Node) wallet: Node = null!;
    @property(Node) gemIcon: Node = null!;
    @property(Label) gemValue: Label = null!;
    @property(Label) otherValue: Label = null!;
    @property(Node) gacha: Node = null!;
    @property(Node) bookButton: Node = null!;
    @property(Node) rates: Node = null!;
    @property(Node) poolPrev: Node = null!;
    @property(Node) poolNext: Node = null!;
    @property(Node) single: Node = null!;
    @property(Node) ten: Node = null!;
    @property(Label) singleCost: Label = null!;
    @property(Label) tenCost: Label = null!;
    @property(Label) series: Label = null!;
    @property(Label) poolTitle: Label = null!;
    @property(Label) subtitle: Label = null!;
    @property(Label) period: Label = null!;
    @property(Label) bonus: Label = null!;
    @property(Node) outfit: Node = null!;
    @property([Node]) outfitArrows: Node[] = [];
    @property([Label]) outfitSymbols: Label[] = [];
    @property(Label) featuredName: Label = null!;
    @property(Label) featuredTitle: Label = null!;
    @property(Label) featuredStory: Label = null!;
    @property([Sprite]) accents: Sprite[] = [];
}

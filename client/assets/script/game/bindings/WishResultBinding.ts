// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node, Sprite, UITransform } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('WishResultBinding')
export class WishResultBinding extends Component {
    @property(Node) panel: Node = null!;
    @property(UITransform) shade: UITransform = null!;
    @property(Node) reward: Node = null!;
    @property(Node) prev: Node = null!;
    @property(Node) next: Node = null!;
    @property(Node) done: Node = null!;
    @property(Node) bookButton: Node = null!;
    @property(Label) characterName: Label = null!;
    @property(Label) skinName: Label = null!;
    @property(Label) count: Label = null!;
    @property(Label) status: Label = null!;
    @property(Label) index: Label = null!;
    @property([Label]) symbols: Label[] = [];
    @property([Sprite]) accents: Sprite[] = [];
}

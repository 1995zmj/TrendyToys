// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node, Sprite } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('WishBookBinding')
export class WishBookBinding extends Component {
    @property(Node) panel: Node = null!;
    @property(Node) gachaButton: Node = null!;
    @property(Node) action: Node = null!;
    @property(Node) sceneButton: Node = null!;
    @property(Label) sceneText: Label = null!;
    @property(Node) avatar: Node = null!;
    @property([Node]) avatarArrows: Node[] = [];
    @property([Label]) avatarSymbols: Label[] = [];
    @property(Node) outfit: Node = null!;
    @property([Node]) outfitArrows: Node[] = [];
    @property([Label]) outfitSymbols: Label[] = [];
    @property(Label) progress: Label = null!;
    @property(Label) profileName: Label = null!;
    @property(Label) profileTitle: Label = null!;
    @property(Label) story: Label = null!;
    @property(Label) count: Label = null!;
    @property(Label) skinName: Label = null!;
    @property(Label) skinIndex: Label = null!;
    @property([Sprite]) accents: Sprite[] = [];
}

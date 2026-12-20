// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node, UITransform } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('HotUpdateBinding')
export class HotUpdateBinding extends Component {
    @property(Node) layout: Node = null!;
    @property(Node) background: Node = null!;
    @property(Node) glow: Node = null!;
    @property(Node) shade: Node = null!;
    @property(Node) promptShade: Node = null!;
    @property(Label) version: Label = null!;
    @property(Node) brand: Node = null!;
    @property(Node) download: Node = null!;
    @property(Label) status: Label = null!;
    @property(Label) percent: Label = null!;
    @property(Label) hint: Label = null!;
    @property(UITransform) track: UITransform = null!;
    @property(Node) fill: Node = null!;
    @property(Node) pin: Node = null!;
    @property(Node) confirm: Node = null!;
    @property(Label) confirmDesc: Label = null!;
    @property(Node) updateBtn: Node = null!;
    @property(Node) retry: Node = null!;
    @property(Label) retryTitle: Label = null!;
    @property(Label) retryText: Label = null!;
    @property(Label) retryDesc: Label = null!;
    @property(Node) retryBtn: Node = null!;
}

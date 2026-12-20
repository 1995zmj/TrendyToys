// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node, Sprite } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('LoginBinding')
export class LoginBinding extends Component {
    @property(Node) layout: Node = null!;
    @property(Node) background: Node = null!;
    @property(Node) hud: Node = null!;
    @property(Node) restore: Node = null!;
    @property(Node) brand: Node = null!;
    @property(Node) eye: Node = null!;
    @property(Label) versionText: Label = null!;
    @property(Label) note: Label = null!;
    @property(Node) platformButton: Node = null!;
    @property(Label) platformText: Label = null!;
    @property(Node) guestButton: Node = null!;
    @property(Label) guestText: Label = null!;
    @property(Sprite) guestBase: Sprite = null!;
    @property([Node]) guestIcons: Node[] = [];
}

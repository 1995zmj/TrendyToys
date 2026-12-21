// 自动生成，请修改 tools/bindings 下的字段清单并运行 npm run ui:bindings。
import { _decorator, Component, Label, Node } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('PointsBinding')
export class PointsBinding extends Component {
    @property(Node) layout: Node = null!;
    @property(Node) shade: Node = null!;
    @property(Node) closeBtn: Node = null!;
    @property(Label) balance: Label = null!;
    @property(Node) openExchange: Node = null!;
    @property(Node) refresh: Node = null!;
    @property(Label) refreshText: Label = null!;
    @property(Label) status: Label = null!;
    @property(Node) records: Node = null!;
    @property(Node) empty: Node = null!;
    @property(Label) message: Label = null!;
    @property([Node]) entries: Node[] = [];
    @property([Node]) credits: Node[] = [];
    @property([Node]) debits: Node[] = [];
    @property([Label]) descriptions: Label[] = [];
    @property([Node]) detailButtons: Node[] = [];
    @property([Label]) times: Label[] = [];
    @property([Label]) changes: Label[] = [];
    @property(Node) pager: Node = null!;
    @property(Node) previous: Node = null!;
    @property(Node) next: Node = null!;
    @property(Label) pageNumber: Label = null!;
    @property(Node) detail: Node = null!;
    @property(Node) back: Node = null!;
    @property(Label) detailTitle: Label = null!;
    @property(Node) detailCredit: Node = null!;
    @property(Node) detailDebit: Node = null!;
    @property(Label) detailTime: Label = null!;
    @property(Label) detailChange: Label = null!;
    @property(Label) detailBalance: Label = null!;
    @property(Label) detailId: Label = null!;
    @property(Node) viewport: Node = null!;
    @property(Label) fullReason: Label = null!;
    @property(Node) scrollHint: Node = null!;
}

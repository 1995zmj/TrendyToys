import { JsonUtil } from "db://oops-framework/core/utils/JsonUtil";

export class TableWishPool {
    static TableName: string = "WishPool";

    private data: any;

    init(id: string) {
        var table = JsonUtil.get(TableWishPool.TableName);
        this.data = table[id];
        this.id = id;
    }

    /** 奖池编号【KEY】 */
    id: string = null!;

    /** 奖池名称 */
    get name(): string {
        return this.data.name;
    }
    /** 启用 */
    get enabled(): number {
        return this.data.enabled;
    }
    /** 消耗资源 */
    get costId(): string {
        return this.data.costId;
    }
    /** 每抽用量 */
    get unitCost(): number {
        return this.data.unitCost;
    }
    /** 开始时间（北京时间） */
    get startAt(): string {
        return this.data.startAt;
    }
    /** 结束时间（北京时间） */
    get endAt(): string {
        return this.data.endAt;
    }
    /** 保底抽数（0 关闭） */
    get pityCount(): number {
        return this.data.pityCount;
    }
    /** 保底最低星级 */
    get pityStars(): number {
        return this.data.pityStars;
    }
}

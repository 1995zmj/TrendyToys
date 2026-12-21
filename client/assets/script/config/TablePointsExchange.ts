import { JsonUtil } from "db://oops-framework/core/utils/JsonUtil";

export class TablePointsExchange {
    static TableName: string = "PointsExchange";

    private data: any;

    init(id: number) {
        var table = JsonUtil.get(TablePointsExchange.TableName);
        this.data = table[id];
        this.id = id;
    }

    /** 顺序【KEY】 */
    id: number = 0;

    /** 物品编号 */
    get itemId(): string {
        return this.data.itemId;
    }
    /** 展示名称 */
    get name(): string {
        return this.data.name;
    }
    /** 每份数量 */
    get quantity(): number {
        return this.data.quantity;
    }
    /** 所需积分 */
    get points(): number {
        return this.data.points;
    }
    /** 显示（1是 0否） */
    get enabled(): number {
        return this.data.enabled;
    }
    /** 奖品介绍 */
    get description(): string {
        return this.data.description;
    }
}

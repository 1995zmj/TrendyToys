import { JsonUtil } from "db://oops-framework/core/utils/JsonUtil";

export class TableWishReward {
    static TableName: string = "WishReward";

    private data: any;

    init(poolId: string, skinId: string) {
        var table = JsonUtil.get(TableWishReward.TableName);
        this.data = table[poolId][skinId];
        this.poolId = poolId;
        this.skinId = skinId;
    }

    /** 奖池编号【KEY】 */
    poolId: string = null!;
    /** 皮肤编号【KEY】 */
    skinId: string = null!;

    /** 抽取权重 */
    get weight(): number {
        return this.data.weight;
    }
}


export class TableCards {
    static TableName: string = "Cards";

    private data: any;

    init(id: string, table: any) {
        this.data = table[id];
        this.id = id;
    }

    /** 编号【KEY】 */
    id: string = "";

    /** 卡牌名称 */
    get name(): string {
        return this.data.name;
    }
    /** 稀有度 */
    get rarity(): string {
        return this.data.rarity;
    }
    /** 卡面资源 */
    get art(): string {
        return this.data.art;
    }
    /** 排序 */
    get sortOrder(): number {
        return this.data.sortOrder;
    }
    /** 是否上架 */
    get enabled(): number {
        return this.data.enabled;
    }
    /** 图鉴套 */
    get setId(): string {
        return this.data.setId;
    }
}
    
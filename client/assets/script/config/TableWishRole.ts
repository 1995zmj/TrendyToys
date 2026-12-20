import { JsonUtil } from "db://oops-framework/core/utils/JsonUtil";

export class TableWishRole {
    static TableName: string = "WishRole";

    private data: any;

    init(id: string) {
        var table = JsonUtil.get(TableWishRole.TableName);
        this.data = table[id];
        this.id = id;
    }

    /** 角色编号【KEY】 */
    id: string = null!;

    /** 角色名 */
    get name(): string {
        return this.data.name;
    }
    /** 称号 */
    get title(): string {
        return this.data.title;
    }
    /** 简介 */
    get story(): string {
        return this.data.story;
    }
}

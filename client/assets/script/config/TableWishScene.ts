import { JsonUtil } from "db://oops-framework/core/utils/JsonUtil";

export class TableWishScene {
    static TableName: string = "WishScene";

    private data: any;

    init(id: string) {
        var table = JsonUtil.get(TableWishScene.TableName);
        this.data = table[id];
        this.id = id;
    }

    /** 资源编号【KEY】 */
    id: string = null!;

    /** 启用 */
    get enabled(): number {
        return this.data.enabled;
    }
    /** 循环动作或时间轴 */
    get clip(): string {
        return this.data.clip;
    }
    /** 背景文件 */
    get background(): string {
        return this.data.background;
    }
    /** 镜头中心 X */
    get cx(): number {
        return this.data.cx;
    }
    /** 镜头中心 Y */
    get cy(): number {
        return this.data.cy;
    }
    /** 可见高度 */
    get height(): number {
        return this.data.height;
    }
    /** 背景倍率 */
    get zoom(): number {
        return this.data.zoom;
    }
}

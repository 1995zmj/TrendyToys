import { JsonUtil } from "db://oops-framework/core/utils/JsonUtil";

export class TableWishSkin {
    static TableName: string = "WishSkin";

    private data: any;

    init(id: string) {
        var table = JsonUtil.get(TableWishSkin.TableName);
        this.data = table[id];
        this.id = id;
    }

    /** 资源编号【KEY】 */
    id: string = null!;

    /** 皮肤名 */
    get name(): string {
        return this.data.name;
    }
    /** 启用 */
    get enabled(): number {
        return this.data.enabled;
    }
    /** 星级（1 至 5） */
    get stars(): number {
        return this.data.stars;
    }
    /** 主题色 */
    get color(): string {
        return this.data.color;
    }
    /** 骨骼皮肤 */
    get skin(): string {
        return this.data.skin;
    }
    /** 待机动作 */
    get idle(): string {
        return this.data.idle;
    }
    /** 互动动作 */
    get motion(): string {
        return this.data.motion;
    }
    /** 面部 X */
    get faceX(): number {
        return this.data.faceX;
    }
    /** 面部 Y */
    get faceY(): number {
        return this.data.faceY;
    }
    /** 立绘宽 */
    get width(): number {
        return this.data.width;
    }
    /** 立绘高 */
    get height(): number {
        return this.data.height;
    }
    /** 中心 X */
    get centerX(): number {
        return this.data.centerX;
    }
    /** 中心 Y */
    get centerY(): number {
        return this.data.centerY;
    }
}

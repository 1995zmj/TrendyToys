import { JsonUtil } from '../../../../extensions/oops-plugin-framework/assets/core/utils/JsonUtil';
import { TableCards } from '../../config/TableCards';

/**
 * 卡牌配置表运行时入口。
 * Excel 源表：config/tables/Cards.xlsx
 * 生成 JSON：assets/bundle/game/config/game/Cards.json（走 game 热更包）
 */
export class CardTable {
    private static _rows = new Map<string, TableCards>();

    /** 从 game 包 config/game/Cards.json 加载整张表。 */
    static async load(): Promise<void> {
        this._rows.clear();
        let json: any = null;
        try {
            json = await JsonUtil.load(TableCards.TableName);
        } catch (err) {
            console.warn('[CardTable] Cards.json 加载失败，卡牌表为空', err);
            return;
        }
        if (!json) {
            console.warn('[CardTable] Cards.json 未加载，卡牌表为空');
            return;
        }
        for (const id of Object.keys(json)) {
            const row = new TableCards();
            row.init(id, json);
            this._rows.set(id, row);
        }
    }

    /** 重新加载（热更或服务端下发新版本后调用）。 */
    static reload(): Promise<void> {
        JsonUtil.release(TableCards.TableName);
        return this.load();
    }

    static get(id: string): TableCards | undefined {
        return this._rows.get(id);
    }

    /** 按配置的排序值升序返回全部卡牌。 */
    static all(): TableCards[] {
        return Array.from(this._rows.values()).sort((a, b) => a.sortOrder - b.sortOrder);
    }

    /** 某一套图鉴的全部卡牌。 */
    static ofSet(setId: string): TableCards[] {
        return this.all().filter((card) => card.setId === setId);
    }

    /** 当前上架、可参与图鉴的卡牌；传 setId 时只返回该套。 */
    static enabled(setId?: string): TableCards[] {
        const rows = this.all().filter((card) => card.enabled === 1);
        return setId ? rows.filter((card) => card.setId === setId) : rows;
    }

    /** 图鉴总数（上架卡牌数）。 */
    static get total(): number {
        return this.enabled().length;
    }

    /** 指定套的图鉴总数。 */
    static totalOf(setId: string): number {
        return this.enabled(setId).length;
    }
}

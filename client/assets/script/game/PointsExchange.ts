import type { TablePointsExchange } from '../config/TablePointsExchange';

type ExchangeRow = Omit<TablePointsExchange, 'id' | 'init'>;
export type PointsExchangeItem = Omit<ExchangeRow, 'enabled'>;

/** Oops 将主键写成 JSON 键。导表时还可用完整物品目录检查引用。 */
export function buildPointsExchange(rows: Record<string, ExchangeRow>,
    catalog?: Record<string, { enabled?: number }>): PointsExchangeItem[] {
    if (!rows || typeof rows !== 'object' || Array.isArray(rows)) throw Error('PointsExchange 表格式无效');
    const items: PointsExchangeItem[] = [];
    for (const [id, row] of Object.entries(rows).sort(([a], [b]) => Number(a) - Number(b))) {
        const label = 'PointsExchange ' + id;
        if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw Error(label + ' 编号须为正整数');
        if (row?.enabled !== 0 && row?.enabled !== 1) throw Error(label + ' 启用值须为 0 或 1');
        const { itemId, name, quantity, points, description = '' } = row;
        if (typeof itemId !== 'string' || !itemId.trim()) throw Error(label + ' 缺少物品编号');
        if (catalog && (!Object.prototype.hasOwnProperty.call(catalog, itemId) || catalog[itemId].enabled === 0)) {
            throw Error(label + ' 物品不存在或未启用 ' + itemId);
        }
        if (typeof name !== 'string' || !name.trim()) throw Error(label + ' 缺少展示名称');
        if (typeof description !== 'string') throw Error(label + ' 奖品介绍须为文本');
        // 和账号库存、积分余额的无符号 32 位范围一致。
        if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 0xffffffff) {
            throw Error(label + ' 数量须为不超过 4294967295 的正整数');
        }
        if (!Number.isInteger(points) || points <= 0 || points > 0xffffffff) {
            throw Error(label + ' 积分须为不超过 4294967295 的正整数');
        }
        if (row.enabled) items.push({ itemId, name: name.trim(), quantity, points, description: description.trim() });
    }
    return items;
}

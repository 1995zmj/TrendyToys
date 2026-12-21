import { oops } from 'db://oops-framework/core/Oops';
import { JsonUtil } from 'db://oops-framework/core/utils/JsonUtil';
import { TablePointsExchange } from '../config/TablePointsExchange';
import { TableWishRole } from '../config/TableWishRole';
import { TableWishSkin } from '../config/TableWishSkin';
import { TableWishScene } from '../config/TableWishScene';
import { TableWishPool } from '../config/TableWishPool';
import { TableWishReward } from '../config/TableWishReward';
import { buildPointsExchange, type PointsExchangeItem } from './PointsExchange';
import { buildRoster } from './wish/WishRoster';
import type { WishTables } from './WishState';

const tables = [TableWishRole, TableWishSkin, TableWishScene, TableWishPool, TableWishReward];

/** JsonUtil 按表名缓存，换包只释放当前游戏持有的表。 */
export function clearGameTables(): void {
    for (const table of tables) JsonUtil.release(table.TableName);
    JsonUtil.release(TablePointsExchange.TableName);
}

/** 顺序加载，避免失败回退后上一个包的请求仍在写入缓存。 */
export async function loadGameTables(): Promise<void> {
    for (const table of tables) {
        const rows = await JsonUtil.load(table.TableName);
        if (!rows || typeof rows !== 'object' || Array.isArray(rows) ||
            (table !== TableWishScene && !Object.keys(rows).length)) {
            throw new Error(`游戏配表缺失或无效: config/game/${table.TableName}`);
        }
    }

    // 旧版 game 包没有兑换清单，不向它请求不存在的资源。
    const name = TablePointsExchange.TableName;
    if (oops.res.getBundle(oops.res.defaultBundleName)?.getInfoWithPath('config/game/' + name)) {
        await JsonUtil.load(name);
    }
}

export function pointsExchange(): PointsExchangeItem[] {
    const rows = JsonUtil.get(TablePointsExchange.TableName);
    if (rows == null) return [];
    try {
        return buildPointsExchange(rows);
    } catch (error) {
        console.warn('[PointsExchange] 兑换清单无效', error);
        return [];
    }
}

export function wishTables(): WishTables {
    const read = (table: { TableName: string }) => {
        const rows = JsonUtil.get(table.TableName);
        if (!rows) throw new Error('图鉴配表未加载 ' + table.TableName);
        return rows;
    };
    return {
        roster: buildRoster(read(TableWishRole), read(TableWishSkin), read(TableWishScene)),
        pools: read(TableWishPool),
        rewards: read(TableWishReward),
    };
}

import type { SafeStorage } from '../../SafeStorage';
import type { WishState } from '../WishState';
import type { ServerDraw, WishApi, WishRequest } from './WishApi';
import { WishApiError } from './WishApi';

type Inventory = Readonly<Record<string, number>>;
type Storage = Pick<SafeStorage, 'read' | 'set' | 'remove'>;

function pendingError(): WishApiError {
    return new WishApiError('WISH_PENDING', '上次祈愿尚未确认', true);
}

function sameOrder(a: WishRequest, b?: WishRequest): boolean {
    return b !== undefined && a.request_key === b.request_key && a.pool_id === b.pool_id
        && a.pool_version === b.pool_version && a.count === b.count;
}

/** 一个玩家会话只允许一笔未确认订单。仅保存请求，不缓存令牌或自行结算。 */
export class AccountWish {
    private readonly key: string;
    private active?: Promise<unknown>;
    private refreshing?: Promise<void>;
    private closed = false;
    private pending?: WishRequest;
    private snapshot?: Inventory;
    private points?: number;
    private pointsRevision = 0;

    constructor(
        private readonly api: Pick<WishApi, 'pools' | 'history' | 'draw' | 'inventory'>,
        private readonly storage: Storage,
        playerId: string,
        private readonly saveInventory: (inventory: Inventory | undefined, balance?: number) => void,
        private readonly guid: () => string,
    ) {
        this.key = 'trendytoys.wish.pending.v1.' + playerId;
    }

    get inventory(): Inventory | undefined { return this.snapshot; }
    get balance(): number | undefined { return this.points; }
    get disposed(): boolean { return this.closed; }
    get unresolved(): Readonly<WishRequest> | undefined { return this.pending; }

    dispose(): void { this.closed = true; }

    /** 明细返回最新积分，早先发起的背包请求仍可更新物品。 */
    updateBalance(balance: number): void {
        if (this.closed) return;
        this.pointsRevision++;
        this.points = balance;
        this.saveInventory(undefined, balance);
    }

    private checkSession(): void {
        if (this.closed) throw new WishApiError('SESSION_CLOSED', '已退出当前账号', false);
    }

    private async run<T>(work: () => Promise<T>): Promise<T> {
        this.checkSession();
        if (this.active) throw new WishApiError('WISH_BUSY', '祈愿正在处理中', false);
        // 祈愿优先，较早发起的背包查询不能覆盖结算结果。
        this.refreshing = undefined;
        const operation = work();
        this.active = operation;
        try {
            return await operation;
        } finally {
            this.active = undefined;
        }
    }

    /** 回前台和打开背包共用一次查询，已返回大厅的祈愿先完成结算。 */
    async refreshInventory(): Promise<void> {
        const revision = this.pointsRevision;
        if (this.active) await this.active.catch(() => undefined);
        this.checkSession();
        if (this.active || revision !== this.pointsRevision) return;
        if (!this.refreshing) {
            const request = this.api.inventory().then(({ inventory, balance }) => {
                if (this.closed || this.refreshing !== request) return;
                this.replaceInventory(inventory, revision === this.pointsRevision ? balance : undefined);
            }).finally(() => {
                if (this.refreshing === request) this.refreshing = undefined;
            });
            this.refreshing = request;
        }
        return this.refreshing;
    }

    private readPending(): WishRequest | undefined {
        const stored = this.storage.read(this.key);
        if (stored.status === 'missing') return undefined;
        if (stored.status === 'unavailable') {
            throw new WishApiError('WISH_STORAGE', '无法读取上次祈愿记录，请检查本机存储后再试', false);
        }
        const order = stored.status === 'found' ? stored.value as Partial<WishRequest> | null : null;
        if (!order || typeof order.request_key !== 'string' || !/^wish-[a-f0-9-]{36}$/.test(order.request_key)
            || typeof order.pool_id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(order.pool_id)
            || typeof order.pool_version !== 'string' || !/^[a-f0-9]{64}$/.test(order.pool_version)
            || (order.count !== 1 && order.count !== 10)) {
            throw new WishApiError('WISH_DAMAGED', '本机祈愿记录损坏，请刷新后核对最近一笔订单。', false);
        }
        // 只允许重发约定的四个字段。
        return { pool_id: order.pool_id, pool_version: order.pool_version,
            count: order.count, request_key: order.request_key };
    }

    /** 玩家核对最近一单后才清理损坏的本机记录。临时不可读或已被其他窗口修复时保留。 */
    clearDamagedRecord(): void {
        if (this.closed) return;
        try {
            this.readPending();
        } catch (error) {
            if (error instanceof WishApiError && error.code === 'WISH_DAMAGED') {
                this.storage.remove(this.key);
                this.pending = undefined;
            }
        }
    }

    private finish(): void {
        // 另一窗口若已覆盖了记录，不能删除它的新订单。
        try {
            if (this.pending && sameOrder(this.pending, this.readPending())) this.storage.remove(this.key);
        } catch {
            // 结算已经确认。保留本机记录，下次恢复时仍可按原编号核对。
        }
        this.pending = undefined;
    }

    private apply(state: WishState, inventory: Inventory, poolId?: string, misses?: number): void {
        this.checkSession();
        if (poolId && misses !== undefined) state.setAccountPity(poolId, misses);
        this.replaceInventory(inventory);
    }

    private replaceInventory(inventory: Inventory, balance?: number): void {
        this.snapshot = inventory;
        if (balance !== undefined) this.points = balance;
        this.saveInventory(inventory, balance);
    }

    private async lookup(state: WishState, request: WishRequest, expired = false): Promise<ServerDraw> {
        const history = await this.api.history(request.pool_id, request.request_key);
        this.apply(state, history.inventory, request.pool_id, history.pity_after);
        const order = history.items.find(row => sameOrder(request, row));
        if (!order) {
            // 仅在服务端已停止接受原版本且确认没有此订单时，解除本机的待确认状态。
            if (expired && !history.items.length) {
                this.finish();
                throw new WishApiError('WISH_POOL_CHANGED', '原奖池已下架或改版，未查到该笔祈愿。请刷新奖池。', false);
            }
            if (!state.openPools.some(pool => pool.id === request.pool_id && pool.version === request.pool_version)) {
                throw new WishApiError('WISH_RESOURCES', '请更新客户端后再核对原奖池。', true);
            }
            throw pendingError();
        }
        this.finish();
        return order;
    }

    /** 打开页面、切池或重新登录后，用当前库存和整池最新进度覆盖展示值。 */
    sync(state: WishState, select?: string): Promise<ServerDraw | undefined> {
        return this.run(async () => {
            try {
                this.pending = this.readPending();
            } catch (error) {
                if (!(error instanceof WishApiError) || error.code !== 'WISH_DAMAGED') throw error;
                const history = await this.api.history();
                this.apply(state, history.inventory);
                const last = history.items[0];
                const detail = last ? `最近一次祈愿为 ${new Date(last.created_at).toLocaleString()} 的 ${last.count} 抽。`
                    : '暂未查到可核对的祈愿记录。';
                throw new WishApiError('WISH_REVIEW', detail + '\n确认无误后可清理本机损坏记录，不会重新扣费。', false);
            }
            const pools = await this.api.pools();
            this.checkSession();
            state.setAccountPools(pools);
            if (this.pending) {
                const request = this.pending;
                state.selectPool(request.pool_id);
                const expired = !pools.some(p => p.pool_id === request.pool_id && p.pool_version === request.pool_version);
                return this.lookup(state, request, expired);
            }
            if (select) state.selectPool(select);
            const id = state.pool?.id;
            const history = await this.api.history(id);
            this.apply(state, history.inventory, id, history.pity_after);
            return undefined;
        });
    }

    draw(state: WishState, count: 1 | 10, expectedId: string): Promise<ServerDraw> {
        return this.run(async () => {
            const pool = state.pool;
            if (!pool?.version || pool.id !== expectedId) {
                throw new WishApiError('WISH_POOL_CHANGED', '奖池已更新，请刷新后确认', false);
            }
            this.pending = this.readPending();
            if (this.pending) return this.lookup(state, this.pending);
            const order = { pool_id: pool.id, pool_version: pool.version, count, request_key: 'wish-' + this.guid() };
            if (!this.storage.set(this.key, order) || !sameOrder(order, this.readPending())) {
                throw new WishApiError('WISH_STORAGE', '无法保存祈愿请求，本次未扣费，请检查本机存储', false);
            }
            this.pending = order;
            return this.submit(state, order, false);
        });
    }

    /** 仅由玩家明确点击「重试原单」调用。已完成的请求由服务端重放，绝不换编号。 */
    retry(state: WishState): Promise<ServerDraw> {
        return this.run(async () => {
            const request = this.readPending();
            if (!request || !sameOrder(request, this.pending)
                || state.pool?.id !== request.pool_id || state.pool.version !== request.pool_version) {
                throw new WishApiError('WISH_REFRESH', '订单状态已更新，请重新同步', false);
            }
            return this.submit(state, request, true);
        });
    }

    private async submit(state: WishState, request: WishRequest, retry: boolean): Promise<ServerDraw> {
        let response;
        try {
            response = await this.api.draw(request);
        } catch (error) {
            this.checkSession();
            // 网络异常不代表扣费失败。先查原单，查不到也不能自动发起另一笔。
            if (!(error instanceof WishApiError) || error.uncertain) return this.lookup(state, request);
            // 重试若未通过身份验证，服务端还没有检查原单。
            if (!retry || !['UNAUTHENTICATED', 'GUEST_ALREADY_BOUND', 'PLAYER_BLOCKED'].includes(error.code)) {
                this.finish();
            }
            throw error;
        }
        this.checkSession();
        if (retry) {
            // 重放返回原单的进度。另一设备可能已经继续抽取，必须重新读整池的最新进度。
            let latest;
            try {
                latest = await this.api.history(request.pool_id);
            } catch {
                // 原单已确认。刷新失败仍展示奖励，下一次进入奖池时再同步。
                this.checkSession();
            }
            if (latest) this.apply(state, latest.inventory, request.pool_id, latest.pity_after);
            else {
                this.apply(state, response.inventory);
                state.setAccountPools([]);
            }
        } else {
            this.apply(state, response.inventory, request.pool_id, response.result.pity_after);
        }
        this.finish();
        return response.result;
    }
}

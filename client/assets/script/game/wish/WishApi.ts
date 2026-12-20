import { readInventory } from '../AuthService';
import type { PlayerSession } from '../AuthService';
import type { ApiEnvelope, GameApi } from '../GameApi';
import { PlatformHttpError } from '../../platform/PlatformTypes';

export interface ServerReward {
    id: string;
    stars: number;
    weight: number;
    probability: number;
    pity_probability: number;
}

export interface ServerPool {
    pool_id: string;
    pool_version: string;
    name: string;
    cost_id: string;
    unit_cost: number;
    counts: (1 | 10)[];
    start_at: string | null;
    end_at: string | null;
    pity_count: number;
    pity_stars: number | null;
    rewards: ServerReward[];
}

export interface WishRequest {
    pool_id: string;
    pool_version: string;
    request_key: string;
    count: 1 | 10;
}

export interface ServerDraw extends WishRequest {
    operation_id: string;
    player_id: string;
    created_at: string;
    cost_id: string;
    cost: number;
    cost_before: number;
    cost_after: number;
    gem_before: number;
    gem_after: number;
    rewards: string[];
    new_skin_ids: string[];
    pity_before: number;
    pity_after: number;
    pity_draws: number[];
}

type Inventory = Readonly<Record<string, number>>;
export interface WishHistory { inventory: Inventory; pity_after: number; items: ServerDraw[] }
export interface WishResponse { inventory: Inventory; result: ServerDraw }

export class WishApiError extends Error {
    constructor(readonly code: string, message: string, readonly uncertain: boolean) {
        super(message);
        this.name = 'WishApiError';
    }
}

const messages: Record<string, string> = {
    UNAUTHENTICATED: '登录已失效，请重新登录',
    GUEST_ALREADY_BOUND: '游客账号已绑定，请使用已绑定的平台重新登录',
    PLAYER_BLOCKED: '账号已被限制登录',
    NOT_FOUND: '祈愿服务暂未开放',
    WISH_POOL_NOT_FOUND: '奖池已下架，请刷新',
    WISH_POOL_CLOSED: '奖池未开放，请刷新',
    WISH_POOL_CHANGED: '奖池已更新，请重新查看概率',
    WISH_CATALOG_UNAVAILABLE: '祈愿物品暂不可用，请稍后重试',
    INSUFFICIENT_GEMS: '星钻不足',
    INSUFFICIENT_ASSET: '可用资源不足',
    INVENTORY_CHANGED: '库存已变更，请刷新',
    INVENTORY_LIMIT: '资源持有数量已达上限',
    REQUEST_KEY_REUSED: '请求编号已使用，请核对祈愿记录',
    INVALID_REQUEST: '祈愿请求无效，请重试',
};

function check(valid: unknown): asserts valid {
    if (!valid) throw new WishApiError('INVALID_RESPONSE', '祈愿服务返回数据异常，请稍后重试', true);
}

async function send<T>(call: () => Promise<ApiEnvelope<T> | null>): Promise<T> {
    let json: ApiEnvelope<T> | null;
    try {
        json = await call();
    } catch (error) {
        if (error instanceof PlatformHttpError && error.code === 'UNSUPPORTED') {
            throw new WishApiError('UNSUPPORTED', '当前环境不支持祈愿服务', false);
        }
        throw new WishApiError('NETWORK_ERROR', '网络连接失败，请稍后重试', true);
    }
    const status = json?.statusCode ?? 200;
    const raw = json?.error?.code;
    const code = typeof raw === 'string' && /^[A-Z][A-Z0-9_]*$/.test(raw) ? raw : undefined;
    if (status === 401) {
        throw new WishApiError(code || 'UNAUTHENTICATED', messages[code || 'UNAUTHENTICATED'] || messages.UNAUTHENTICATED, false);
    }
    if (json?.ok === false && code) {
        // 服务端在扣费前检查物品目录。这个 503 明确表示本次祈愿被拒绝。
        const catalogRejected = status === 503 && code === 'WISH_CATALOG_UNAVAILABLE';
        const uncertain = status === 0 || status === 408 || (status >= 500 && !catalogRejected) || code === 'INTERNAL_ERROR';
        throw new WishApiError(code, messages[code] || '祈愿服务暂不可用，请稍后重试', uncertain);
    }
    check(status >= 200 && status < 300 && json?.ok === true && !json.error && json.data != null);
    return json.data;
}

const poolId = (s: string) => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(s);
const version = (s: string) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const requestKey = (s: string) => typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s);
const skinId = (s: string) => typeof s === 'string' && /^char\d{6}$/.test(s);
const costId = (s: string) => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,54}$/.test(s)
    && !skinId(s) && s !== 'points' && s !== 'prototype' && !(s in Object.prototype);
const integer = (n: number, min = 0, max = 0xffffffff) => Number.isInteger(n) && n >= min && n <= max;
const misses = (n: number) => integer(n, 0, 999999);
const odds = (n: number, expected: number) => typeof n === 'number' && n >= 0 && n <= 1
    && (expected === 0 ? n === 0 : Math.abs(n / expected - 1) < 1e-9);

function inventory(value: Inventory): Inventory {
    const items = readInventory(value);
    // 登录兼容旧存档时可忽略无效项，正式结算必须保留完整快照。
    check(items && Object.keys(value).every(id => (costId(id) || skinId(id)) && items[id] !== undefined));
    return items;
}

function validTime(value: string | null): boolean {
    if (value === null) return true;
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) return false;
    const iso = value.replace(' ', 'T');
    const date = Date.parse(iso + 'Z');
    return Number.isFinite(date) && new Date(date).toISOString().slice(0, 19) === iso;
}

function checkPool(pool: ServerPool): void {
    check(poolId(pool?.pool_id) && version(pool.pool_version) && typeof pool.name === 'string' && pool.name.trim());
    check(costId(pool.cost_id) && integer(pool.unit_cost, 1, 429496729));
    check(Array.isArray(pool.counts) && pool.counts.length === 2 && pool.counts[0] === 1 && pool.counts[1] === 10);
    check(validTime(pool.start_at) && validTime(pool.end_at)
        && (!pool.start_at || !pool.end_at || pool.start_at < pool.end_at));
    const { pity_count, pity_stars, rewards } = pool;
    check(integer(pity_count, 0, 1000000) && (pity_stars === null ? !pity_count : integer(pity_stars, 1, 5)));
    check(Array.isArray(rewards) && rewards.length);
    const ids = new Set<string>();
    let total = 0, guaranteed = 0;
    const qualifies = (r: ServerReward) => pity_count > 0 && pity_stars !== null && r.stars >= pity_stars;
    for (const r of rewards) {
        check(skinId(r?.id) && !ids.has(r.id) && integer(r.stars, 1, 5) && Number.isFinite(r.weight) && r.weight > 0);
        ids.add(r.id);
        total += r.weight;
        if (qualifies(r)) guaranteed += r.weight;
    }
    check(Number.isFinite(total) && (!pity_count || guaranteed > 0));
    for (const r of rewards) {
        check(odds(r.probability, r.weight / total));
        check(odds(r.pity_probability, qualifies(r) ? r.weight / guaranteed : 0));
    }
}

function checkDraw(row: ServerDraw, playerId: string, id?: string, key?: string): void {
    check(row && row.player_id === playerId && poolId(row.pool_id) && (id === undefined || row.pool_id === id));
    check(version(row.pool_version));
    check(requestKey(row.request_key) && (key === undefined || key === row.request_key));
    check(typeof row.operation_id === 'string' && row.operation_id.trim()
        && typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at)));
    const { count, rewards, new_skin_ids, pity_draws } = row;
    check((count === 1 || count === 10) && Array.isArray(rewards) && rewards.length === count && rewards.every(skinId));
    check(Array.isArray(new_skin_ids) && new Set(new_skin_ids).size === new_skin_ids.length
        && new_skin_ids.every(s => rewards.includes(s)));
    check(costId(row.cost_id) && integer(row.cost, 1) && integer(row.cost / count, 1, 429496729)
        && integer(row.cost_before) && integer(row.cost_after) && row.cost_before - row.cost_after === row.cost);
    check(integer(row.gem_before) && integer(row.gem_after) && (row.cost_id === 'gem'
        ? row.gem_before === row.cost_before && row.gem_after === row.cost_after : row.gem_before === row.gem_after));
    check(misses(row.pity_before) && misses(row.pity_after) && Array.isArray(pity_draws)
        && pity_draws.every((i, n) => integer(i, 1, count) && (!n || i > pity_draws[n - 1])));
    const last = pity_draws[pity_draws.length - 1];
    // 命中过至少一次就会重置，末尾连续未命中数必须小于本单抽数。
    check(last ? row.pity_after <= count - last : row.pity_after < count || row.pity_after === row.pity_before + count);
}

export class WishApi {
    constructor(
        private readonly api: Pick<GameApi, 'get' | 'post'>,
        private readonly session: Pick<PlayerSession, 'playerId' | 'token'>
    ) {}

    async pools(): Promise<ServerPool[]> {
        const { items } = await send(() => this.api.get<{ items: ServerPool[] }>('/v1/wish/pools'));
        check(Array.isArray(items));
        for (const pool of items) checkPool(pool);
        check(new Set(items.map(p => p.pool_id)).size === items.length);
        return items;
    }

    async history(poolId?: string, requestKey?: string): Promise<WishHistory> {
        const path = '/v1/wish/history?' + (poolId === undefined ? '' : 'pool_id=' + encodeURIComponent(poolId) + '&')
            + 'limit=1'
            + (requestKey === undefined ? '' : '&request_key=' + encodeURIComponent(requestKey));
        const data = await send(() => this.api.get<WishHistory>(path, { token: this.session.token }));
        const pity_after = poolId === undefined ? 0 : data.pity_after;
        check(misses(pity_after) && Array.isArray(data.items) && data.items.length <= 1);
        // 跨池查询仅用于刷新库存，升级前的旧单没有池编号。
        const first = data.items[0];
        const legacy = poolId === undefined && first?.player_id === this.session.playerId && first.pool_id === undefined;
        const items = legacy ? [] : data.items;
        for (const row of items) checkDraw(row, this.session.playerId, poolId, requestKey);
        if (poolId !== undefined && requestKey === undefined) check(pity_after === (first?.pity_after ?? 0));
        return { items, pity_after, inventory: inventory(data.inventory) };
    }

    async draw(request: WishRequest): Promise<WishResponse> {
        const data = await send(() => this.api.post<WishResponse>('/v1/wish/draw', request, { token: this.session.token }));
        const row = data.result;
        checkDraw(row, this.session.playerId, request.pool_id, request.request_key);
        check(row.pool_version === request.pool_version && row.count === request.count);
        // 幂等重放返回原订单和当前库存，两者的余额可能不同。
        return { result: row, inventory: inventory(data.inventory) };
    }
}

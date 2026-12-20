import type { TableWishPool } from '../config/TableWishPool';
import type { TableWishReward } from '../config/TableWishReward';
import type { ServerPool } from './wish/WishApi';

export interface WishSkin {
    id: string;
    name: string;
    color: string;
    avatar: string;
    /** Spine 局部坐标中的面部中心，Y 轴向上。 */
    face: { x: number; y: number };
    stars: number;
    skeleton: string;
    /** 有 preview 时为过场骨骼名，否则为独立时间轴场景名。 */
    scene?: string;
    preview?: { clip: string; background: string; cx: number; cy: number; height: number; zoom: number };
    skin: string;
    idle: string;
    motion?: string;
    bounds: { width: number; height: number; centerX: number; centerY: number };
}

export interface WishCharacter {
    id: string;
    name: string;
    avatar: string;
    title: string;
    story: string;
    skins: WishSkin[];
}

export interface WishReward {
    character: WishCharacter;
    skin: WishSkin;
}

export const costNames = {
    energy: '体力', coin: '金币', gem: '星钻', packs: '卡包', toys: '玩偶', cards: '卡片',
} as const;
type CostId = keyof typeof costNames;
type Wallet = Partial<Record<CostId, number>>;
type OptionalFields = 'startAt' | 'endAt' | 'pityStars';
type PoolRow = Omit<TableWishPool, 'id' | 'init' | OptionalFields> & Partial<Pick<TableWishPool, OptionalFields>>;

export interface WishTables {
    roster: WishCharacter[];
    pools: Record<string, PoolRow>;
    rewards: Record<string, Record<string, Pick<TableWishReward, 'weight'>>>;
}

interface Odds { percent: string; pityPercent?: string }
export interface WishRate extends WishReward, Odds { weight: number }
export interface WishPool extends Omit<PoolRow, 'costId'> {
    id: string;
    version?: string;
    costId: CostId;
    costName: string;
    startMs: number;
    endMs: number;
    weightScale: number;
    rates: WishRate[];
    starRates: (Odds & { stars: number })[];
    guaranteed: WishRate[];
}

function beijingTime(value: string | undefined, fallback: number, id: string): number {
    if (value === undefined || value === '') return fallback;
    if (typeof value === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) {
        const iso = value.replace(' ', 'T');
        const time = Date.parse(iso + '+08:00');
        if (Number.isFinite(time) && new Date(time + 8 * 3600000).toISOString().slice(0, 19) === iso) return time;
    }
    throw Error('奖池时间格式无效 ' + id + ' ' + value);
}

function percent(weight: number, total = 1): string {
    if (!weight) return '0%';
    const value = weight / total * 100;
    if (value < 0.01) return '<0.01%';
    if (value > 99.99 && weight < total) return '>99.99%';
    return Number(value.toFixed(2)) + '%';
}

function validStars(stars: number | undefined): stars is number {
    return typeof stars === 'number' && Number.isInteger(stars) && stars >= 1 && stars <= 5;
}

function serverStarRates(rows: ServerPool['rewards']): WishPool['starRates'] {
    const summary: WishPool['starRates'] = [];
    for (let stars = 5; stars >= 1; stars--) {
        const group = rows.filter(row => row.stars === stars);
        if (!group.length) continue;
        // 直接汇总服务端概率。覆盖全部候选时精确展示 100%，避免浮点相加后略小于 1。
        const chance = group.length === rows.length ? 1 : group.reduce((sum, row) => sum + row.probability, 0);
        const pity = group.reduce((sum, row) => sum + row.pity_probability, 0);
        const odds: Odds = { percent: percent(chance) };
        if (pity) odds.pityPercent = percent(rows.every(row => !row.pity_probability || row.stars === stars) ? 1 : pity);
        summary.push({ stars, ...odds });
    }
    return summary;
}

function buildPools({ pools, rewards }: WishTables, skins: Map<string, WishReward>): WishPool[] {
    if (!pools || !Object.keys(pools).length) throw Error('奖池配置为空');
    if (!rewards || typeof rewards !== 'object' || Array.isArray(rewards)) throw Error('奖品配置无效');
    for (const id of Object.keys(rewards)) {
        if (!Object.prototype.hasOwnProperty.call(pools, id)) throw Error('奖品关联未知奖池 ' + id);
    }
    return Object.entries(pools).map(([id, row]) => {
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id) || !required(row?.name) || ![0, 1].includes(row.enabled)) {
            throw Error('奖池编号、名称或启用值无效 ' + id);
        }
        const { unitCost, pityCount, pityStars } = row;
        const costId = row.costId as CostId;
        if (typeof costId !== 'string' || !Object.prototype.hasOwnProperty.call(costNames, costId)
            || !Number.isInteger(unitCost) || unitCost < 1 || unitCost > 429496729) {
            throw Error('奖池消耗无效 ' + id);
        }
        const startMs = beijingTime(row.startAt, -Infinity, id);
        const endMs = beijingTime(row.endAt, Infinity, id);
        if (startMs >= endMs) throw Error('奖池结束时间应晚于开始时间 ' + id);
        if (!Number.isInteger(pityCount) || pityCount < 0 || pityCount > 1000000
            || ((pityCount > 0 || pityStars !== undefined) && !validStars(pityStars))) throw Error('保底配置无效 ' + id);

        const rates: WishRate[] = [];
        const guaranteed: WishRate[] = [];
        // 与服务端一致，将小数权重转为整数区间，避免 0.1 + 0.2 之类的边界误差。
        let weightScale = 1;
        for (const [key, item] of Object.entries(rewards[id] || {})) {
            const reward = skins.get(key);
            if (!reward) throw Error('奖品皮肤未启用或不存在 ' + id + '/' + key);
            const weight = item?.weight;
            if (!Number.isFinite(weight) || weight <= 0) throw Error('奖品权重无效 ' + id + '/' + key);
            while (Math.round(weight * weightScale) / weightScale !== weight) {
                weightScale *= 10;
                if (!Number.isFinite(weightScale)) throw Error('奖品权重精度过高 ' + id);
            }
            rates.push({ ...reward, weight, percent: '' });
        }
        const tickets = (rate: WishRate) => Math.round(rate.weight * weightScale);
        let sum = 0, pitySum = 0;
        for (const rate of rates) {
            const n = tickets(rate);
            sum += n;
            if (n / weightScale !== rate.weight || n < 1 || sum >= 2 ** 48) throw Error('奖品权重超限 ' + id);
            if (pityCount && rate.skin.stars >= pityStars!) {
                guaranteed.push(rate);
                pitySum += n;
            }
        }
        if (!sum) throw Error('奖池缺少奖品 ' + id);
        if (pityCount && !guaranteed.length) throw Error('奖池缺少达标保底奖品 ' + id);
        for (const rate of rates) rate.percent = percent(tickets(rate), sum);
        for (const rate of guaranteed) rate.pityPercent = percent(tickets(rate), pitySum);
        const starRates: WishPool['starRates'] = [];
        for (let stars = 5; stars >= 1; stars--) {
            const weight = rates.reduce((n, rate) => rate.skin.stars === stars ? n + tickets(rate) : n, 0);
            if (!weight) continue;
            const odds: Odds = { percent: percent(weight, sum) };
            if (pityCount && stars >= pityStars!) odds.pityPercent = percent(weight, pitySum);
            starRates.push({ stars, ...odds });
        }
        return { ...row, id, costId, costName: costNames[costId], startMs, endMs, weightScale, rates, guaranteed, starRates };
    });
}

function pick(rates: WishRate[], scale: number, roll: number): WishRate {
    if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new RangeError('祈愿随机数须在 [0, 1) 内');
    const target = roll * rates.reduce((sum, item) => sum + Math.round(item.weight * scale), 0);
    let limit = 0;
    for (const rate of rates) {
        limit += Math.round(rate.weight * scale);
        if (target < limit) return rate;
    }
    return rates[rates.length - 1];
}

function required(value: string): boolean {
    return typeof value === 'string' && value.trim().length > 0;
}

function validateSkins(character: WishCharacter): void {
    const { id, skins } = character;
    if (!Array.isArray(skins) || !skins.length) throw new Error('角色缺少皮肤 ' + id);
    const ids = new Set<string>();
    for (const skin of skins) {
        if (!skin || ![skin.id, skin.name, skin.avatar, skin.skeleton, skin.skin, skin.idle].every(required)
            || (skin.motion !== undefined && !required(skin.motion))) {
            throw new Error('角色皮肤信息不完整 ' + id);
        }
        if (ids.has(skin.id)) throw new Error('角色皮肤 ID 重复 ' + id + '/' + skin.id);
        ids.add(skin.id);
        if (typeof skin.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(skin.color)) {
            throw new Error('皮肤颜色应为 #rrggbb ' + id + '/' + skin.id);
        }
        if (!skin.face || !Number.isFinite(skin.face.x) || !Number.isFinite(skin.face.y)) {
            throw new Error('皮肤面部坐标无效 ' + id + '/' + skin.id);
        }
        if (!validStars(skin.stars)) throw new Error('皮肤星级无效 ' + id + '/' + skin.id);
        const b = skin.bounds;
        if (!b || ![b.width, b.height, b.centerX, b.centerY].every(Number.isFinite) || b.width <= 0 || b.height <= 0) {
            throw new Error('角色皮肤显示范围无效 ' + id + '/' + skin.id);
        }
    }
}

/** 游客本地抽取，正式账号只映射服务端奖池与订单到本地图鉴。 */
export class WishState {
    readonly characters: WishCharacter[];
    readonly pools: WishPool[];
    accountPoolsUnavailable = false;
    private account = false;
    private readonly skins = new Map<string, WishReward>();
    private selected?: WishPool;
    private readonly misses = new Map<string, number>();
    private readonly wallet: Wallet;
    private readonly now: () => number;
    private readonly rng: () => number;
    private readonly onDraw?: () => void;
    private readonly counts = new Map<string, Map<string, number>>();
    private readonly previews = new Map<string, WishSkin>();
    private drawn = 0;

    /** 正式账号没有试玩钱包，只使用本地角色资源，等待服务器提供可抽奖池。 */
    constructor(wallet: Wallet | null, tables: WishTables, rng: () => number = Math.random, onDraw?: () => void, now = Date.now) {
        const { roster: characters } = tables;
        this.now = now;
        if (!Array.isArray(characters) || !characters.length) throw new Error('角色配置为空');
        this.wallet = wallet ?? {};
        this.rng = rng;
        this.onDraw = onDraw;
        this.characters = characters.slice();

        for (const character of this.characters) {
            if (!character || ![character.id, character.name, character.avatar, character.title, character.story].every(required)) {
                throw new Error('角色信息不完整');
            }
            const { id } = character;
            if (this.previews.has(id)) throw new Error('角色 ID 重复 ' + id);
            validateSkins(character);
            this.indexCharacter(character);
            this.counts.set(id, new Map());
        }
        this.pools = wallet ? buildPools(tables, this.skins) : [];
        if (!wallet) this.setAccountPools([]);
    }

    private indexCharacter(character: WishCharacter): void {
        const { id, skins } = character;
        const preview = this.previews.get(id);
        this.previews.set(id, skins.find(skin => skin.id === preview?.id) ?? skins[0]);
        for (const skin of skins) this.skins.set(id + skin.id, { character, skin });
    }

    rewardById(id: string): WishReward | undefined {
        return this.skins.get(id);
    }

    /** 即使服务端没有开放池，也不能退回本地抽取。星级只改本会话副本，图鉴和订单共用皮肤引用。 */
    setAccountPools(pools: readonly ServerPool[]): void {
        const selectedId = this.account ? this.selected?.id : undefined;
        if (!this.account) {
            this.account = true;
            this.misses.clear();
            this.characters.forEach((role, index) => {
                const character = { ...role, skins: role.skins.map(skin => ({ ...skin })) };
                this.characters[index] = character;
                this.indexCharacter(character);
            });
        }
        this.pools.length = 0;
        const stars = new Map<string, number>();
        for (const pool of pools) {
            // 缺少任一奖品时拒绝整池，不能删掉无法显示的奖品后重新计算概率。
            const costId = pool.cost_id as CostId;
            if (!Object.prototype.hasOwnProperty.call(costNames, costId) || !pool.rewards.length
                || pool.rewards.some(row => !this.skins.has(row.id) || (stars.has(row.id) && stars.get(row.id) !== row.stars))) continue;
            const rates: WishRate[] = pool.rewards.map(row => {
                const reward = this.skins.get(row.id)!;
                stars.set(row.id, row.stars);
                reward.skin.stars = row.stars;
                const rate: WishRate = { ...reward, weight: row.weight, percent: percent(row.probability) };
                if (row.pity_probability) rate.pityPercent = percent(row.pity_probability);
                return rate;
            });
            const startAt = pool.start_at ?? undefined, endAt = pool.end_at ?? undefined;
            this.pools.push({
                id: pool.pool_id, version: pool.pool_version, name: pool.name, enabled: 1,
                costId, costName: costNames[costId], unitCost: pool.unit_cost, startAt, endAt,
                startMs: beijingTime(startAt, -Infinity, pool.pool_id), endMs: beijingTime(endAt, Infinity, pool.pool_id),
                pityCount: pool.pity_count, pityStars: pool.pity_stars ?? undefined,
                rates, starRates: serverStarRates(pool.rewards), guaranteed: rates.filter(rate => rate.pityPercent), weightScale: 1,
            });
        }
        this.accountPoolsUnavailable = this.pools.length !== pools.length;
        this.selected = this.pools.find(pool => pool.id === selectedId) ?? this.pools[0];
    }

    setAccountPity(poolId: string, misses: number): void {
        if (this.account && Number.isSafeInteger(misses) && misses >= 0) this.misses.set(poolId, misses);
    }

    owned(characterId: string, skinId: string): number {
        return this.counts.get(characterId)?.get(skinId) ?? 0;
    }

    collectedFor(characterId: string): number {
        return this.counts.get(characterId)?.size ?? 0;
    }

    get collected(): number {
        return this.characters.reduce((sum, c) => sum + this.collectedFor(c.id), 0);
    }

    /** 跨池去重，保留已下架的收藏，未入池的展示皮肤不计入目标。 */
    get collectible(): number {
        const remaining = new Set<WishSkin>();
        for (const pool of this.pools) {
            if (!pool.enabled) continue;
            for (const { character, skin } of pool.rates) {
                if (!this.owned(character.id, skin.id)) remaining.add(skin);
            }
        }
        return this.collected + remaining.size;
    }

    get total(): number { return this.drawn; }

    get openPools(): WishPool[] {
        if (this.account) return this.pools;
        const now = this.now();
        return this.pools.filter(pool => pool.enabled && pool.startMs <= now && now < pool.endMs);
    }

    get nextPool(): WishPool | undefined {
        if (this.account) return undefined;
        const now = this.now();
        return this.pools.filter(pool => pool.enabled && pool.startMs > now).sort((a, b) => a.startMs - b.startMs)[0];
    }

    get pool(): WishPool | undefined {
        const open = this.openPools;
        if (!this.selected || !open.includes(this.selected)) this.selected = open[0];
        return this.selected;
    }

    selectPool(id: string): boolean {
        const pool = this.openPools.find(item => item.id === id);
        if (!pool) return false;
        this.selected = pool;
        return true;
    }

    get rates(): WishRate[] { return this.pool?.rates ?? []; }
    get pity(): number { return this.misses.get(this.pool?.id ?? '') ?? 0; }

    skinFor(id: string): WishSkin {
        const preview = this.previews.get(id);
        if (!preview) throw new Error('未知角色 ' + id);
        return preview;
    }

    selectSkin(id: string, skinId: string): void {
        const character = this.characters.find(item => item.id === id);
        const skin = character?.skins.find(item => item.id === skinId);
        if (!skin) throw new Error('未知角色皮肤 ' + id + '/' + skinId);
        this.previews.set(id, skin);
    }

    draw(count: 1 | 10, expectedPool?: string): WishReward[] | null {
        if (this.account) return null;
        if (count !== 1 && count !== 10) throw new RangeError('祈愿次数只能为 1 或 10');
        const pool = this.pool;
        // 开放时间到期时，不能按另一个池的价格替玩家扣费。
        if (!pool || (expectedPool !== undefined && pool.id !== expectedPool)) return null;
        const cost = count * pool.unitCost;
        const balance = this.wallet[pool.costId] ?? 0;
        if (!Number.isSafeInteger(balance) || balance < cost) return null;

        const result: WishReward[] = [];
        let misses = this.misses.get(pool.id) ?? 0;
        for (let i = 0; i < count; i++) {
            const forced = pool.pityCount > 0 && misses + 1 >= pool.pityCount;
            const hit = pick(forced ? pool.guaranteed : pool.rates, pool.weightScale, this.rng());
            if (pool.pityCount) misses = pool.guaranteed.includes(hit) ? 0 : misses + 1;
            result.push({ character: hit.character, skin: hit.skin });
        }
        // 十连每次判定保底，全部抽取成功后再一起提交钱包、进度和收藏。
        this.wallet[pool.costId] = balance - cost;
        this.misses.set(pool.id, misses);
        for (const { character, skin } of result) {
            const owned = this.counts.get(character.id)!;
            owned.set(skin.id, (owned.get(skin.id) ?? 0) + 1);
        }
        this.drawn += count;
        this.onDraw?.();
        return result;
    }
}

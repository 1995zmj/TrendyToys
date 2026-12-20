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

/** 将服务端奖池与订单映射到本地图鉴。所有登录方式共用同一套展示逻辑。 */
export class WishState {
    readonly characters: WishCharacter[];
    readonly openPools: WishPool[] = [];
    accountPoolsUnavailable = false;
    private readonly skins = new Map<string, WishReward>();
    private selected?: WishPool;
    private readonly misses = new Map<string, number>();
    private readonly previews = new Map<string, WishSkin>();

    constructor({ roster }: WishTables) {
        if (!Array.isArray(roster) || !roster.length) throw new Error('角色配置为空');
        this.characters = [];
        for (const role of roster) {
            if (!role || ![role.id, role.name, role.avatar, role.title, role.story].every(required)) {
                throw new Error('角色信息不完整');
            }
            const { id } = role;
            if (this.previews.has(id)) throw new Error('角色 ID 重复 ' + id);
            validateSkins(role);
            // 服务端星级只写入会话副本，图鉴和订单共用皮肤引用。
            const character = { ...role, skins: role.skins.map(skin => ({ ...skin })) };
            this.previews.set(id, character.skins[0]);
            for (const skin of character.skins) this.skins.set(id + skin.id, { character, skin });
            this.characters.push(character);
        }
    }

    /** 供导表校验和设计工具生成预览目录，游戏中的可用奖池始终来自服务端。 */
    static previewPools(tables: WishTables): WishPool[] {
        return buildPools(tables, new WishState(tables).skins);
    }

    rewardById(id: string): WishReward | undefined {
        return this.skins.get(id);
    }

    setAccountPools(pools: readonly ServerPool[]): void {
        const selectedId = this.selected?.id;
        this.openPools.length = 0;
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
            this.openPools.push({
                id: pool.pool_id, version: pool.pool_version, name: pool.name, enabled: 1,
                costId, costName: costNames[costId], unitCost: pool.unit_cost, startAt, endAt,
                startMs: beijingTime(startAt, -Infinity, pool.pool_id), endMs: beijingTime(endAt, Infinity, pool.pool_id),
                pityCount: pool.pity_count, pityStars: pool.pity_stars ?? undefined,
                rates, starRates: serverStarRates(pool.rewards), guaranteed: rates.filter(rate => rate.pityPercent), weightScale: 1,
            });
        }
        this.accountPoolsUnavailable = this.openPools.length !== pools.length;
        this.selected = this.openPools.find(pool => pool.id === selectedId) ?? this.openPools[0];
    }

    setAccountPity(poolId: string, misses: number): void {
        if (Number.isSafeInteger(misses) && misses >= 0) this.misses.set(poolId, misses);
    }

    get pool(): WishPool | undefined {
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
}

import { WishState } from './WishState';
import type { WishTables } from './WishState';

export const craftCost = 5;
export const orderReward = { coin: 120, packs: 1 } as const;
export const trialRewards = {
    calendar: { kind: 'coin', count: 300 },
    mail: { kind: 'packs', count: 1 },
    task: { kind: 'energy', count: 10 },
    gift: { kind: 'gem', count: 60 },
} as const;
export type RewardId = keyof typeof trialRewards;
export type TrialChange = 'claim' | 'craft' | 'order' | 'pack' | 'event' | 'wish';
export function isRewardId(id: string): id is RewardId {
    return Object.prototype.hasOwnProperty.call(trialRewards, id);
}

/** 每次进入大厅创建一次。平台账号仅共用图鉴浏览状态，不持有试玩资产。 */
export class TrialSession {
    static readonly Changed = 'trial:changed';
    private readonly items: { energy: number; coin: number; gem: number; packs: number; toys: number; cards: number };
    private readonly claimed = new Set<RewardId>();
    private eventRead = false;
    private firstOrder = true;
    private wishes?: WishState;

    constructor(
        readonly guest: boolean,
        private readonly changed?: (source: TrialSession, change: TrialChange) => void,
        private readonly random?: () => number,
    ) {
        this.items = guest
            ? { energy: 68, coin: 128640, gem: 3680, packs: 3, toys: 0, cards: 0 }
            : { energy: 0, coin: 0, gem: 0, packs: 0, toys: 0, cards: 0 };
    }

    get inventory(): Readonly<typeof this.items> { return this.items; }
    get gem(): number { return this.items.gem; }
    get canCraft(): boolean { return this.guest && this.items.energy >= craftCost; }

    getWishState(readTables: () => WishTables): WishState {
        // 每次大厅会话首次打开图鉴或祈愿时才组装角色，重建页面沿用钱包和收藏。
        if (!this.wishes) {
            const tables = readTables();
            this.wishes = this.guest
                ? new WishState(this.items, tables, this.random, () => this.changed?.(this, 'wish'))
                : new WishState(null, tables);
        }
        return this.wishes;
    }

    hasBadge(id: string): boolean {
        if (!this.guest) return false;
        if (id === 'event') return !this.eventRead;
        // 初次进入展示订单引导，首次交付后按可交付库存显示。
        if (id === 'order') return this.firstOrder || this.items.toys > 0;
        return isRewardId(id) && !this.claimed.has(id);
    }

    readEvent(): void {
        if (!this.guest || this.eventRead) return;
        this.eventRead = true;
        this.changed?.(this, 'event');
    }
    hasClaimed(id: RewardId): boolean { return this.claimed.has(id); }

    claim(id: RewardId): boolean {
        if (!this.guest || this.claimed.has(id)) return false;
        const { kind, count } = trialRewards[id];
        this.items[kind] += count;
        this.claimed.add(id);
        this.changed?.(this, 'claim');
        return true;
    }

    craft(): boolean {
        if (!this.canCraft) return false;
        this.items.energy -= craftCost;
        this.items.toys++;
        this.changed?.(this, 'craft');
        return true;
    }

    deliverOrder(): boolean {
        if (!this.guest || this.items.toys < 1) return false;
        this.items.toys--;
        this.items.coin += orderReward.coin;
        this.items.packs += orderReward.packs;
        this.firstOrder = false;
        this.changed?.(this, 'order');
        return true;
    }

    openPack(): boolean {
        if (!this.guest || this.items.packs < 1) return false;
        this.items.packs--;
        this.items.cards++;
        this.changed?.(this, 'pack');
        return true;
    }
}

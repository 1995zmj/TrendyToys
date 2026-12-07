import { SafeStorage } from '../SafeStorage';
import { GameConfig } from './GameConfig';
import { TOY_TYPES } from './ToyTypes';

interface SaveData {
    version: 1;
    coins: number;
    collection: Record<string, number>;
    albumRound: number;
    totalGrabs: number;
    totalWins: number;
}

export interface CollectResult {
    toyId: string;
    isNew: boolean;
    reward: number;
    completedSet: boolean;
}

function defaultSave(): SaveData {
    return {
        version: 1,
        coins: GameConfig.startCoins,
        collection: {},
        albumRound: 1,
        totalGrabs: 0,
        totalWins: 0,
    };
}

/**
 * 单机存档：金币 + 图鉴。
 * 每次变化立即写本地，各平台由 sys.localStorage 统一适配。
 */
export class GameState {
    readonly accountId: string;
    private readonly _saveKey: string;
    private data: SaveData;

    constructor(accountId: string) {
        this.accountId = accountId;
        const safe = String(accountId || 'local')
            .replace(/[^A-Za-z0-9_-]/g, '_')
            .slice(0, 80);
        this._saveKey = `${GameConfig.saveKey}.${safe}`;

        let loaded = SafeStorage.get<SaveData | null>(this._saveKey, null);
        if (!loaded) {
            // 登录上线前的旧存档，归到本机第一次登录的账号
            const legacy = SafeStorage.get<SaveData | null>(GameConfig.saveKey, null);
            if (legacy) {
                loaded = legacy;
                SafeStorage.remove(GameConfig.saveKey);
            }
        }
        this.data = this._sanitize(loaded);
        if (loaded) {
            this._save();
        }
    }

    get coins(): number {
        return this.data.coins;
    }

    get albumRound(): number {
        return this.data.albumRound;
    }

    get totalGrabs(): number {
        return this.data.totalGrabs;
    }

    get totalWins(): number {
        return this.data.totalWins;
    }

    get collection(): Readonly<Record<string, number>> {
        return this.data.collection;
    }

    get uniqueCount(): number {
        return TOY_TYPES.filter((t) => (this.data.collection[t.id] ?? 0) > 0).length;
    }

    get toyTotal(): number {
        return TOY_TYPES.length;
    }

    get isAlbumComplete(): boolean {
        return this.uniqueCount >= this.toyTotal;
    }

    countOf(toyId: string): number {
        return this.data.collection[toyId] ?? 0;
    }

    canAffordGrab(): boolean {
        return this.data.coins >= GameConfig.grabCost;
    }

    spendGrab(): boolean {
        if (!this.canAffordGrab()) {
            return false;
        }
        this.data.coins -= GameConfig.grabCost;
        this.data.totalGrabs += 1;
        this._save();
        return true;
    }

    collect(toyId: string): CollectResult {
        const isNew = this.countOf(toyId) === 0;
        this.data.collection[toyId] = this.countOf(toyId) + 1;
        this.data.totalWins += 1;
        const reward = isNew ? GameConfig.newToyReward : GameConfig.duplicateReward;
        this.data.coins += reward;
        const completedSet = isNew && this.uniqueCount >= this.toyTotal;
        if (completedSet) {
            this.data.coins += GameConfig.setCompleteBonus;
        }
        this._save();
        return { toyId, isNew, reward, completedSet };
    }

    refillCoins(): number {
        this.data.coins += GameConfig.refillAmount;
        this._save();
        return GameConfig.refillAmount;
    }

    /** 仅调试/联调用：直接设置金币。 */
    setCoins(coins: number): void {
        this.data.coins = Math.max(0, Math.round(coins));
        this._save();
    }

    /** GM：增加金币，返回新余额。 */
    addCoins(points: number): number {
        const amount = Math.max(0, Math.floor(Number(points) || 0));
        this.data.coins = Math.min(Number.MAX_SAFE_INTEGER, this.data.coins + amount);
        this._save();
        return this.data.coins;
    }

    /** GM：删除当前账号的本机存档。 */
    clearSave(): void {
        SafeStorage.remove(this._saveKey);
    }

    startNewAlbum(): void {
        this.data.collection = {};
        this.data.albumRound += 1;
        this._save();
    }

    resetAll(): void {
        const round = this.data.albumRound;
        this.data = defaultSave();
        this.data.albumRound = round;
        this._save();
    }

    private _save(): void {
        SafeStorage.set(this._saveKey, this.data);
    }

    private _sanitize(raw: SaveData | null): SaveData {
        const base = defaultSave();
        if (!raw || raw.version !== 1) {
            return base;
        }
        // 保留所有合法卡牌 ID，而不是只保留当前卡池的 ID：
        // 配表加载失败回退到内置池时，不能把玩家已有的新卡收藏洗掉。
        const collection: Record<string, number> = {};
        for (const [id, rawCount] of Object.entries(raw.collection ?? {})) {
            const count = Number(rawCount);
            if (Number.isFinite(count) && count > 0) {
                collection[id] = Math.floor(count);
            }
        }
        return {
            version: 1,
            coins: Math.max(0, Math.floor(Number(raw.coins) || 0)),
            collection,
            albumRound: Math.max(1, Math.floor(Number(raw.albumRound) || 1)),
            totalGrabs: Math.max(0, Math.floor(Number(raw.totalGrabs) || 0)),
            totalWins: Math.max(0, Math.floor(Number(raw.totalWins) || 0)),
        };
    }
}

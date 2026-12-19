export const wishCost = 160;

export interface WishSkin {
    id: string;
    name: string;
    color: string;
    avatar: string;
    /** Spine 局部坐标中的面部中心，Y 轴向上。 */
    face: { x: number; y: number };
    weight: number;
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
        if (!Number.isFinite(skin.weight) || skin.weight < 0) throw new Error('皮肤权重无效 ' + id + '/' + skin.id);
        const b = skin.bounds;
        if (!b || ![b.width, b.height, b.centerX, b.centerY].every(Number.isFinite) || b.width <= 0 || b.height <= 0) {
            throw new Error('角色皮肤显示范围无效 ' + id + '/' + skin.id);
        }
    }
}

/** 游客本次大厅会话的皮肤收藏。角色只用于分组，预览和持有数量彼此独立。 */
export class WishState {
    readonly characters: WishCharacter[];
    private readonly wallet: { gem: number };
    private readonly rng: () => number;
    private readonly onDraw?: () => void;
    private readonly pool: { reward: WishReward; limit: number }[] = [];
    private readonly weightSum: number;
    private readonly counts = new Map<string, Map<string, number>>();
    private readonly previews = new Map<string, WishSkin>();
    private drawn = 0;

    constructor(wallet: { gem: number }, characters: WishCharacter[], rng: () => number = Math.random, onDraw?: () => void) {
        if (!Array.isArray(characters) || !characters.length) throw new Error('角色配置为空');
        this.wallet = wallet;
        this.rng = rng;
        this.onDraw = onDraw;
        this.characters = characters.slice();

        let sum = 0;
        for (const character of this.characters) {
            if (!character || ![character.id, character.name, character.avatar, character.title, character.story].every(required)) {
                throw new Error('角色信息不完整');
            }
            const { id } = character;
            if (this.previews.has(id)) throw new Error('角色 ID 重复 ' + id);
            validateSkins(character);
            this.previews.set(id, character.skins[0]);
            this.counts.set(id, new Map());
            for (const skin of character.skins) {
                if (skin.weight === 0) continue; // 仅供预览。
                sum += skin.weight;
                this.pool.push({ reward: { character, skin }, limit: sum });
            }
        }
        if (!Number.isFinite(sum) || sum <= 0) throw new Error('皮肤池总权重无效');
        this.weightSum = sum;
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

    get total(): number { return this.drawn; }

    get rates(): { character: WishCharacter; skin: WishSkin; percent: string }[] {
        return this.pool.map(({ reward }) => {
            const value = reward.skin.weight / this.weightSum * 100;
            const percent = value < 0.01 ? '<0.01%' : value > 99.99 && this.pool.length > 1
                ? '>99.99%' : Number(value.toFixed(2)) + '%';
            return { ...reward, percent };
        });
    }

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

    draw(count: 1 | 10): WishReward[] | null {
        if (count !== 1 && count !== 10) throw new RangeError('祈愿次数只能为 1 或 10');
        const cost = count * wishCost;
        if (!Number.isFinite(this.wallet.gem) || this.wallet.gem < cost) return null;

        const result: WishReward[] = [];
        for (let i = 0; i < count; i++) {
            const roll = this.rng();
            if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new RangeError('祈愿随机数须在 [0, 1) 内');
            const target = roll * this.weightSum;
            const hit = this.pool.find(entry => target < entry.limit) ?? this.pool[this.pool.length - 1];
            result.push({ ...hit.reward });
        }
        // 全部抽取成功后再一次性扣费和更新收藏。
        this.wallet.gem -= cost;
        for (const { character, skin } of result) {
            const owned = this.counts.get(character.id)!;
            owned.set(skin.id, (owned.get(skin.id) ?? 0) + 1);
        }
        this.drawn += count;
        this.onDraw?.();
        return result;
    }
}

import { Label, Node } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import type { TrialSession } from '../TrialSession';

export const playerBadges = ['mail', 'calendar', 'gift', 'task', 'order', 'event'] as const;
type Badge = typeof playerBadges[number];
type TextField = 'energy' | 'coin' | 'gem' | 'packs';
type ActiveField = 'guest' | 'hasPacks' | Badge;
type PlayerDisplay = Record<TextField, string> & Record<ActiveField, boolean>;
type Inventory = Readonly<Record<string, number>>;

// Oops 会原地改写被观察的属性，只交给它扁平的展示值，保留业务钱包和收藏的原始结构。
function display(trial: TrialSession, account?: Inventory): PlayerDisplay {
    const { guest } = trial;
    const inventory = guest ? trial.inventory : account;
    const amount = (key: TextField) => inventory ? (inventory[key] ?? 0).toLocaleString('en-US') : '—';
    const badges = {} as Record<Badge, boolean>;
    for (const id of playerBadges) badges[id] = trial.hasBadge(id);
    return {
        energy: amount('energy'),
        coin: amount('coin'),
        gem: amount('gem'),
        packs: String(inventory?.packs ?? 0),
        guest,
        hasPacks: (inventory?.packs ?? 0) > 0,
        ...badges,
    };
}

let nextId = 0;

/** 每个大厅实例拥有独立的 VM 路径，大厅和图鉴可同时订阅同一个字段。 */
export class PlayerViewModel {
    private readonly tag = 'TrendyToysPlayer' + ++nextId;
    private readonly data: PlayerDisplay;
    private readonly bindings = new Set<() => void>();
    private disposed = false;

    constructor(private readonly trial: TrialSession, private snapshot?: Inventory) {
        this.data = display(trial, snapshot);
        oops.mvvm.add(this.data, this.tag);
    }

    get account(): Inventory | undefined { return this.snapshot; }

    replaceAccount(inventory: Inventory): void {
        if (this.disposed || this.trial.guest) return;
        this.snapshot = inventory;
        this.sync();
    }

    sync(): void {
        if (!this.disposed) Object.assign(this.data, display(this.trial, this.account));
    }

    bindLabel(key: TextField, label: Label): () => void {
        return this.bind(key, label.node, value => { label.string = value; });
    }

    bindActive(key: ActiveField, node: Node): () => void {
        return this.bind(key, node, value => { node.active = value; });
    }

    private bind<K extends keyof PlayerDisplay>(key: K, node: Node, update: (value: PlayerDisplay[K]) => void): () => void {
        if (this.disposed) throw new Error('大厅展示数据已释放');
        const path = this.tag + '.' + key;
        const unbind = () => {
            if (!this.bindings.delete(unbind)) return;
            oops.mvvm.unbindPath(path, update, this);
            node.off(Node.EventType.NODE_DESTROYED, unbind);
        };
        update(this.data[key]);
        oops.mvvm.bindPath(path, update, this);
        this.bindings.add(unbind);
        node.once(Node.EventType.NODE_DESTROYED, unbind);
        return unbind;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.bindings.forEach(unbind => unbind());
        oops.mvvm.remove(this.tag);
    }
}

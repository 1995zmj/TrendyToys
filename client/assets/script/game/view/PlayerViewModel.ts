import { Label, Node } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';

type TextField = 'energy' | 'coin' | 'gem' | 'packs' | 'points';
type PlayerDisplay = Record<TextField, string> & { hasPacks: boolean };
type Inventory = Readonly<Record<string, number>>;

function pointsText(balance?: number): string {
    return '积分 ' + (balance === undefined ? '—' : balance.toLocaleString('en-US'));
}

// Oops 会原地改写被观察的属性，只交给它展示值，保留服务端库存快照。
function display(inventory?: Inventory, balance?: number): PlayerDisplay {
    const amount = (key: 'energy' | 'coin' | 'gem') => inventory ? (inventory[key] ?? 0).toLocaleString('en-US') : '—';
    return {
        points: pointsText(balance),
        energy: amount('energy'),
        coin: amount('coin'),
        gem: amount('gem'),
        packs: String(inventory?.packs ?? 0),
        hasPacks: (inventory?.packs ?? 0) > 0,
    };
}

let nextId = 0;

/** 每个大厅实例拥有独立的 VM 路径，大厅和图鉴可同时订阅同一个字段。 */
export class PlayerViewModel {
    private readonly tag = 'TrendyToysPlayer' + ++nextId;
    private readonly data: PlayerDisplay;
    private readonly bindings = new Set<() => void>();
    private disposed = false;

    constructor(private snapshot?: Inventory, private balance?: number) {
        this.data = display(snapshot, balance);
        oops.mvvm.add(this.data, this.tag);
    }

    get account(): Inventory | undefined { return this.snapshot; }
    get points(): string { return this.data.points; }
    get pointBalance(): number | undefined { return this.balance; }

    updateBalance(balance: number): void {
        if (this.disposed) return;
        this.balance = balance;
        this.data.points = pointsText(balance);
    }

    replaceAccount(inventory: Inventory | undefined, balance = this.balance): void {
        if (this.disposed) return;
        this.snapshot = inventory;
        this.balance = balance;
        Object.assign(this.data, display(inventory, balance));
    }

    bindLabel(key: TextField, label: Label, suffix = ''): () => void {
        return this.bind(key, label.node, value => { label.string = value + suffix; });
    }

    bindActive(key: 'hasPacks', node: Node): () => void {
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

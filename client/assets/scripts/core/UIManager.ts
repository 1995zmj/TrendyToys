import { instantiate, Node, Prefab } from 'cc';
import { assets } from './AssetManager';

/**
 * 简单的 UI 栈：open 入栈，close 出栈，closeAll 清空。
 * 面板预制体放在 resources/ui 下，后续可以替换成带缓存的版本。
 */
export class UIManager {
    private _root: Node | null = null;
    private readonly _stack: Node[] = [];

    init(root: Node): void {
        this._root = root;
    }

    async open(path: string, bundleName = 'resources'): Promise<Node> {
        if (!this._root) {
            throw new Error('[UIManager] call init(root) before open()');
        }
        const prefab = await assets.load(path, Prefab, bundleName);
        const node = instantiate(prefab);
        node.parent = this._root;
        this._stack.push(node);
        return node;
    }

    close(): Node | null {
        const node = this._stack.pop();
        if (!node) {
            return null;
        }
        node.destroy();
        return node;
    }

    closeAll(): void {
        while (this._stack.length > 0) {
            this._stack.pop()?.destroy();
        }
    }

    get depth(): number {
        return this._stack.length;
    }
}

export const ui = new UIManager();

type EventHandler<T = unknown> = (payload: T) => void;

/**
 * 极简事件总线。
 * 业务模块之间只依赖事件名，不直接互相引用，方便后续替换成框架实现。
 */
export class EventBus {
    private static _inst: EventBus | null = null;

    static get inst(): EventBus {
        return this._inst ?? (this._inst = new EventBus());
    }

    private readonly _handlers = new Map<string, Set<EventHandler<any>>>();

    on<T>(event: string, handler: EventHandler<T>): () => void {
        let set = this._handlers.get(event);
        if (!set) {
            set = new Set();
            this._handlers.set(event, set);
        }
        set.add(handler);
        return () => this.off(event, handler);
    }

    once<T>(event: string, handler: EventHandler<T>): () => void {
        const wrapper: EventHandler<T> = (payload) => {
            this.off(event, wrapper);
            handler(payload);
        };
        return this.on(event, wrapper);
    }

    off<T>(event: string, handler: EventHandler<T>): void {
        const set = this._handlers.get(event);
        if (!set) {
            return;
        }
        set.delete(handler);
        if (set.size === 0) {
            this._handlers.delete(event);
        }
    }

    emit<T>(event: string, payload?: T): void {
        const set = this._handlers.get(event);
        if (!set) {
            return;
        }
        for (const handler of [...set]) {
            try {
                handler(payload as T);
            } catch (err) {
                console.error(`[EventBus] handler failed: ${event}`, err);
            }
        }
    }

    clear(event?: string): void {
        if (event) {
            this._handlers.delete(event);
        } else {
            this._handlers.clear();
        }
    }
}

export const events = EventBus.inst;

import { NetManager } from 'db://oops-framework/libs/network/NetManager';
import type { NetConnectOptions, NetNode } from 'db://oops-framework/libs/network/NetNode';

/** 可选推送通道。业务方提供已初始化的专用节点和协议，连接由当前会话独占。 */
export class OopsChannels {
    private readonly manager = new NetManager();
    private readonly nodes = new Map<number, NetNode>();

    /** 返回 true 仅表示已发起连接。重复注册不会覆盖原通道。 */
    connect(channel: number, node: NetNode, options: NetConnectOptions): boolean {
        if (!Number.isSafeInteger(channel) || channel < 0 || this.nodes.has(channel)
            || Array.from(this.nodes.values()).includes(node)) return false;
        this.nodes.set(channel, node);
        this.manager.setNetNode(node, channel);
        let started = false;
        try {
            started = this.manager.connect({ autoReconnect: 0, ...options }, channel);
            return started;
        } finally {
            if (!started) this.close(channel);
        }
    }

    on(channel: number, command: string, listener: (data: unknown) => void): () => void {
        const node = this.nodes.get(channel);
        if (!node) throw new Error('未注册的推送通道');
        if (!command || command in Object.prototype) throw new Error('无效的推送命令');
        // 同一回调的多次订阅可分别释放，旧会话的回调不能操作新通道。
        const callback = (data: unknown) => {
            if (this.nodes.get(channel) === node) listener(data);
        };
        node.addResponeHandler(command, callback);
        return () => node.removeResponeHandler(command, callback);
    }

    close(channel: number): void {
        const node = this.nodes.get(channel);
        if (!node) return;
        this.nodes.delete(channel);
        this.manager.removeNetNode(channel);
        // NetManager.close 仅关套接字，NetNode.close 还会清除监听、队列和定时器。
        node.rejectReconnect();
        try {
            node.close();
        } catch {
            // 一个宿主连接关闭失败也应继续清理其他通道。
            console.warn('[Network] 推送通道关闭失败', channel);
        }
    }

    closeAll(): void {
        for (const channel of Array.from(this.nodes.keys())) this.close(channel);
    }
}

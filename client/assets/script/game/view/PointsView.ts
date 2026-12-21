import { _decorator, Button, Color, ScrollView, UITransform, UIOpacity } from 'cc';
import { NetworkError } from '../../network/NetworkManager';
import type { PointsApi, PointsPage } from '../PointsApi';
import { PointsBinding } from '../bindings/PointsBinding';
import { BaseView } from '../ui/BaseView';
import { Pages } from '../ui/Pages';
import { UIID } from '../ui/UIAssets';
import { applyLayout, fitRoot, readViewport } from '../ui/ViewLayout';

const { ccclass } = _decorator;

interface PointsParams {
    api: Pick<PointsApi, 'history'>;
    balance?: number;
    refreshBalance: () => Promise<number | undefined>;
    onBalance: (balance: number) => void;
    onClose: () => void;
}

function localTime(iso: string): string {
    const time = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} `
        + `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`;
}

function unavailable(error: unknown): string {
    if (error instanceof NetworkError) {
        if (error.statusCode === 401) return '登录已过期，请重新登录';
        if (error.statusCode === 404) return '积分明细暂未开放';
    }
    return '明细加载失败，请重试';
}

@ccclass('PointsView')
export class PointsView extends BaseView {
    private binding?: PointsBinding;
    private get ui(): PointsBinding { return this.binding ??= this.requireBinding(PointsBinding); }
    private params?: PointsParams;
    private previous!: Button;
    private next!: Button;
    private refresh!: Button;
    private detailButtons: Button[] = [];
    private exchange?: symbol;
    private balance?: number;
    private balanceRevision = 0;
    private loading = false;
    private page?: PointsPage;
    // 只保存每页的起始游标。翻页成功后再提交页码，失败时仍显示原页。
    private cursors: string[] = [];
    private retry?: string[];

    onAdded(params: PointsParams): boolean {
        this.params = params;
        const ui = this.ui;
        if (!this.refresh) {
            this.setGameShow();
            this.button(ui.closeBtn, () => Pages.close(UIID.Points));
            this.button(ui.back, () => this.showList());
            if (ui.openExchange) this.button(ui.openExchange, () => this.openExchange());
            this.detailButtons = ui.detailButtons.map((button, index) =>
                this.button(button, () => this.showDetail(index)));
            this.refresh = this.button(ui.refresh, () => this.showPage(this.retry ?? []));
            this.previous = this.button(ui.previous, () => {
                if (this.cursors.length) void this.showPage(this.cursors.slice(0, -1));
            });
            this.next = this.button(ui.next, () => {
                const cursor = this.page?.next_before;
                if (cursor) void this.showPage([...this.cursors, cursor]);
            });
        }
        ui.layout.active = true;
        this.setBalance(params.balance);
        this.page = undefined;
        this.cursors = [];
        this.retry = undefined;
        this.loading = false;
        void this.showPage([]);
        return true;
    }

    onBeforeRemove(): void {
        const params = this.params;
        this.params = undefined;
        if (this.exchange) {
            this.exchange = undefined;
            Pages.close(UIID.Exchange);
        }
        params?.onClose();
    }

    protected onDestroy(): void {
        this.onBeforeRemove();
        super.onDestroy();
    }

    protected fit(): void {
        const viewport = readViewport();
        if (!viewport) return;
        const layout = applyLayout(this.ui.layout, viewport.portrait);
        fitRoot(this.node, viewport, layout.getComponent(UITransform)!).fill(this.ui.shade);
        if (this.ui.detail.active) this.fitReason();
    }

    protected onGameShow(): void {
        void this.showPage([]);
    }

    private setBalance(balance?: number): void {
        this.balance = balance;
        this.balanceRevision++;
        this.ui.balance.string = balance?.toLocaleString('en-US') ?? '—';
    }

    private async openExchange(): Promise<void> {
        const params = this.params;
        if (!params || this.exchange) return;
        this.showStatus('');
        const owner = this.exchange = Symbol();
        const onClose = () => {
            if (this.exchange !== owner) return;
            this.exchange = undefined;
            this.ui.layout.active = true;
        };
        try {
            await Pages.open(UIID.Exchange, {
                balance: this.balance,
                refreshBalance: async () => {
                    const balance = await params.refreshBalance();
                    if (this.exchange === owner && balance !== undefined) this.setBalance(balance);
                    return balance;
                },
                onClose,
            });
            // 独立页面打开成功后再隐藏明细，返回时保留当前页与翻页游标。
            if (this.exchange === owner) this.ui.layout.active = false;
        } catch {
            if (this.params !== params) return;
            onClose();
            this.showStatus('清单加载失败，请重试');
        }
    }

    private showList(): void {
        this.ui.detail.active = false;
        this.ui.records.active = true;
        this.ui.fullReason.string = '';
    }

    private showDetail(index: number): void {
        const item = this.page?.items[index];
        if (!this.params || this.loading || this.exchange || !item) return;
        const ui = this.ui;
        ui.detailTitle.string = ui.descriptions[index].string;
        ui.detailCredit.active = item.delta > 0;
        ui.detailDebit.active = item.delta < 0;
        ui.detailTime.string = localTime(item.created_at);
        ui.detailChange.string = ui.changes[index].string;
        ui.detailChange.color = ui.changes[index].color;
        const before = item.balance_before.toLocaleString('en-US');
        const after = item.balance_after.toLocaleString('en-US');
        ui.detailBalance.string = `${before} → ${after}`;
        ui.detailId.string = item.ledger_id;
        ui.fullReason.string = item.reason || '未提供公开原因';
        ui.records.active = false;
        ui.detail.active = true;
        this.fitReason(true);
    }

    private fitReason(reset = false): void {
        const ui = this.ui;
        ui.fullReason.updateRenderData(true);
        const scroll = ui.viewport.getComponent(ScrollView)!;
        if (reset) scroll.scrollToTop(0);
        ui.scrollHint.active = scroll.getMaxScrollOffset().y > 0;
    }

    private async showPage(cursors: string[]): Promise<void> {
        const params = this.params;
        if (!params || this.loading || this.exchange) return;
        const revision = this.balanceRevision;
        this.showList();
        this.loading = true;
        this.render();
        let page: PointsPage;
        try {
            page = await params.api.history(cursors[cursors.length - 1]);
        } catch (error) {
            if (this.params !== params) return;
            this.loading = false;
            this.retry = cursors;
            this.render(unavailable(error));
            return;
        }
        if (this.params !== params) return;
        this.loading = false;
        this.retry = undefined;
        this.page = page;
        this.cursors = cursors;
        // 清单可能已经刷新余额，较早的流水响应只更新明细。
        if (this.balanceRevision === revision) {
            this.setBalance(page.balance);
            params.onBalance(page.balance);
        }
        this.render();
    }

    private enable(button: Button, enabled: boolean): void {
        button.interactable = enabled;
        const alpha = button.node.getComponent(UIOpacity) ?? button.node.addComponent(UIOpacity);
        alpha.opacity = enabled ? 255 : 105;
    }

    private showStatus(message: string): void {
        this.ui.status.string = message;
        this.ui.pageNumber.node.active = !message;
    }

    private render(error = ''): void {
        const ui = this.ui;
        const items = this.page?.items ?? [];
        this.enable(this.refresh, !this.loading);
        this.enable(this.previous, !this.loading && this.cursors.length > 0);
        this.enable(this.next, !this.loading && !!this.page?.next_before);
        ui.refreshText.string = this.loading ? '加载中' : error ? '重试' : '刷新';
        ui.empty.active = !items.length;
        ui.message.string = error || (this.loading ? '正在加载积分明细…' : '暂无积分变动记录');
        this.showStatus(items.length ? error : '');
        ui.pager.active = !!this.page && (!!this.page.next_before || this.cursors.length > 0);
        ui.pageNumber.string = `第 ${this.cursors.length + 1} 页`;
        ui.entries.forEach((node, i) => {
            const entry = items[i];
            node.active = !!entry;
            if (!entry) return;
            const credit = entry.delta > 0;
            ui.credits[i].active = credit;
            ui.debits[i].active = !credit;
            ui.descriptions[i].string = credit ? '积分发放' : '积分扣除';
            this.detailButtons[i].interactable = !this.loading;
            ui.times[i].string = localTime(entry.created_at).slice(0, 16);
            ui.changes[i].string = (credit ? '+' : '−') + Math.abs(entry.delta).toLocaleString('en-US');
            ui.changes[i].color = credit ? new Color(119, 239, 210) : new Color(255, 173, 152);
        });
    }
}

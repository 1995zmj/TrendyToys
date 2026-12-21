import { _decorator, Button, Color, Label, ScrollView, Sprite, UIOpacity, UITransform } from 'cc';
import { pointsExchange } from '../GameTables';
import type { PointsExchangeItem } from '../PointsExchange';
import { ExchangeBinding } from '../bindings/ExchangeBinding';
import { BaseView } from '../ui/BaseView';
import { Pages } from '../ui/Pages';
import { UIID } from '../ui/UIAssets';
import { applyLayout, fitRoot, readViewport } from '../ui/ViewLayout';

const { ccclass } = _decorator;

const haloColors: Record<string, Color> = {
    energy: new Color(81, 241, 189),
    coin: new Color(255, 199, 99),
    gem: new Color(87, 211, 255),
    cards: new Color(204, 147, 255),
    packs: new Color(144, 158, 255),
    toys: new Color(255, 166, 193),
};

interface ExchangeParams {
    balance?: number;
    refreshBalance: () => Promise<number | undefined>;
    onClose: () => void;
}

@ccclass('ExchangeView')
export class ExchangeView extends BaseView {
    private binding?: ExchangeBinding;
    private get ui(): ExchangeBinding { return this.binding ??= this.requireBinding(ExchangeBinding); }
    private params?: ExchangeParams;
    private refresh!: Button;
    private previous!: Button;
    private next!: Button;
    private previousPrize!: Button;
    private nextPrize!: Button;
    private detailIndex?: number;
    private offers: PointsExchangeItem[] = [];
    private balance?: number;
    private page = 0;
    private loading = false;

    onAdded(params: ExchangeParams): boolean {
        const ui = this.ui;
        if (!this.refresh) {
            this.setGameShow();
            this.button(ui.closeBtn, () => {
                if (this.detailIndex !== undefined) this.showPage(this.page);
                else Pages.close(UIID.Exchange);
            });
            this.refresh = this.button(ui.refresh, () => this.refreshBalance());
            this.previous = this.button(ui.previous, () => this.showPage(this.page - 1));
            this.next = this.button(ui.next, () => this.showPage(this.page + 1));
            ui.offers.forEach((node, i) => this.button(node, () => this.showDetail(this.page * ui.offers.length + i)));
            this.button(ui.back, () => this.showPage(this.page));
            this.previousPrize = this.button(ui.previousPrize, () => this.showDetail(this.detailIndex! - 1));
            this.nextPrize = this.button(ui.nextPrize, () => this.showDetail(this.detailIndex! + 1));
        }
        this.params = params;
        this.loading = false;
        this.offers = pointsExchange();
        this.page = 0;
        this.detailIndex = undefined;
        this.showBalance(params.balance);
        void this.refreshBalance();
        return true;
    }

    onBeforeRemove(): void {
        const params = this.params;
        this.params = undefined;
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
        if (this.ui.detail.active) this.fitDescription();
    }

    protected onGameShow(): void {
        void this.refreshBalance();
    }

    // 表格分页在本地完成，刷新余额期间也能浏览，重新打开后忽略旧请求。
    private async refreshBalance(): Promise<void> {
        const params = this.params;
        if (!params || this.loading) return;
        this.loading = true;
        this.enable(this.refresh, false);
        this.ui.refreshText.string = '加载中';
        this.ui.note.string = '仅供查看，不扣除积分';
        let balance: number | undefined;
        try {
            balance = await params.refreshBalance();
        } catch {
            // 保留最近已知的余额，用户仍可查看清单并重试。
        }
        if (this.params !== params) return;
        this.loading = false;
        this.enable(this.refresh, true);
        this.ui.refreshText.string = balance === undefined ? '重试' : '刷新';
        if (balance === undefined) this.ui.note.string = '余额刷新失败，清单仅供查看';
        else if (balance !== this.balance) this.showBalance(balance);
    }

    private enable(button: Button, enabled: boolean): void {
        button.interactable = enabled;
        const alpha = button.node.getComponent(UIOpacity) ?? button.node.addComponent(UIOpacity);
        alpha.opacity = enabled ? 255 : 105;
    }

    private showBalance(balance?: number): void {
        const ui = this.ui;
        this.balance = balance;
        ui.balance.string = balance?.toLocaleString('en-US') ?? '—';
        ui.summary.string = `共 ${this.offers.length} 件奖品`;
        if (balance !== undefined && this.offers.length) {
            const count = this.offers.filter(item => item.points <= balance).length;
            ui.summary.string = `${count} 项积分充足`;
        }
        if (this.detailIndex === undefined) this.showPage(this.page);
        else this.showState(this.offers[this.detailIndex], ui.detailState);
    }

    private showState(item: PointsExchangeItem, state: Label): void {
        const balance = this.balance;
        const enough = balance !== undefined && balance >= item.points;
        state.string = balance === undefined ? '—' : enough ? '积分充足'
            : '还差 ' + (item.points - balance).toLocaleString('en-US');
        state.color = enough ? new Color(119, 239, 210) : new Color(180, 198, 222);
    }

    private showArt(item: PointsExchangeItem, image: Sprite, halo: Sprite): void {
        const ui = this.ui;
        const source = ui.iconSources[ui.itemIds.findIndex(id => id === item.itemId)] ?? ui.iconSources[0];
        image.spriteFrame = source.spriteFrame;
        image.color = source.color;
        halo.color = haloColors[item.itemId] ?? haloColors.coin;
    }

    private showPage(index: number): void {
        const ui = this.ui;
        const size = ui.offers.length;
        const pages = Math.ceil(this.offers.length / size);
        if (index < 0 || index >= Math.max(1, pages)) return;
        this.page = index;
        this.detailIndex = undefined;
        ui.detail.active = false;
        ui.list.active = true;
        ui.empty.active = !this.offers.length;
        ui.pager.active = pages > 1;
        ui.note.node.active = !ui.pager.active;
        ui.pageNumber.string = pages > 1 ? `第 ${index + 1} / ${pages} 页` : '';
        this.enable(this.previous, index > 0);
        this.enable(this.next, index + 1 < pages);
        ui.offers.forEach((node, i) => {
            const item = this.offers[index * size + i];
            node.active = !!item;
            if (!item) return;
            this.showArt(item, ui.itemIcons[i], ui.halos[i]);
            ui.itemNames[i].string = item.name;
            ui.quantities[i].string = '×' + item.quantity.toLocaleString('en-US');
            ui.prices[i].string = item.points.toLocaleString('en-US') + ' 积分';
            this.showState(item, ui.states[i]);
        });
    }

    private showDetail(index: number): void {
        const item = this.offers[index];
        if (!item) return;
        const ui = this.ui;
        this.detailIndex = index;
        this.page = Math.floor(index / ui.offers.length);
        ui.list.active = false;
        ui.pager.active = false;
        ui.note.node.active = true;
        ui.detail.active = true;
        this.showArt(item, ui.detailIcon, ui.detailHalo);
        this.showState(item, ui.detailState);
        const quantity = item.quantity.toLocaleString('en-US');
        ui.detailName.string = item.name;
        ui.detailQuantity.string = '每份数量  ×' + quantity;
        ui.detailPrice.string = '所需积分  ' + item.points.toLocaleString('en-US');
        ui.description.string = item.description || `每份包含${item.name} ×${quantity}。`;
        this.enable(this.previousPrize, index > 0);
        this.enable(this.nextPrize, index + 1 < this.offers.length);
        this.fitDescription(true);
    }

    private fitDescription(reset = false): void {
        const ui = this.ui;
        ui.description.updateRenderData(true);
        const scroll = ui.viewport.getComponent(ScrollView)!;
        if (reset) scroll.scrollToTop(0);
        ui.scrollHint.active = scroll.getMaxScrollOffset().y > 0;
    }
}

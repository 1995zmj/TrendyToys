import { _decorator, Button, Prefab } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import { AuthError, PlayerSession } from '../AuthService';
import type { PointsApi } from '../PointsApi';
import type { AccountWish } from '../wish/AccountWish';
import { HomeBinding } from '../bindings/HomeBinding';
import { BaseView } from '../ui/BaseView';
import { CommonDialog, DialogAction, DialogActions } from '../ui/CommonDialog';
import { Pages } from '../ui/Pages';
import { UIID, WishStageAsset } from '../ui/UIAssets';
import { fitPage, originalPosition, setArtMode } from '../ui/ViewLayout';
import { PlayerViewModel } from './PlayerViewModel';
import { WishPage, WishStage } from './WishStage';

const { ccclass } = _decorator;

interface HomeAccount {
    playerId: string;
    displayName: string;
    guest: boolean;
    balance?: number;
    inventory?: PlayerSession['inventory'];
    pointsApi: Pick<PointsApi, 'history'>;
    accountWish: AccountWish;
}

export interface HomeParams extends HomeAccount {
    accountLabel: string;
    bindPlatform?: () => Promise<HomeAccount>;
    logout: () => Promise<void>;
}

const unavailable: Record<string, string> = {
    mail: '邮件', home: '我的小屋', friends: '好友', guild: '公会', calendar: '每日签到',
    order: '订单', pass: '通行证', gift: '限时礼包', doll: '玩偶', task: '任务',
    trophy: '成就', event: '活动', shop: '商店', workshop: '合成工坊',
};
const promotions = [
    ['月下星愿', '星海列车', '皮肤祈愿', 'gacha'],
    ['星织之约', '汐月的故事', '系列展示', 'character'],
    ['星夜工坊', '制作限定玩偶', '系列展示', 'order'],
];

@ccclass('HomeView')
export class HomeView extends BaseView {
    private binding?: HomeBinding;
    private get ui(): HomeBinding { return this.binding ??= this.requireBinding(HomeBinding); }
    private params!: HomeParams;
    private player!: PlayerViewModel;
    private readonly modal = CommonDialog.scope();
    private readonly accountModal = CommonDialog.scope();
    private readonly bagModal = CommonDialog.scope();
    private readonly wishModal = CommonDialog.scope();
    private banner = 0;
    private wishStage?: WishStage;
    private openingStage = false;
    private pointsDialog?: symbol;

    onAdded(params: HomeParams): boolean {
        const ui = this.ui;
        this.params = params;
        this.player = new PlayerViewModel(params.inventory, params.balance);
        this.setGameShow();
        this.bindInventory();
        ui.playerName.string = params.displayName;
        ui.accountType.string = params.guest ? '游客' : params.accountLabel;
        ui.buttons.forEach((button, index) => this.button(button, () => this.open(ui.buttonIds[index])));
        this.button(ui.restore, () => this.showArt(false), Button.Transition.NONE);
        ui.notice.string = '月潮星愿 · 星织师汐月';
        this.selectBanner(0);
        this.updateClock();
        this.schedule(this.updateClock, 10);
        if (!params.inventory) void this.refreshInventory();
        return true;
    }

    onBeforeRemove(): void {
        this.params?.accountWish.dispose();
        this.closePoints();
        this.wishModal.close();
        this.bagModal.close();
        this.accountModal.close();
        this.modal.close();
    }

    protected onDestroy(): void {
        if (this.params && !this.params.accountWish.disposed) this.onBeforeRemove();
        this.player?.dispose();
        super.onDestroy();
    }

    protected fit(): void {
        const ui = this.ui;
        const layout = fitPage(this.node, ui, { portrait: 0.15, landscape: 0.15 });
        if (!layout) return;
        const { portrait, design, dx, dy, screenW, centerX, fill } = layout;
        fill(ui.vignette);
        ui.footer.width = screenW;
        for (const item of ui.hud.children) {
            if (item === ui.vignette) continue;
            const original = originalPosition(item);
            const footer = item === ui.footer.node;
            const bottom = original.y < -design.height * 0.37;
            const horizontal = bottom && (portrait || item !== ui.workshop)
                ? original.x * (1 + 2 * dx / design.width) : original.x + Math.sign(original.x) * dx;
            const vertical = portrait && original.y > -design.height * 0.10 ? dy : Math.sign(original.y) * dy;
            item.setPosition(footer ? centerX : horizontal, original.y + vertical);
        }
    }

    private updateClock(): void {
        this.ui.clock.string = oops.timer.getClientDate().toTimeString().slice(0, 5);
    }

    protected onGameShow(): void {
        this.updateClock();
        if (this.ui.layout.active && !this.openingStage && !this.pointsDialog) void this.refreshInventory();
    }

    private showArt(viewing: boolean): void {
        setArtMode(this.ui, viewing);
        this.modal.close();
    }

    private bindInventory(): void {
        const ui = this.ui;
        for (const key of ['energy', 'coin', 'gem', 'packs'] as const) this.player.bindLabel(key, ui[key]);
        // 旧版 game 包的大厅预制体尚未挂载积分标签。
        if (ui.points) {
            this.player.bindLabel('points', ui.points, '  ›');
            this.button(ui.points.node, () => this.openPoints());
        }
        this.player.bindActive('hasPacks', ui.packs.node);
        this.player.bindActive('hasPacks', ui.packBadge);
        // 等服务端提供等级、体力上限和活动状态后再展示。
        for (const part of [ui.energyLimit, ...ui.guestProgress, ...ui.badges]) part.active = false;
    }

    private selectBanner(index: number): void {
        const [title, subtitle, tag] = promotions[index];
        const ui = this.ui;
        const marks = ui.bannerMarks;
        const selected = marks[this.banner].spriteFrame;
        const other = marks[(this.banner + 1) % marks.length].spriteFrame;
        this.banner = index;
        marks.forEach((mark, i) => {
            ui.bannerArt[i].active = i === index;
            mark.spriteFrame = i === index ? selected : other;
            ui.bannerSizes[i].width = i === index ? 24 : 10;
        });
        ui.bannerTag.string = tag;
        ui.bannerTitle.string = title;
        ui.bannerSubtitle.string = subtitle;
    }

    private dialog(title: string, content: string, choices: DialogActions = [this.back()]): void {
        this.modal.show(title, content, choices);
    }

    private openAccount(): void {
        const { playerId, displayName, accountLabel, bindPlatform } = this.params;
        const player = `${displayName}\nID ${playerId}\n${this.player.points}`;
        const logout: DialogAction = ['退出登录', () => this.exit()];
        if (!this.params.guest) {
            return this.accountModal.show('当前账号', player + '\n' + accountLabel + '登录', [this.back(), logout]);
        }
        const warning = '换设备或清缓存可能丢失账号';
        const note = bindPlatform ? '绑定后可用' + accountLabel + '找回账号' : '网页版暂不支持绑定';
        const action: DialogAction = bindPlatform
            ? ['绑定' + accountLabel, () => this.confirmBind()] : this.back();
        this.accountModal.show('游客账号 · 未绑定', [player, warning, note].join('\n'), [action, logout]);
    }

    private confirmBind(): void {
        const label = this.params.accountLabel;
        this.dialog('绑定' + label,
            `请确认当前${label}是你本人的账号。\n绑定后改用${label}登录，暂不支持换绑。\n原角色、积分和库存都会保留。`,
            [['确认绑定', () => this.bindAccount()], ['取消', () => this.openAccount()]]);
    }

    private async bindAccount(): Promise<void> {
        const { accountLabel, bindPlatform, accountWish } = this.params;
        if (!bindPlatform) return;
        let bound: HomeAccount;
        // CommonDialog 会在异步回调期间禁用按钮和关闭入口。
        try {
            bound = await bindPlatform();
        } catch (error) {
            if (!this.isValid || accountWish.disposed) return;
            if (error instanceof AuthError && error.code === 'PLATFORM_ALREADY_BOUND') {
                return this.dialog('账号已占用',
                    `这个${accountLabel}已有其他角色，无法绑定。\n两个账号都已保留，未合并数据。\n可退出后用${accountLabel}登录原角色。`,
                    [['继续游戏'], ['退出登录', () => this.exit()]]);
            }
            const message = error instanceof AuthError ? error.message : '无法确认绑定结果，请稍后重试。';
            this.dialog('绑定提示', message, [['返回账号', () => this.openAccount()], ['退出登录', () => this.exit()]]);
            return;
        }
        if (!this.isValid || accountWish.disposed) {
            bound.accountWish.dispose();
            return;
        }
        // 绑定会使游客令牌失效。未确认的订单按同一个玩家 ID 在新会话恢复。
        accountWish.dispose();
        this.closePoints();
        this.wishStage?.node.destroy();
        this.wishStage = undefined;
        this.params = { ...this.params, ...bound, bindPlatform: undefined };
        this.player.replaceAccount(bound.inventory, bound.balance);
        if (!bound.inventory) void this.refreshInventory();
        this.ui.playerName.string = bound.displayName;
        this.ui.accountType.string = accountLabel;
        this.dialog('绑定成功',
            `角色、积分和账号库存已保留。\n下次请用同一${accountLabel}账号登录。`);
    }

    private async exit(): Promise<void> {
        try {
            await this.params.logout();
        } catch (error) {
            console.warn('[HomeView]', error);
            if (!this.isValid) return;
            this.dialog('退出登录', '返回登录页失败，请重试。', [['重试', () => this.exit()], this.back()]);
        }
    }

    private back(): DialogAction { return ['返回大厅']; }

    private async refreshInventory(): Promise<void> {
        const { accountWish } = this.params;
        try {
            await accountWish.refreshInventory();
        } catch {
            if (!accountWish.disposed && this.bagModal.isOpen()) this.showInventory('刷新失败');
            return;
        }
        if (accountWish.disposed) return;
        const previous = this.player.points;
        if (accountWish.inventory) this.player.replaceAccount(accountWish.inventory, accountWish.balance);
        // 请求期间玩家可能已经关闭弹窗或进入绑定确认。
        if (this.accountModal.isOpen() && previous !== this.player.points) this.openAccount();
        if (this.bagModal.isOpen()) this.showInventory();
    }

    private showInventory(status?: string): void {
        const items = this.player.account;
        const title = '账号库存' + (status ? ' · ' + status : '');
        const actions: DialogActions = [['查看图鉴', () => this.openStage('book')], ['积分明细', () => this.openPoints()]];
        if (!items) return this.bagModal.show(title, '暂未获取到账号库存。', actions);
        const skins = Object.keys(items).filter(id => /^char\d{6}$/.test(id)).length;
        const lines = [
            `体力 ${items.energy ?? 0}　金币 ${items.coin ?? 0}`,
            `星钻 ${items.gem ?? 0}　卡包 ${items.packs ?? 0}`,
            this.player.points,
            `玩偶 ${items.toys ?? 0}　卡片 ${items.cards ?? 0}　皮肤 ${skins} 种`,
        ];
        this.bagModal.show(title, lines.join('\n'), actions);
    }

    private async openPoints(): Promise<void> {
        const { accountWish, pointsApi } = this.params;
        if (this.pointsDialog || this.openingStage || accountWish.disposed || !this.ui.layout.active) return;
        this.bagModal.close();
        // 每次打开独立标记，关闭后丢弃上一页迟到的余额和关闭回调。
        const owner = this.pointsDialog = Symbol();
        const current = () => this.pointsDialog === owner && !accountWish.disposed;
        const onClose = () => {
            if (this.pointsDialog === owner) this.pointsDialog = undefined;
        };
        try {
            await Pages.open(UIID.Points, {
                api: pointsApi,
                balance: this.player.pointBalance,
                refreshBalance: async () => {
                    if (!current()) return;
                    await accountWish.refreshInventory();
                    if (!current()) return;
                    if (accountWish.inventory) this.player.replaceAccount(accountWish.inventory, accountWish.balance);
                    return this.player.pointBalance;
                },
                onBalance: balance => {
                    if (!current()) return;
                    accountWish.updateBalance(balance);
                    this.player.updateBalance(balance);
                },
                onClose,
            });
        } catch (error) {
            if (!this.isValid || accountWish.disposed || (this.pointsDialog && this.pointsDialog !== owner)) return;
            onClose();
            console.warn('[HomeView] 积分明细加载失败', error);
            this.dialog('积分明细', '加载失败，请稍后重试。', [['重试', () => this.openPoints()], this.back()]);
        }
    }

    private closePoints(): void {
        if (!this.pointsDialog) return;
        this.pointsDialog = undefined;
        Pages.close(UIID.Points);
    }

    private async openStage(page: WishPage): Promise<void> {
        if (this.openingStage || this.pointsDialog) return;
        this.openingStage = true;
        this.modal.close();
        this.bagModal.close();
        const { layout } = this.ui;
        const leave = () => {
            this.wishModal.close();
            this.wishStage?.leaveStage();
            layout.active = true;
        };
        try {
            if (!this.wishStage) {
                const prefab = await this.load(WishStageAsset.bundle, WishStageAsset.prefab, Prefab);
                if (!this.isValid || !this.node.activeInHierarchy) return;
                if (!prefab) throw new Error('无法加载星海列车');
                const { accountWish } = this.params;
                this.wishStage = WishStage.attach(this.node, prefab, {
                    player: this.player, modal: this.wishModal, leave, accountWish, homeLayout: layout,
                    relogin: () => {
                        if (!accountWish.disposed) return this.exit();
                    },
                });
            }
            this.wishStage.show(page);
            layout.active = false;
        } catch (error) {
            if (!this.isValid) return;
            console.warn('[WishStage]', error);
            leave();
            this.dialog('星海列车', '加载失败，请稍后重试。', [['重试', () => this.openStage(page)], this.back()]);
        } finally {
            this.openingStage = false;
        }
    }

    private open(id: string): void {
        if (this.openingStage || this.pointsDialog) return;
        if (id.startsWith('promo-page-')) return this.selectBanner(Number(id.slice(-1)));
        if (id === 'promo') id = promotions[this.banner][3];
        if (id === 'notice' || id === 'bell') id = 'event';
        switch (id) {
            case 'bag': case 'energy': case 'coin': case 'gem': case 'pack':
                this.showInventory('同步中');
                void this.refreshInventory();
                return;
            case 'gacha': case 'book':
                void this.openStage(id);
                return;
            case 'eye': return this.showArt(true);
            case 'profile': case 'settings':
                this.openAccount();
                void this.refreshInventory();
                return;
            case 'menu': return this.modal.showContent('更多功能', this.ui.moreMenu);
            case 'chat': case 'heart': case 'character':
                return this.dialog('星织师 · 汐月', '“在每只玩偶的心口，我都缝进了一颗星星。”',
                    [['欣赏原画', () => this.showArt(true)], this.back()]);
        }
        const title = unavailable[id] ?? '功能';
        this.dialog(title, id === 'order' ? '当前没有待交付的订单。' : title + '暂未开放。');
    }
}

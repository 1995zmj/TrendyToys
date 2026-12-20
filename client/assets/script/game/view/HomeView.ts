import { _decorator, Button, Prefab } from 'cc';
import { EventMessage } from 'db://oops-framework/core/common/event/EventMessage';
import { oops } from 'db://oops-framework/core/Oops';
import { AuthError, PlayerSession } from '../AuthService';
import { TrialSession, type TrialChange } from '../TrialSession';
import { TrialPresenter } from '../TrialPresenter';
import type { AccountWish } from '../wish/AccountWish';
import { HomeBinding } from '../bindings/HomeBinding';
import { BaseView } from '../ui/BaseView';
import { CommonDialog, DialogAction, DialogActions } from '../ui/CommonDialog';
import { playEffect } from '../ui/GameAudio';
import { WishStageAsset } from '../ui/UIAssets';
import { fitPage, originalPosition, setArtMode } from '../ui/ViewLayout';
import { PlayerViewModel, playerBadges } from './PlayerViewModel';
import { WishPage, WishStage } from './WishStage';

const { ccclass } = _decorator;

export interface HomeParams {
    /** 仅 Creator 的本地试玩没有玩家身份。 */
    playerId: string | null;
    displayName: string;
    inventory?: PlayerSession['inventory'];
    accountWish?: AccountWish;
    accountLabel: string;
    bindPlatform?: () => Promise<PlayerSession>;
    trial: TrialSession;
    logout: () => Promise<void>;
}
const promotions = [
    ['月下星愿', '星海列车', '皮肤祈愿', 'gacha'],
    ['星织之约', '汐月的故事', '角色档案', 'character'],
    ['星夜工坊', '制作限定玩偶', '委托进行中', 'order'],
];

@ccclass('HomeView')
export class HomeView extends BaseView {
    private binding?: HomeBinding;
    private get ui(): HomeBinding { return this.binding ??= this.requireBinding(HomeBinding); }
    private params!: HomeParams;
    private presenter!: TrialPresenter;
    private player!: PlayerViewModel;
    private readonly modal = CommonDialog.scope();
    private readonly wishModal = CommonDialog.scope();
    private banner = 0;
    private wishStage?: WishStage;
    private openingStage = false;
    private boundDuringTrial = false;

    private get guest(): boolean { return this.params.trial.guest; }

    onAdded(params: HomeParams): boolean {
        const ui = this.ui;
        this.params = params;
        this.boundDuringTrial = false;
        this.player = new PlayerViewModel(params.trial, params.inventory);
        this.presenter = new TrialPresenter(params.trial, this.modal, () => this.open('gacha'));
        this.on(TrialSession.Changed, this.onTrialChanged, this);
        this.on(EventMessage.GAME_SHOW, this.updateClock, this);
        this.bindInventory();
        ui.playerName.string = params.displayName;
        ui.accountType.string = params.playerId === null ? '离线' : this.guest ? '试玩' : params.accountLabel;
        for (const part of ui.guestProgress) part.active = this.guest;
        ui.buttons.forEach((button, index) => this.button(button, () => this.open(ui.buttonIds[index])));
        this.button(ui.restore, () => this.showArt(false), Button.Transition.NONE);
        if (!this.guest) ui.notice.string = '月潮星愿 · 星织师汐月';
        this.selectBanner(0);
        this.updateClock();
        this.schedule(this.updateClock, 10);
        return true;
    }

    onBeforeRemove(): void {
        this.disposeAccountWish();
        this.wishModal.close();
        this.modal.close();
    }

    protected onDestroy(): void {
        this.disposeAccountWish();
        this.player?.dispose();
        super.onDestroy();
    }

    private disposeAccountWish(): void {
        if (!this.params?.accountWish) return;
        this.params.accountWish.dispose();
        this.params.accountWish = undefined;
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

    private showArt(viewing: boolean): void {
        setArtMode(this.ui, viewing);
        this.modal.close();
    }

    private bindInventory(): void {
        const ui = this.ui;
        for (const key of ['energy', 'coin', 'gem', 'packs'] as const) this.player.bindLabel(key, ui[key]);
        this.player.bindActive('guest', ui.energyLimit);
        this.player.bindActive('hasPacks', ui.packs.node);
        this.player.bindActive('hasPacks', ui.packBadge);
        playerBadges.forEach((key, index) => this.player.bindActive(key, ui.badges[index]));
    }

    private onTrialChanged(_event: string, source: TrialSession, change: TrialChange): void {
        if (source !== this.params.trial) return;
        this.player.sync();
        if (change === 'claim' || change === 'order') void playEffect('coin');
        if (change === 'pack') void playEffect('win');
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
        ui.bannerTag.string = this.guest || promotions[index][3] === 'gacha' ? tag : '系列展示';
        ui.bannerTitle.string = title;
        ui.bannerSubtitle.string = subtitle;
    }

    private dialog(title: string, content: string, choices: DialogActions = [this.back()]): void {
        this.modal.show(title, content, choices);
    }

    private openAccount(): void {
        const { playerId, displayName, accountLabel, bindPlatform } = this.params;
        if (playerId === null) {
            return this.dialog('本地试玩', '本次预览未登录服务器。\n试玩进度退出后重置，不影响原账号。', [
                this.back(), ['退出试玩', () => this.exit()],
            ]);
        }
        const player = `${displayName}\nID ${playerId}`;
        const logout: DialogAction = ['退出登录', () => this.exit()];
        if (!this.guest || this.boundDuringTrial) {
            const mode = this.boundDuringTrial ? '已绑定' + accountLabel + ' · 退出后试玩重置' : accountLabel + '登录';
            return this.dialog('当前账号', player + '\n' + mode, [this.back(), logout]);
        }
        const warning = '换设备或清缓存可能丢失账号';
        const note = bindPlatform ? '绑定后可用' + accountLabel + '找回账号' : '网页版暂不支持绑定';
        const action: DialogAction = bindPlatform
            ? ['绑定' + accountLabel, () => this.confirmBind()] : this.back();
        this.dialog('游客账号 · 未绑定', [player, warning, note].join('\n'), [action, logout]);
    }

    private confirmBind(): void {
        const label = this.params.accountLabel;
        this.dialog('绑定' + label,
            `请确认当前${label}是你本人的账号。\n绑定后改用${label}登录，暂不支持换绑。\n保留角色、积分和库存，试玩进度退出后重置。`,
            [['确认绑定', () => this.bindAccount()], ['取消', () => this.openAccount()]]);
    }

    private async bindAccount(): Promise<void> {
        const { accountLabel, bindPlatform } = this.params;
        if (this.boundDuringTrial || !bindPlatform) return;
        // CommonDialog 会在异步回调期间禁用按钮和关闭入口。
        try {
            const bound = await bindPlatform();
            if (bound?.inventory) this.params.inventory = bound.inventory;
        } catch (error) {
            if (!this.isValid) return;
            if (error instanceof AuthError && error.code === 'PLATFORM_ALREADY_BOUND') {
                return this.dialog('账号已占用',
                    `这个${accountLabel}已有其他角色，无法绑定。\n两个账号都已保留，未合并数据。\n可退出后用${accountLabel}登录原角色。`,
                    [['继续试玩'], ['退出登录', () => this.exit()]]);
            }
            const message = error instanceof AuthError ? error.message : '无法确认绑定结果，请稍后重试。';
            this.dialog('绑定提示', message, [['返回账号', () => this.openAccount()], ['退出登录', () => this.exit()]]);
            return;
        }
        if (!this.isValid) return;
        // 更换登录方式不重建本次试玩，退出后仍按原规则清空临时道具。
        this.boundDuringTrial = true;
        this.ui.accountType.string = accountLabel;
        this.dialog('绑定成功',
            `角色、积分和账号库存已保留。\n下次请用同一${accountLabel}账号登录。\n本次试玩可继续，退出后重置。`);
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

    private openInventory(): void {
        const items = this.guest ? this.params.inventory : this.player.account;
        if (!items || (this.guest && !Object.keys(items).length)) return this.presenter.open('bag');
        const skins = Object.keys(items).filter(id => /^char\d{6}$/.test(id)).length;
        const lines = [
            `体力 ${items.energy ?? 0}　金币 ${items.coin ?? 0}`,
            `星钻 ${items.gem ?? 0}　卡包 ${items.packs ?? 0}`,
            `玩偶 ${items.toys ?? 0}　卡片 ${items.cards ?? 0}　皮肤 ${skins} 种`,
        ];
        const action: DialogAction = this.guest
            ? ['试玩背包', () => this.presenter.open('bag')]
            : ['查看图鉴', () => this.openStage('book')];
        this.dialog('账号库存', lines.join('\n'), [action, this.back()]);
    }

    private async openStage(page: WishPage): Promise<void> {
        if (this.openingStage) return;
        this.openingStage = true;
        this.modal.close();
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
                const { accountWish, trial } = this.params;
                this.wishStage = WishStage.attach(this.node, prefab, {
                    trial, player: this.player, modal: this.wishModal, leave, accountWish, homeLayout: layout,
                    relogin: () => {
                        if (accountWish && this.params.accountWish === accountWish) return this.exit();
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
        if (this.openingStage) return;
        if (id.startsWith('promo-page-')) return this.selectBanner(Number(id.slice(-1)));
        if (id === 'promo') id = promotions[this.banner][3];
        if (id === 'notice' || id === 'bell') id = 'event';
        switch (id) {
            case 'bag': return this.openInventory();
            case 'energy': case 'coin': case 'gem': case 'pack':
                if (!this.guest && this.player.account) return this.openInventory();
                break;
            case 'gacha': case 'book':
                void this.openStage(id);
                return;
            case 'eye': return this.showArt(true);
            case 'profile': case 'settings': return this.openAccount();
            case 'menu': return this.modal.showContent('更多功能', this.ui.moreMenu);
            case 'chat': case 'heart': case 'character':
                return this.dialog('星织师 · 汐月', '“在每只玩偶的心口，我都缝进了一颗星星。”',
                    [['欣赏原画', () => this.showArt(true)], this.back()]);
        }
        this.presenter.open(id);
    }
}

import { _decorator, Button, Node, Prefab, Sprite, UITransform } from 'cc';
import { EventMessage } from 'db://oops-framework/core/common/event/EventMessage';
import { oops } from 'db://oops-framework/core/Oops';
import { AuthError, PlayerSession } from '../AuthService';
import { TrialSession, type TrialChange } from '../TrialSession';
import { TrialPresenter } from '../TrialPresenter';
import { BaseView } from '../ui/BaseView';
import { CommonDialog, DialogAction, DialogActions } from '../ui/CommonDialog';
import { playEffect } from '../ui/GameAudio';
import { WishStageAsset } from '../ui/UIAssets';
import { fitPage, layouts, originalPosition, setArtMode } from '../ui/ViewLayout';
import { PlayerViewModel, playerBadges } from './PlayerViewModel';
import { WishPage, WishStage } from './WishStage';

const { ccclass } = _decorator;
export interface HomeParams {
    /** 仅 Creator 的本地试玩没有玩家身份。 */
    playerId: string | null;
    displayName: string;
    inventory?: PlayerSession['inventory'];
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
    private params!: HomeParams;
    private presenter!: TrialPresenter;
    private player!: PlayerViewModel;
    private readonly modal = CommonDialog.scope();
    private readonly wishModal = CommonDialog.scope();
    private moreMenu!: Node;
    private banner = 0;
    private wishStage?: WishStage;
    private openingStage = false;
    private boundDuringTrial = false;

    private get guest(): boolean { return this.params.trial.guest; }

    onAdded(params: HomeParams): boolean {
        this.params = params;
        this.boundDuringTrial = false;
        this.player = new PlayerViewModel(params.trial, params.inventory);
        this.presenter = new TrialPresenter(params.trial, this.modal, () => this.open('gacha'));
        this.on(TrialSession.Changed, this.onTrialChanged, this);
        this.on(EventMessage.GAME_SHOW, this.updateClock, this);
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            this.bindInventory(hud);
            this.label(hud + 'profile/label1').string = params.displayName;
            this.label(hud + 'profile/label2').string = params.playerId === null ? '离线' : this.guest ? '试玩' : params.accountLabel;
            for (const part of ['progress', 'track']) this.part(hud + 'profile/' + part).active = this.guest;
            for (const button of this.part(layout + '/HUD').children) {
                if (button.name === 'vignette' || button.name === 'footer') continue;
                this.button(hud + button.name, () => this.open(button.name));
            }
            this.button(layout + '/Restore', () => this.showArt(false), Button.Transition.NONE);
        }
        this.moreMenu = this.part('MoreMenu');
        for (const item of this.moreMenu.children) {
            this.button('MoreMenu/' + item.name, () => this.open(item.name));
        }
        if (!this.guest) this.label('landscape/HUD/notice/label2').string = '月潮星愿 · 星织师汐月';
        this.selectBanner(0);
        this.updateClock();
        this.schedule(this.updateClock, 10);
        return true;
    }

    onBeforeRemove(): void {
        this.wishModal.close();
        this.modal.close();
    }

    protected onDestroy(): void {
        this.player?.dispose();
        super.onDestroy();
    }

    protected fit(): void {
        const layout = fitPage(this.node, { portrait: 0.15, landscape: 0.15 });
        if (!layout) return;
        const { current, portrait, design, dx, dy, screenW, centerX, fill } = layout;
        fill(this.part(current + '/HUD/vignette'));
        for (const item of this.part(current + '/HUD').children) {
            if (item.name === 'vignette') continue;
            const original = originalPosition(item);
            const footer = item.name === 'footer';
            if (footer) item.getComponent(UITransform)!.width = screenW;
            const bottom = original.y < -design.height * 0.37;
            const horizontal = bottom && (portrait || item.name !== 'workshop')
                ? original.x * (1 + 2 * dx / design.width) : original.x + Math.sign(original.x) * dx;
            const vertical = portrait && original.y > -design.height * 0.10 ? dy : Math.sign(original.y) * dy;
            item.setPosition(footer ? centerX : horizontal, original.y + vertical);
        }
    }

    private updateClock(): void {
        this.label('landscape/HUD/notice/label3').string = oops.timer.getClientDate().toTimeString().slice(0, 5);
    }

    private showArt(viewing: boolean): void {
        setArtMode(this.node, viewing);
        this.modal.close();
    }

    private bindInventory(hud: string): void {
        for (const key of ['energy', 'coin', 'gem'] as const) {
            this.player.bindLabel(key, this.label(hud + key + '/label1'));
        }
        this.player.bindActive('guest', this.part(hud + 'energy/label2'));
        const packs = this.label(hud + 'pack/label1');
        this.player.bindLabel('packs', packs);
        this.player.bindActive('hasPacks', packs.node);
        this.player.bindActive('hasPacks', this.part(hud + 'pack/badge'));
        for (const key of playerBadges) {
            const dot = this.node.getChildByPath(hud + key + '/badge');
            if (dot) this.player.bindActive(key, dot);
        }
    }

    private onTrialChanged(_event: string, source: TrialSession, change: TrialChange): void {
        if (source !== this.params.trial) return;
        this.player.sync();
        if (change === 'claim' || change === 'order') void playEffect('coin');
        if (change === 'wish' || change === 'pack') void playEffect('win');
    }

    private selectBanner(index: number): void {
        this.banner = index;
        const [title, subtitle, tag] = promotions[index];
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            const marks = promotions.map((_, i) => this.part(hud + 'promo-page-' + i).children[0]);
            const active = marks.find(n => n.getComponent(UITransform)!.width === 24)!;
            const inactive = marks.find(n => n !== active)!;
            const selected = active.getComponent(Sprite)!.spriteFrame;
            const other = inactive.getComponent(Sprite)!.spriteFrame;
            marks.forEach((mark, i) => {
                this.part(hud + 'promo/art' + i).active = i === index;
                mark.getComponent(Sprite)!.spriteFrame = i === index ? selected : other;
                mark.getComponent(UITransform)!.width = i === index ? 24 : 10;
            });
            this.label(hud + 'promo/label1').string = this.guest ? tag : '系列展示';
            this.label(hud + 'promo/label2').string = title;
            this.label(hud + 'promo/label3').string = subtitle;
        }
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
        for (const layout of layouts) {
            this.label(layout + '/HUD/profile/label2').string = accountLabel;
        }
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
        const items = this.params.inventory;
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
        const visible = (on: boolean) => {
            for (const dir of layouts) {
                this.part(dir + '/HUD').active = on;
                this.part(dir + '/Background').active = on;
            }
        };
        const leave = () => {
            this.wishModal.close();
            this.wishStage?.leaveStage();
            visible(true);
        };
        try {
            if (!this.wishStage) {
                const prefab = await this.load(WishStageAsset.bundle, WishStageAsset.prefab, Prefab);
                if (!this.isValid || !this.node.activeInHierarchy) return;
                if (!prefab) throw new Error('无法加载星海列车');
                this.wishStage = WishStage.attach(this.node, prefab, {
                    trial: this.params.trial, player: this.player, modal: this.wishModal, leave,
                });
            }
            this.wishStage.show(page);
            visible(false);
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
                if (!this.guest && this.params.inventory) return this.openInventory();
                break;
            case 'gacha': case 'book':
                void this.openStage(id);
                return;
            case 'eye': return this.showArt(true);
            case 'profile': case 'settings': return this.openAccount();
            case 'menu': return this.modal.showContent('更多功能', this.moreMenu);
            case 'chat': case 'heart': case 'character':
                return this.dialog('星织师 · 汐月', '“在每只玩偶的心口，我都缝进了一颗星星。”',
                    [['欣赏原画', () => this.showArt(true)], this.back()]);
        }
        this.presenter.open(id);
    }
}

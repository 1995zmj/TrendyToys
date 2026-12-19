import { _decorator, Button, Node, Prefab, Sprite, UITransform } from 'cc';
import { EventMessage } from 'db://oops-framework/core/common/event/EventMessage';
import { oops } from 'db://oops-framework/core/Oops';
import { TrialSession, type TrialChange } from '../TrialSession';
import { TrialPresenter } from '../TrialPresenter';
import { CommonDialog, DialogAction, DialogActions } from '../ui/CommonDialog';
import { playEffect } from '../ui/GameAudio';
import { WishStageAsset } from '../ui/UIAssets';
import { PlayerViewModel, playerBadges } from './PlayerViewModel';
import { WishPage, WishStage } from './WishStage';
import { layouts, MoontidePage } from './MoontidePage';

const { ccclass } = _decorator;
export interface HomeParams {
    displayName: string;
    accountLabel: string;
    trial: TrialSession;
    logout: () => Promise<void>;
}
const promotions = [
    ['月下星愿', '星海列车', '皮肤祈愿', 'gacha'],
    ['星织之约', '汐月的故事', '角色档案', 'character'],
    ['星夜工坊', '制作限定玩偶', '委托进行中', 'order'],
];

@ccclass('HomeView')
export class HomeView extends MoontidePage {
    private params!: HomeParams;
    private presenter!: TrialPresenter;
    private player!: PlayerViewModel;
    private readonly modal = CommonDialog.scope();
    private readonly wishModal = CommonDialog.scope();
    private moreMenu!: Node;
    private banner = 0;
    private wishStage?: WishStage;
    private openingStage = false;

    private get guest(): boolean { return this.params.trial.guest; }

    onAdded(params: HomeParams): boolean {
        this.params = params;
        this.player = new PlayerViewModel(params.trial);
        this.presenter = new TrialPresenter(params.trial, this.modal, () => this.open('gacha'));
        this.on(TrialSession.Changed, this.onTrialChanged, this);
        this.on(EventMessage.GAME_SHOW, this.updateClock, this);
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            this.bindInventory(hud);
            this.label(hud + 'profile/label1').string = params.displayName;
            this.label(hud + 'profile/label2').string = this.guest ? '试玩' : params.accountLabel;
            for (const part of ['progress', 'track']) this.part(hud + 'profile/' + part).active = this.guest;
            for (const button of this.part(layout + '/HUD').children) {
                if (button.name === 'vignette' || button.name === 'footer') continue;
                this.button(hud + button.name, () => this.open(button.name));
            }
            this.button(layout + '/Restore', () => this.showArt(false)).transition = Button.Transition.NONE;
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
        const layout = this.fitLayout({ portrait: 0.15, landscape: 0.15 });
        if (!layout) return;
        const { current, portrait, design, dx, dy, screenW, centerX, fill } = layout;
        fill(current + '/HUD/vignette');
        for (const item of this.part(current + '/HUD').children) {
            if (item.name === 'vignette') continue;
            const original = this.originalPosition(item);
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

    protected showArt(hidden: boolean): void {
        super.showArt(hidden);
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
            case 'gacha': case 'book':
                void this.openStage(id);
                return;
            case 'eye': return this.showArt(true);
            case 'profile': case 'settings': {
                const mode = this.guest ? '游客试玩 · 退出后重置试玩进度' : this.params.accountLabel;
                return this.dialog('当前账号', this.params.displayName + '\n' + mode,
                    [this.back(), ['退出登录', () => this.exit()]]);
            }
            case 'menu': return this.modal.showContent('更多功能', this.moreMenu);
            case 'chat': case 'heart': case 'character':
                return this.dialog('星织师 · 汐月', '“在每只玩偶的心口，我都缝进了一颗星星。”',
                    [['欣赏原画', () => this.showArt(true)], this.back()]);
        }
        this.presenter.open(id);
    }
}

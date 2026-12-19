import { _decorator, Button, Node, Sprite, UITransform } from 'cc';
import { GUEST_LOGIN_MODE, PlayerSession } from '../AuthService';
import { platform } from '../../platform/Platform';
import { CommonDialog, DialogAction, DialogActions } from '../ui/CommonDialog';
import { WishPage, WishStage } from './WishStage';
import { layouts, MoontidePage } from './MoontidePage';

const { ccclass } = _decorator;
export interface HomeParams { session: PlayerSession; logout: () => Promise<void>; }
const names: Record<string, string> = {
    energy: '体力', coin: '金币', gem: '星钻', bell: '公告', mail: '邮件', home: '我的小屋', friends: '好友',
    guild: '公会', calendar: '每日签到', chat: '星语', heart: '亲密度', order: '订单', pass: '通行证', gift: '限时礼包',
    character: '星织师 · 汐月', gacha: '祈愿', doll: '玩偶', bag: '背包', pack: '开包', book: '图鉴',
    task: '任务', trophy: '成就', event: '活动', shop: '商店', workshop: '合成工坊',
};
const promotions = [
    ['月下星愿', '星海列车', '皮肤祈愿', 'gacha'],
    ['星织之约', '汐月的故事', '角色档案', 'character'],
    ['星夜工坊', '制作限定玩偶', '委托进行中', 'order'],
];

@ccclass('HomeView')
export class HomeView extends MoontidePage {
    private session!: PlayerSession;
    private logout!: () => Promise<void>;
    private readonly modal = CommonDialog;
    private moreMenu!: Node;
    private banner = 0;
    // 仅限游客体验，在退出大厅时随页面释放。
    private readonly trial = { energy: 68, coin: 128640, gem: 3680, packs: 3, toys: 0, cards: 0 };
    private wishStage?: WishStage;
    private openingStage = false;
    private readonly claimed = new Set<string>();

    private get guest(): boolean { return this.session.mode === GUEST_LOGIN_MODE; }

    onAdded({ session, logout }: HomeParams): boolean {
        this.session = session;
        this.logout = logout;
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            this.label(hud + 'profile/label1').string = session.displayName;
            this.label(hud + 'profile/label2').string = this.guest ? '试玩' : platform.auth.option.label;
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
        this.refresh();
        this.selectBanner(0);
        this.updateClock();
        this.schedule(this.updateClock, 10);
        return true;
    }

    onBeforeRemove(): void {
        this.modal.close();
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
        this.label('landscape/HUD/notice/label3').string = new Date().toTimeString().slice(0, 5);
    }

    protected showArt(hidden: boolean): void {
        super.showArt(hidden);
        this.modal.close();
    }

    private refresh(): void {
        const t = this.trial;
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            for (const key of ['energy','coin','gem'] as const) {
                this.label(hud + key + '/label1').string = this.guest ? t[key].toLocaleString('en-US') : '—';
            }
            this.part(hud + 'energy/label2').active = this.guest;
            this.label(hud + 'pack/label1').string = String(t.packs);
            this.part(hud + 'pack/label1').active = this.part(hud + 'pack/badge').active = this.guest && t.packs > 0;
            for (const key of ['mail','calendar','gift','task','order','event']) {
                const dot = this.part(layout + '/HUD').getChildByPath(key+'/badge');
                if (dot) dot.active = this.guest && !this.claimed.has(key);
            }
        }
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
            await this.logout();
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
            if (this.wishStage) this.wishStage.node.active = false;
            visible(true);
            this.refresh();
        };
        try {
            if (!this.wishStage) {
                const prefab = await WishStage.load();
                if (!this.isValid || !this.node.activeInHierarchy) return;
                this.wishStage = WishStage.attach(this.node, prefab, {
                    trial: this.trial, guest: this.guest, modal: this.modal, leave,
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
        const go = (key: string): DialogAction => [names[key], () => this.open(key)];
        const title = names[id];
        switch (id) {
            case 'gacha': case 'book':
                void this.openStage(id);
                return;
            case 'eye': return this.showArt(true);
            case 'profile': case 'settings': {
                const mode = this.guest ? '游客试玩 · 退出后重置试玩进度' : platform.auth.option.label;
                return this.dialog('当前账号', this.session.displayName + '\n' + mode,
                    [this.back(), ['退出登录', () => this.exit()]]);
            }
            case 'menu': return this.modal.showContent('更多功能', this.moreMenu);
            case 'chat': case 'heart': case 'character':
                return this.dialog(names.character, '“在每只玩偶的心口，我都缝进了一颗星星。”',
                    [['欣赏原画', () => this.showArt(true)], this.back()]);
        }
        // 平台登录不使用试玩余额、库存或领取逻辑。
        if (!this.guest) {
            return this.dialog(title, id === 'order' ? '当前没有待交付的订单。' : title + '暂未开放。');
        }
        const t = this.trial;
        const rewards = {
            calendar: ['每日签到', 'coin', 300], mail: ['星织师的见面礼', 'packs', 1],
            task: ['登录大厅', 'energy', 10], gift: ['月下星愿赠礼', 'gem', 60],
        } as const;
        if (Object.prototype.hasOwnProperty.call(rewards, id)) {
            const [label, kind, count] = rewards[id as keyof typeof rewards];
            const content = label + '\n' + (kind === 'packs' ? '卡包' : names[kind]) + ' × ' + count;
            if (this.claimed.has(id)) return this.dialog(title + ' · 已领取', content);
            return this.dialog(title, content, [['领取', () => {
                this.claimed.add(id);
                t[kind] += count;
                this.refresh();
                this.open(id);
            }], this.back()]);
        }
        switch (id) {
            case 'workshop':
                return this.dialog(title, '雪绒兔玩偶 · 已拥有 ' + t.toys + ' 件\n制作消耗 5 体力', [
                    t.energy < 5 ? go('energy') : ['制作一件', () => {
                        t.energy -= 5;
                        t.toys++;
                        this.claimed.delete('order');
                        this.refresh();
                        this.dialog('制作完成', '雪绒兔已放入背包。', [go('order'), go('bag')]);
                    }], go('order')]);
            case 'order':
                return this.dialog(title, '雪绒兔 × 1　持有 ' + t.toys + ' 件\n报酬 120 金币和 1 个卡包', [
                    t.toys === 0 ? go('workshop') : ['交付订单', () => {
                        t.toys--;
                        t.coin += 120;
                        t.packs++;
                        if (!t.toys) this.claimed.add(id);
                        this.refresh();
                        this.dialog('订单已交付', '金币 +120　卡包 +1', [go('pack'), this.back()]);
                    }], go('bag')]);
            case 'pack':
                return this.dialog(title, '月下星愿卡包 × ' + t.packs, [
                    t.packs === 0 ? go('order') : ['拆开卡包', () => {
                        t.packs--;
                        t.cards++;
                        this.refresh();
                        this.dialog('获得卡片', '月下星愿 · 雪绒兔 × 1', [go('bag'), go('pack')]);
                    }], go('bag')]);
            case 'bag': case 'home': case 'doll':
                return this.dialog(title, '雪绒兔玩偶 × ' + t.toys + '　卡包 × ' + t.packs + '\n雪绒兔卡片 × ' + t.cards, [go('workshop'), go('pack')]);
            case 'event':
                this.claimed.add('event');
                this.refresh();
                return this.dialog('月下星愿', '星海列车已到站，祈愿获得角色皮肤。\n完成工坊订单可领取雪绒兔卡包。', [go('gacha'), go('order')]);
            case 'shop': case 'gem': case 'coin':
                return this.dialog(title, '试玩金币 ' + t.coin + '　星钻 ' + t.gem, [go('order'), go('gift')]);
            case 'energy':
                return this.dialog(title, '体力 ' + t.energy + ' / 80\n每日任务可领取体力。', [go('task'), this.back()]);
            case 'pass': case 'trophy':
                return this.dialog(title, '初遇星海 · 登录造物屋', [go('task'), this.back()]);
            default:
                return this.dialog(title, title + '暂未开放。');
        }
    }
}

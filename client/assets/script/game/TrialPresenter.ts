import { craftCost, isRewardId, orderReward, trialRewards, TrialSession } from './TrialSession';
import type { DialogAction, DialogActions, DialogScope } from './ui/CommonDialog';

const names: Record<string, string> = {
    energy: '体力', coin: '金币', gem: '星钻', mail: '邮件', home: '我的小屋', friends: '好友',
    guild: '公会', calendar: '每日签到', order: '订单', pass: '通行证', gift: '限时礼包',
    gacha: '祈愿', doll: '玩偶', bag: '背包', pack: '开包', packs: '卡包',
    task: '任务', trophy: '成就', event: '活动', shop: '商店', workshop: '合成工坊',
};
const rewardLabels = { calendar: '每日签到', mail: '星织师的见面礼', task: '登录大厅', gift: '月下星愿赠礼' };

/** 试玩入口与弹窗之间的导航。通过会话执行操作，不持有任何 Cocos 节点。 */
export class TrialPresenter {
    constructor(
        private readonly trial: TrialSession,
        private readonly modal: Pick<DialogScope, 'show'>,
        private readonly openWish: () => void,
    ) {}

    open(id: string): void {
        const title = names[id] ?? '功能';
        const back: DialogAction = ['返回大厅'];
        const go = (key: string): DialogAction => [names[key], () => this.open(key)];
        const show = (content: string, actions: DialogActions = [back]) => this.modal.show(title, content, actions);
        const trial = this.trial;
        if (id === 'gacha') return this.openWish();
        if (!trial.guest) return show(id === 'order' ? '当前没有待交付的订单。' : title + '暂未开放。');

        if (isRewardId(id)) {
            const { kind, count } = trialRewards[id];
            const content = rewardLabels[id] + '\n' + names[kind] + ' × ' + count;
            if (trial.hasClaimed(id)) return this.modal.show(title + ' · 已领取', content, [back]);
            return show(content, [['领取', () => {
                trial.claim(id);
                this.open(id);
            }], back]);
        }

        const t = trial.inventory;
        switch (id) {
            case 'workshop':
                return show('雪绒兔玩偶 · 已拥有 ' + t.toys + ' 件\n制作消耗 ' + craftCost + ' 体力', [
                    !trial.canCraft ? go('energy') : ['制作一件', () => {
                        if (!trial.craft()) return this.open('energy');
                        this.modal.show('制作完成', '雪绒兔已放入背包。', [go('order'), go('bag')]);
                    }], go('order')]);
            case 'order': {
                const { coin, packs } = orderReward;
                return show('雪绒兔 × 1　持有 ' + t.toys + ' 件\n报酬 ' + coin + ' 金币和 ' + packs + ' 个卡包', [
                    t.toys === 0 ? go('workshop') : ['交付订单', () => {
                        if (!trial.deliverOrder()) return this.open('workshop');
                        this.modal.show('订单已交付', '金币 +' + coin + '　卡包 +' + packs, [go('pack'), back]);
                    }], go('bag')]);
            }
            case 'pack':
                return show('月下星愿卡包 × ' + t.packs, [
                    t.packs === 0 ? go('order') : ['拆开卡包', () => {
                        if (!trial.openPack()) return this.open('order');
                        this.modal.show('获得卡片', '月下星愿 · 雪绒兔 × 1', [go('bag'), go('pack')]);
                    }], go('bag')]);
            case 'bag': case 'home': case 'doll':
                return show('雪绒兔玩偶 × ' + t.toys + '　卡包 × ' + t.packs + '\n雪绒兔卡片 × ' + t.cards, [go('workshop'), go('pack')]);
            case 'event':
                trial.readEvent();
                return this.modal.show('月下星愿', '星海列车已到站，祈愿获得角色皮肤。\n完成工坊订单可领取雪绒兔卡包。', [go('gacha'), go('order')]);
            case 'shop': case 'gem': case 'coin':
                return show('试玩金币 ' + t.coin + '　星钻 ' + t.gem, [go('order'), go('gift')]);
            case 'energy':
                return show('体力 ' + t.energy + ' / 80\n每日任务可领取体力。', [go('task'), back]);
            case 'pass': case 'trophy':
                return show('初遇星海 · 登录造物屋', [go('task'), back]);
            default:
                return show(title + '暂未开放。');
        }
    }
}

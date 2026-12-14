import { _decorator, BlockInputEvents, Label, Node, UITransform, view } from 'cc';
import { GUEST_LOGIN_MODE, PlayerSession } from '../AuthService';
import { platform } from '../../platform/Platform';
import { CandyButton, drawRounded, hex, makeGraphics, makeLabel, makeNode } from '../ui/UiKit';
import { IslandPage } from './IslandPage';

const { ccclass } = _decorator;

@ccclass('HomeView')
export class HomeView extends IslandPage {
    private account: Node | null = null;

    init(session: PlayerSession, logout: () => Promise<void>): void {
        const accountType = session.mode === GUEST_LOGIN_MODE ? '游客' : platform.auth.option.label;
        const profile = this.label('profile/level');
        profile.node.setPosition(profile.node.position.x, 0);
        profile.overflow = Label.Overflow.SHRINK;
        profile.string = accountType;
        for (const path of ['profile/track', 'profile/progress', 'quests/dot', 'inbox/badge']) {
            this.part(path).active = false;
        }
        this.label('stamina/energyValue').string = '—';
        this.label('wallet/balance').string = '—';

        // 订单接口接入前不展示样例奖励，也不提供虚假的交付操作。
        for (const name of ['product', 'count', 'rewardCoin', 'reward', 'rewardPack', 'deliver']) {
            this.part('order/' + name).active = false;
        }
        const title = this.label('order/orderTitle');
        title.node.setPosition(62, 27);
        title.overflow = Label.Overflow.SHRINK;
        title.node.getComponent(UITransform)!.setContentSize(500, 50);
        title.string = '你好，' + session.displayName;
        makeLabel(this.part('order'), '当前没有待交付的订单', 25, hex('#956844'), { x: 62, y: -27 });
        this.button('profile', () => this.openAccount(session, logout));
        this.button('settings', () => this.openAccount(session, logout));
        const entries: Record<string, string> = {
            daily: '签到', quests: '任务', inbox: '开包', enter: '合成工坊',
            'dock/workshop': '合成工坊', 'dock/packs': '开包', 'dock/album': '图鉴',
        };
        for (const path of Object.keys(entries)) {
            this.button(path, () => this.message(entries[path] + '暂未开放'));
        }
        this.button('dock/orders', () => this.message('当前没有待交付的订单'));
    }

    private openAccount(session: PlayerSession, logout: () => Promise<void>): void {
        if (this.account) return;
        const size = view.getVisibleSize();
        const extent = Math.max(size.width, size.height) * 3 / this.node.scale.x;
        const dialog = this.account = makeNode('account', this.node, extent, extent);
        dialog.addComponent(BlockInputEvents);
        const shade = makeGraphics('shade', dialog);
        shade.fillColor = hex('#30241c', 125);
        shade.rect(-extent / 2, -extent / 2, extent, extent);
        shade.fill();
        const panel = makeGraphics('panel', dialog, 590, 352);
        drawRounded(panel, -295, -176, 590, 352, 40, hex('#fff6e5'), hex('#dfb985'), 4);
        makeLabel(dialog, '当前账号', 36, hex('#60331b'), { x: 0, y: 105 });
        const name = makeLabel(dialog, session.displayName, 32, hex('#147364'), { x: 0, y: 25 });
        name.overflow = Label.Overflow.SHRINK;
        name.node.getComponent(UITransform)!.setContentSize(510, 55);
        const common = { width: 225, height: 77, radius: 36, labelSize: 30 };
        const back = new CandyButton(dialog, { x: -126, y: -81 }, {
            ...common, label: '返回大厅', baseColor: '#169e8b', strokeColor: '#13705e',
            onClick: () => {
                dialog.destroy();
                this.account = null;
            },
        });
        const exit = new CandyButton(dialog, { x: 126, y: -81 }, {
            ...common, label: '退出登录', baseColor: '#ffca40', labelColor: '#60331b', strokeColor: '#cc9030',
            onClick: async () => {
                exit.setEnabled(false);
                back.setEnabled(false);
                try {
                    await logout();
                } catch (error) {
                    console.warn('[HomeView]', error);
                    exit.setEnabled(true);
                    back.setEnabled(true);
                    this.message('返回登录页失败，请重试');
                }
            },
        });
    }
}

import { _decorator, Component, Graphics, Label, Node, UITransform, view } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { GameConfig, Palette } from '../GameConfig';
import { PrefabButton } from '../ui/PrefabButton';
import { drawCoin } from '../ui/PanelKit';
import { PanelContext } from './PanelContext';

const { ccclass } = _decorator;

/** 金币补给窗口（prefab: gui/prefab/refill） */
@ccclass('RefillView')
export class RefillView extends Component {
    private ctx!: PanelContext;

    async onAdded(data: PanelContext): Promise<boolean> {
        this.ctx = data;
        this._fitRoot();

        const subtitle = this._find('subtitle')!.getComponent(Label)!;
        subtitle.string = `领取 ${GameConfig.refillAmount} 金币，继续抓潮玩`;

        const coinNode = this._find('coin')!;
        const cg = coinNode.getComponent(Graphics) ?? coinNode.addComponent(Graphics);
        cg.clear();
        drawCoin(cg, 0, 0, 56);

        const claim = this._find('claimBtn')!.getComponent(PrefabButton)!;
        claim.setup({
            label: `领取 ${GameConfig.refillAmount} 金币`,
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            labelSize: 30,
            onClick: () => this._claim(),
        });

        const close = this._find('closeBtn')!.getComponent(PrefabButton)!;
        close.setup({
            icon: 'close',
            baseColor: Palette.rose,
            radius: 28,
            onClick: () => this._close(),
        });
        return true;
    }

    private _claim(): void {
        this.ctx.state.refillCoins();
        this.ctx.playSfx('coin');
        this.ctx.refreshHud();
        this._close();
        this.ctx.toast(`补给到账 +${GameConfig.refillAmount} 金币`, 1.8, Palette.mint);
    }

    private _find(name: string, root: Node = this.node): Node | null {
        if (root.name === name) {
            return root;
        }
        for (const child of root.children) {
            const found = this._find(name, child);
            if (found) {
                return found;
            }
        }
        return null;
    }

    private _close(): void {
        if (this.node.isValid) {
            oops.gui.removeByNode(this.node);
        }
    }

    private _fitRoot(): void {
        const visible = view.getVisibleSize();
        const tf = this.node.getComponent(UITransform);
        if (tf) {
            tf.setContentSize(visible.width, visible.height);
        }
    }
}

import { _decorator, Component, Graphics, Label, Node, UITransform, view } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { GameConfig, Palette } from '../GameConfig';
import { PrefabButton } from '../ui/PrefabButton';
import { drawFace } from '../ui/PanelKit';
import { drawStar, hex } from '../ui/UiKit';
import { PanelContext } from './PanelContext';

const { ccclass } = _decorator;

/** 图鉴集齐窗口（prefab: gui/prefab/complete） */
@ccclass('CompleteView')
export class CompleteView extends Component {
    private ctx!: PanelContext;

    async onAdded(data: PanelContext): Promise<boolean> {
        this.ctx = data;
        this._fitRoot();

        const subtitle = this._find('subtitle')!.getComponent(Label)!;
        subtitle.string = `第 ${this.ctx.state.albumRound} 轮全部收集完成`;
        const reward = this._find('reward')!.getComponent(Label)!;
        reward.string = `图鉴奖励 +${GameConfig.setCompleteBonus} 金币`;

        const starNode = this._find('star')!;
        const g = starNode.getComponent(Graphics) ?? starNode.addComponent(Graphics);
        g.clear();
        g.fillColor = hex(Palette.butter);
        drawStar(g, 0, 0, 88, 40, 5);
        g.fill();
        g.strokeColor = hex(Palette.ink);
        g.lineWidth = 6;
        drawStar(g, 0, 0, 88, 40, 5);
        g.stroke();
        drawFace(g);

        const newBtn = this._find('newBtn')!.getComponent(PrefabButton)!;
        newBtn.setup({
            label: '开启新图鉴',
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            labelSize: 30,
            onClick: () => this._startNewAlbum(),
        });

        const continueBtn = this._find('continueBtn')!.getComponent(PrefabButton)!;
        continueBtn.setup({
            label: '继续抓',
            baseColor: Palette.mint,
            depthColor: Palette.mintDark,
            labelColor: Palette.ink,
            labelSize: 24,
            radius: 22,
            onClick: () => this._close(),
        });
        return true;
    }

    private _startNewAlbum(): void {
        this.ctx.state.startNewAlbum();
        this.ctx.playSfx('win');
        this.ctx.refreshHud();
        this._close();
        this.ctx.toast(`第 ${this.ctx.state.albumRound} 轮图鉴开启！`, 1.8, Palette.mint);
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

import { _decorator, Component, Graphics, Node, UITransform } from 'cc';
import { Palette } from '../GameConfig';
import { drawRounded, hex } from './UiKit';

const { ccclass } = _decorator;

/**
 * 预制体弹窗面板组件。
 *
 * prefab 结构：
 *   panel (UITransform + PrefabPanel)
 *   └─ bg (UITransform + Graphics)   // 面板背景/标题栏由组件绘制
 *
 * 其它子节点（标题、按钮、内容）由 prefab 提供，窗口脚本只填数据。
 */
@ccclass('PrefabPanel')
export class PrefabPanel extends Component {
    onLoad(): void {
        this.draw();
    }

    draw(): void {
        const tf = this.node.getComponent(UITransform);
        if (!tf) {
            return;
        }
        const w = tf.width;
        const h = tf.height;
        if (w <= 0 || h <= 0) {
            return;
        }

        let bg = this.node.getChildByName('bg');
        if (!bg) {
            bg = new Node('bg');
            bg.layer = this.node.layer;
            bg.addComponent(UITransform);
            bg.setSiblingIndex(0);
            bg.parent = this.node;
        }
        const bgTf = bg.getComponent(UITransform) ?? bg.addComponent(UITransform);
        bgTf.setContentSize(w, h);

        const g = bg.getComponent(Graphics) ?? bg.addComponent(Graphics);
        g.clear();
        drawRounded(g, -w / 2 + 8, -h / 2 - 10, w, h, 38, hex('#1F1C26', 60));
        drawRounded(g, -w / 2, -h / 2, w, h, 38, hex(Palette.paper), hex(Palette.ink), 7);
        drawRounded(g, -w / 2 + 16, h / 2 - 132, w - 32, 88, 24, hex(Palette.cream), hex(Palette.ink, 60), 2);
        g.fillColor = hex(Palette.butter);
        for (let i = 0; i < 3; i++) {
            g.circle(-30 + i * 30, h / 2 - 20, 5);
            g.fill();
        }
    }
}

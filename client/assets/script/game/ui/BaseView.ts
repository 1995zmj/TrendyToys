import { Button, Label, Node, view } from 'cc';
import { GameComponent } from 'db://oops-framework/module/common/GameComponent';
import { bindButton } from './GameButton';

/** Oops 管理事件与资源生命周期，页面只在启用期间响应画布尺寸变化。 */
export abstract class BaseView extends GameComponent {
    protected onEnable(): void {
        this.fit();
        view.on('canvas-resize', this.fit, this);
    }

    protected onDisable(): void {
        view.off('canvas-resize', this.fit, this);
    }

    protected abstract fit(): void;

    // 横竖屏预制体包含同名节点，需要按路径区分。
    protected part(path: string): Node {
        const child = this.node.getChildByPath(path);
        if (!child) throw new Error(`页面节点缺失 ${this.node.name}/${path}`);
        return child;
    }

    protected label(path: string): Label {
        const label = this.part(path).getComponent(Label);
        if (!label) throw new Error(`页面文字缺失 ${this.node.name}/${path}`);
        return label;
    }

    protected button(path: string, click: () => void, transition = Button.Transition.SCALE): Button {
        return bindButton(this.part(path), click, this, transition);
    }
}

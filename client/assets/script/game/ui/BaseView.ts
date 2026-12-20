import { Button, Component, Label, Node, view } from 'cc';
import { GameComponent } from 'db://oops-framework/module/common/GameComponent';
import { bindButton } from './GameButton';
import { componentAt, requireNode } from './ViewNodes';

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

    protected requireBinding<T extends Component>(type: new () => T): T {
        const binding = this.node.getComponent(type);
        if (!binding) throw new Error(`预制体 ${this.node.name} 缺少 ${type.name}，请运行 npm run ui:bindings`);
        return binding;
    }

    protected part(path: string): Node {
        return requireNode(this.node, path);
    }

    protected label(path: string): Label {
        return componentAt(this.node, path, Label);
    }

    protected button(target: Node | string, click: () => void, transition = Button.Transition.SCALE): Button {
        return bindButton(typeof target === 'string' ? this.part(target) : target, click, this, transition);
    }
}

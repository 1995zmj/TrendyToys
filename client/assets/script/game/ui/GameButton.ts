import { _decorator, Button, Node } from 'cc';
import UIButton from 'db://oops-framework/libs/gui/button/UIButton';
import { playEffect } from './GameAudio';

const { ccclass } = _decorator;

/** 使用 Oops 的防连点处理，音效仅在游戏包已就绪时播放。 */
@ccclass('GameButton')
export class GameButton extends UIButton {
    protected playEffect(): void {
        void playEffect('click');
    }
}

/** 设计稿已有的按钮沿用原组件，纯节点动态挂载 Oops 按钮。 */
export function bindButton(node: Node, click: () => void, owner: object, transition = Button.Transition.SCALE): Button {
    const button = node.getComponent(Button) ?? node.addComponent(GameButton);
    button.transition = transition;
    if (transition === Button.Transition.SCALE) button.zoomScale = 0.95;
    node.on(Button.EventType.CLICK, click, owner);
    return button;
}

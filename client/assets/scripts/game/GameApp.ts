import { _decorator, Component } from 'cc';
import { events } from '../core/EventBus';
import { ui } from '../core/UIManager';
import { platform } from '../platform/Platform';
import { GameEvents } from './GameEvents';

const { ccclass } = _decorator;

/**
 * 客户端启动入口。
 * 在编辑器里把本脚本挂到 Canvas 节点上即可。
 * 目前只做本地初始化，不请求服务端。
 */
@ccclass('GameApp')
export class GameApp extends Component {
    start(): void {
        const canvas = this.node.scene?.getChildByName('Canvas') ?? this.node;
        ui.init(canvas);

        console.log(`[GameApp] booted, platform=${platform.name}`);
        events.emit(GameEvents.READY, { platform: platform.name });
    }

    onDestroy(): void {
        events.clear();
    }
}

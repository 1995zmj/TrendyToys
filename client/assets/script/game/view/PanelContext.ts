import { PlayerSession } from '../AuthService';
import { GameState } from '../GameState';

/**
 * GameView 传给弹窗窗口的运行时上下文。
 *
 * 弹窗只通过这里回调游戏层，不直接依赖 GameView 组件实例。
 */
export interface PanelContext {
    state: GameState;
    /** GM 窗口需要当前登录会话 */
    session?: PlayerSession;
    playSfx: (name: string) => void;
    /** 金币/图鉴变化后刷新 HUD */
    refreshHud: () => void;
    /** 复用游戏内的飘字提示 */
    toast: (text: string, seconds?: number, accent?: string) => void;
    /** 切换账号：关闭游戏窗口并回到登录页 */
    switchAccount?: () => void;
}

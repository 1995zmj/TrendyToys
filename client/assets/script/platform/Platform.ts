/**
 * 平台门面（Facade）。
 *
 * 游戏层统一从这里拿 platform，并只使用 PlatformTypes 里的接口：
 *   platform.auth   — 登录 / 昵称
 *   platform.http   — 由 Main 注入 NetworkManager 的底层传输
 *   platform.device — 震动等设备能力
 *   platform.update — 小游戏整包更新
 *
 * 具体实现由 PlatformFactory 在启动时探测（Strategy + Factory）。
 * 游戏代码中不应出现 platform.name === 'wx' 之类的平台分支。
 */
import { createPlatform } from './PlatformFactory';
import { IPlatform } from './PlatformTypes';

export * from './PlatformTypes';

export const platform: IPlatform = createPlatform();

import { oops } from 'db://oops-framework/core/Oops';
import { isValidBundleVersion } from './HotUpdateTypes';
import { STORAGE_PREFIX } from '../GameEnvironment';

/** 上次完成登录页绑定的资源版本。缓存不可用时仍允许正常启动。 */
const GAME_VERSION_KEY = STORAGE_PREFIX + 'hotupdate.game.version';

export const HotUpdateStore = {
    getGameVersion(): string {
        try {
            const version = oops.storage?.get(GAME_VERSION_KEY, '');
            return isValidBundleVersion(version) ? version : '';
        } catch (error) {
            console.warn('[HotUpdate] 读取资源版本失败', error);
            return '';
        }
    },

    setGameVersion(version: string): void {
        if (!isValidBundleVersion(version)) return;
        try {
            oops.storage?.set(GAME_VERSION_KEY, version);
        } catch (error) {
            console.warn('[HotUpdate] 保存资源版本失败', error);
        }
    },

    clearGameVersion(): void {
        try {
            oops.storage?.remove(GAME_VERSION_KEY);
        } catch (error) {
            console.warn('[HotUpdate] 删除资源版本失败', error);
        }
    },
};

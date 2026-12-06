import { oops } from '../../../extensions/oops-plugin-framework/assets/core/Oops';

/** 本地记录上一次成功加载的资源包版本，用于离线/回滚。 */
const GAME_VERSION_KEY = 'hotupdate.game.version';

export const HotUpdateStore = {
    getGameVersion(): string {
        return (oops.storage && oops.storage.get(GAME_VERSION_KEY, '')) || '';
    },

    setGameVersion(version: string): void {
        if (!oops.storage || !version) {
            return;
        }
        oops.storage.set(GAME_VERSION_KEY, version);
    },

    clearGameVersion(): void {
        oops.storage?.remove(GAME_VERSION_KEY);
    },
};

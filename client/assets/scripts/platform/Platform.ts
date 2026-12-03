export interface PlatformLoginResult {
    /** 服务端换取后的 JWT；本地阶段为 null */
    token: string | null;
    /** 平台登录返回的临时 code，后续交给服务端 code2session */
    code?: string;
    /** 抖音未登录用户的匿名 code，仅在平台返回时使用 */
    anonymousCode?: string;
}

export interface PlatformProfile {
    nickname?: string;
    avatarUrl?: string;
}

export interface IPlatform {
    readonly name: string;
    login(): Promise<PlatformLoginResult>;
    /** 尽力获取平台昵称；用户拒绝/平台不提供时返回 null，不阻塞登录 */
    getProfile(): Promise<PlatformProfile | null>;
    vibrateShort(): void;
}

function getWx(): any {
    return (globalThis as any).wx;
}

function getTt(): any {
    return (globalThis as any).tt;
}

class WebPlatform implements IPlatform {
    readonly name = 'web';

    async login(): Promise<PlatformLoginResult> {
        return { token: null };
    }

    async getProfile(): Promise<PlatformProfile | null> {
        return null;
    }

    vibrateShort(): void {
        // 浏览器不支持，留空
    }
}

class WechatPlatform implements IPlatform {
    readonly name = 'wechat';

    login(): Promise<PlatformLoginResult> {
        return new Promise((resolve, reject) => {
            const wx = getWx();
            if (!wx || !wx.login) {
                resolve({ token: null });
                return;
            }
            wx.login({
                success: (res: { code?: string }) => resolve({ token: null, code: res.code }),
                fail: (err: unknown) => reject(err),
            });
        });
    }

    getProfile(): Promise<PlatformProfile | null> {
        return new Promise((resolve) => {
            const wx = getWx();
            if (!wx) {
                resolve(null);
                return;
            }
            let settled = false;
            const finish = (profile: PlatformProfile | null): void => {
                if (settled) return;
                settled = true;
                resolve(profile);
            };
            const timer = setTimeout(() => finish(null), 10000);
            const success = (res: any): void => {
                clearTimeout(timer);
                const info = res && (res.userInfo || res);
                if (!info || !info.nickName) {
                    finish(null);
                    return;
                }
                finish({
                    nickname: String(info.nickName),
                    avatarUrl: info.avatarUrl ? String(info.avatarUrl) : undefined,
                });
            };
            const fail = (): void => {
                clearTimeout(timer);
                finish(null);
            };

            // 新版本优先 getUserProfile；旧基础库回退 getUserInfo。
            if (typeof wx.getUserProfile === 'function') {
                wx.getUserProfile({ desc: '用于显示玩家昵称', success, fail });
            } else if (typeof wx.getUserInfo === 'function') {
                wx.getUserInfo({ withCredentials: false, success, fail });
            } else {
                clearTimeout(timer);
                finish(null);
            }
        });
    }

    vibrateShort(): void {
        getWx()?.vibrateShort?.({ type: 'light' });
    }
}

class DouyinPlatform implements IPlatform {
    readonly name = 'douyin';

    login(): Promise<PlatformLoginResult> {
        return new Promise((resolve, reject) => {
            const tt = getTt();
            if (!tt || !tt.login) {
                resolve({ token: null });
                return;
            }
            tt.login({
                success: (res: { code?: string; anonymousCode?: string }) =>
                    resolve({ token: null, code: res.code, anonymousCode: res.anonymousCode }),
                fail: (err: unknown) => reject(err),
            });
        });
    }

    async getProfile(): Promise<PlatformProfile | null> {
        // 抖音昵称授权需要用户点击，登录流程不依赖它；后端会生成「抖音玩家xxxx」。
        return null;
    }

    vibrateShort(): void {
        getTt()?.vibrateShort?.({ type: 'light' });
    }
}

export const platform: IPlatform = getTt()
    ? new DouyinPlatform()
    : getWx()
      ? new WechatPlatform()
      : new WebPlatform();

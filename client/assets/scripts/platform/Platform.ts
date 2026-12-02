export interface PlatformLoginResult {
    /** 服务端换取后的 JWT；本地阶段为 null */
    token: string | null;
    /** wx.login 返回的临时 code，后续交给服务端 code2session */
    code?: string;
}

export interface IPlatform {
    readonly name: string;
    login(): Promise<PlatformLoginResult>;
    vibrateShort(): void;
}

function getWx(): any {
    return (globalThis as any).wx;
}

class WebPlatform implements IPlatform {
    readonly name = 'web';

    async login(): Promise<PlatformLoginResult> {
        return { token: null };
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

    vibrateShort(): void {
        getWx()?.vibrateShort?.({ type: 'light' });
    }
}

export const platform: IPlatform = getWx() ? new WechatPlatform() : new WebPlatform();

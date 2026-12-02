/**
 * 客户端配置。
 * 本地阶段不配置服务端地址，等接入微信登录时再填。
 */
export const GameConfig = {
    designWidth: 960,
    designHeight: 640,
    apiBaseUrl: '',
    /** resources 下的 UI 预制体目录 */
    uiRoot: 'ui',
} as const;

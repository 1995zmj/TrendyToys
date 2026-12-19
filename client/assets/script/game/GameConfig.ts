/**
 * 客户端配置。
 * 游戏内容已移除，仅保留登录／界面所需的公共配置。
 */
export const GameConfig = {
    /**
     * game-api 网关地址；平台登录的接口路径由平台适配器提供。
     * 游客登录同样请求后端创建或复用账号。
     * 正式环境请在微信 / 抖音后台把该域名加入 request 合法域名。
     */
    apiBaseUrl: 'https://et-dev-d9g7yxk8kc3490b67-1256582811.ap-shanghai.app.tcloudbase.com/game-api',
} as const;

export const Palette = {
    cream: '#FFF6E5',
    paper: '#FFFDF7',
    coral: '#FF6B5E',
    coralDeep: '#E8503F',
    coralDeepDark: '#C23E31',
    coralDark: '#D94F45',
    mint: '#4ECDC4',
    mintDark: '#2F9E8F',
    butter: '#FFD166',
    ink: '#2B2A33',
    rose: '#F7A8B8',
    sky: '#BFE9E6',
    glass: '#EAF9F6',
    muted: '#6E6A78',
} as const;

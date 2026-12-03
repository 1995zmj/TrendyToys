/**
 * 客户端配置。
 * 单机阶段：金币、图鉴存档都在本地，不请求服务端。
 */
export const GameConfig = {
    /** 设计宽度；高度按真机比例自适应 */
    designWidth: 750,
    /**
     * game-api 网关地址。
     * 微信登录走 `${apiBaseUrl}/v1/auth/wechat`；游客登录不依赖网络。
     * 正式环境请在微信后台把该域名加入 request 合法域名。
     */
    apiBaseUrl: 'https://et-dev-d9g7yxk8kc3490b67-1256582811.ap-shanghai.app.tcloudbase.com/game-api',
    /** 初始金币 */
    startCoins: 120,
    /** 每次抓取消耗 */
    grabCost: 15,
    /** 抓到新款的奖励 */
    newToyReward: 10,
    /** 抓到重复款的回收奖励 */
    duplicateReward: 5,
    /** 集齐一套图鉴的奖励 */
    setCompleteBonus: 200,
    /** 金币耗尽时可领取的补给 */
    refillAmount: 80,
    /** 爪子水平移动速度（设计像素/秒） */
    clawSpeed: 360,
    /** 判定抓中所需的距离 */
    grabRadius: 92,

    /** 本地存档 key */
    saveKey: 'trendytoys.save.v1',
    /** 是否显示客户端 GM 按钮；正式发布前改为 false */
    gmEnabled: true,
} as const;

export type GameColor = keyof typeof Palette;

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

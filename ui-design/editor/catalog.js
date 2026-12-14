'use strict';

// 编辑器、素材清单、预览和本地服务共用同一份页面与图集定义。
const catalog = {
    screens: { hotupdate:'热更新', login:'登录页', home:'海岛大厅', pack:'拆包收藏', workshop:'合成工坊', orders:'订单小店' },
    dialogs: {
        guide:'合成引导', signin:'每日签到', tasks:'每日任务', profile:'个人信息', settings:'设置',
        energy:'体力补给', coins:'金币明细', reward:'领取奖励', logout:'退出确认', terms:'用户协议', privacy:'隐私政策',
    },
    backgrounds: { hotupdate:'login', login:'login', home:'home', pack:'pack', workshop:'pack', orders:'pack', terms:'login', privacy:'login' },
    atlases: {
        icons:['icons',4,3,'common'], packIcons:['pack-art',2,2,'pack'],
        craftIcons:['craft',3,3,'common'], sceneIcons:['shops',1,2,'common'],
    },
    actions: ['check','home','update','retry','packs','open','collect','album','orders','next',
        'workshop','close','produceYarn','produceCotton','submit','sign','claim','refill','toggle',
        'leave','startCraft','back','accept','claimAll','playAgain'],
};
if (typeof module !== 'undefined') module.exports = { catalog };

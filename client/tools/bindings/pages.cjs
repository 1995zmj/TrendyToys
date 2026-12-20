'use strict';

const hud = 'Layout/HUD/';
const label = path => 'Label:' + hud + path;
const slides = [0, 1, 2];
const mark = i => hud + 'promo-page-' + i + '/page' + i;
const page = {
    layout: 'Layout',
    background: 'Layout/Background',
    hud: 'Layout/HUD',
    restore: 'Layout/Restore',
};

module.exports = {
    LoginBinding: {
        ...page,
        brand: hud + 'brand',
        eye: hud + 'eye',
        versionText: label('version'),
        note: label('note'),
        platformButton: hud + 'wechat',
        platformText: label('wechat/Text'),
        guestButton: hud + 'guest',
        guestText: label('guest/Text'),
        guestBase: 'Sprite:' + hud + 'guest/base',
        guestIcons: [hud + 'guest/bunny', hud + 'guest/arrow'],
    },
    HomeBinding: {
        ...page,
        workshop: hud + 'workshop',
        vignette: hud + 'vignette',
        footer: 'UITransform:' + hud + 'footer',
        moreMenu: 'MoreMenu',
        // 按设计稿的原始名称分发事件，Creator 里改名后仍然指向原功能。
        buttons: { keys: 'buttonIds', paths: [
            ...['profile', 'energy', 'coin', 'gem', 'bell', 'mail', 'settings', 'menu', 'notice',
                'home', 'friends', 'guild', 'calendar', 'chat', 'heart', 'order', 'pass', 'gift', 'eye',
                'character', 'promo', 'promo-page-0', 'promo-page-1', 'promo-page-2', 'gacha', 'doll',
                'bag', 'pack', 'book', 'task', 'trophy', 'event', 'shop', 'workshop'].map(id => hud + id),
            ...['chat', 'heart', 'doll', 'trophy', 'event', 'book'].map(id => 'MoreMenu/' + id),
        ] },
        playerName: label('profile/label1'),
        accountType: label('profile/label2'),
        guestProgress: [hud + 'profile/progress', hud + 'profile/track'],
        notice: label('notice/label2'),
        clock: label('notice/label3'),
        energy: label('energy/label1'),
        energyLimit: hud + 'energy/label2',
        coin: label('coin/label1'),
        gem: label('gem/label1'),
        packs: label('pack/label1'),
        packBadge: hud + 'pack/badge',
        // 与 PlayerViewModel.playerBadges 顺序一致，由页面绑定测试校验。
        badges: ['mail', 'calendar', 'gift', 'task', 'order', 'event'].map(id => hud + id + '/badge'),
        bannerArt: slides.map(i => hud + 'promo/art' + i),
        bannerMarks: slides.map(i => 'Sprite:' + mark(i)),
        bannerSizes: slides.map(i => 'UITransform:' + mark(i)),
        bannerTag: label('promo/label1'),
        bannerTitle: label('promo/label2'),
        bannerSubtitle: label('promo/label3'),
    },
};

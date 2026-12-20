'use strict';

const hud = 'Layout/HUD/';
const gacha = hud + 'gacha/';
const book = hud + 'book/';
const results = 'Layout/Results/';
const reward = results + 'reward/';
const gachaArrows = [gacha + 'prev', gacha + 'next'];
const avatarArrows = [book + 'prev', book + 'next'];
const skinArrows = [book + 'skin/prev', book + 'skin/next'];
const symbols = arrows => arrows.map(path => 'Label:' + path + '/symbol');

module.exports = {
    WishBinding: {
        layout: 'Layout',
        background: 'UITransform:Background',
        actor: 'sp.Skeleton:Actor',
        loading: 'Label:Loading',
        interact: 'Interact',
        restore: 'UITransform:Layout/Restore',
        hud: 'Layout/HUD',
        top: 'UITransform:' + hud + 'top',
        side: 'UITransform:' + hud + 'side',
        foot: 'UITransform:' + hud + 'foot',
        footImage: 'Sprite:' + hud + 'foot',
        backdrop: 'UITransform:' + hud + 'backdrop',
        back: hud + 'back',
        caption: 'Label:' + hud + 'back/caption',
        eye: hud + 'eye',
        wallet: hud + 'gem',
        gemIcon: hud + 'gem/gem',
        gemValue: 'Label:' + hud + 'gem/value',
        otherValue: 'Label:' + hud + 'gem/other',
        gacha: hud + 'gacha',
        bookButton: gacha + 'book',
        rates: gacha + 'rates',
        poolPrev: gacha + 'poolPrev',
        poolNext: gacha + 'poolNext',
        single: gacha + 'single',
        ten: gacha + 'ten',
        singleCost: 'Label:' + gacha + 'single/cost',
        tenCost: 'Label:' + gacha + 'ten/cost',
        series: 'Label:' + gacha + 'heading/series',
        poolTitle: 'Label:' + gacha + 'heading/title',
        subtitle: 'Label:' + gacha + 'heading/subtitle',
        period: 'Label:' + gacha + 'period',
        bonus: 'Label:' + gacha + 'bonus',
        outfit: gacha + 'outfit',
        outfitArrows: gachaArrows,
        outfitSymbols: symbols(gachaArrows),
        featuredName: 'Label:' + gacha + 'featured/name',
        featuredTitle: 'Label:' + gacha + 'featured/title',
        featuredStory: 'Label:' + gacha + 'featured/story',
        accents: ['Sprite:' + gacha + 'featured/star', 'Sprite:' + gacha + 'ten/plate'],
    },
    WishBookBinding: {
        panel: hud + 'book',
        gachaButton: book + 'gacha',
        action: book + 'action',
        sceneButton: book + 'scene',
        sceneText: 'Label:' + book + 'scene/text',
        avatar: book + 'avatar',
        avatarArrows,
        avatarSymbols: symbols(avatarArrows),
        outfit: book + 'outfit',
        outfitArrows: skinArrows,
        outfitSymbols: symbols(skinArrows),
        progress: 'Label:' + book + 'heading/progress',
        profileName: 'Label:' + book + 'profile/name',
        profileTitle: 'Label:' + book + 'profile/title',
        story: 'Label:' + book + 'profile/story',
        count: 'Label:' + book + 'profile/count',
        skinName: 'Label:' + book + 'skin/label',
        skinIndex: 'Label:' + book + 'skin/index',
        accents: ['profile/star', 'skin/mark', 'gacha/plate'].map(path => 'Sprite:' + book + path),
    },
    WishResultBinding: {
        panel: 'Layout/Results',
        shade: 'UITransform:' + results + 'shade',
        reward: results + 'reward',
        prev: reward + 'prev',
        next: reward + 'next',
        done: results + 'done',
        bookButton: results + 'book',
        characterName: 'Label:' + reward + 'name',
        skinName: 'Label:' + reward + 'skin',
        count: 'Label:' + reward + 'count',
        status: 'Label:' + reward + 'status',
        index: 'Label:' + reward + 'index',
        symbols: symbols([reward + 'prev', reward + 'next']),
        accents: ['spark', 'left', 'right', 'line', 'lineEnd'].map(path => 'Sprite:' + reward + path)
            .concat('Sprite:' + results + 'done/plate'),
    },
};

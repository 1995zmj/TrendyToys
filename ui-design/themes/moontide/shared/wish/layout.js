'use strict';

// 祈愿和图鉴共用全套切图。角色由 Cocos 的 Spine 组件渲染，不写入静态图层。
// 两种列表只输出一个头像模板，客户端和网页按配置填充可见的格子。
const railSpec = { avatar: { limit: 4, gap: 14 }, outfit: { limit: 5, gap: 12 } };
const wishFiles = {
    eye: 'icons/icon-eye.png', gem: 'icons/icon-gem.png',
    'wish-station': 'wish/wish-station.png', 'prayer-star': 'wish/prayer-star.png',
    'prayer-flat': 'wish/prayer-flat.png', 'prayer-fade': 'wish/prayer-fade.png',
};

function wishLayout(page, portrait, { pool, all, available, collectible }, selection) {
    const book = page === 'book', width = portrait ? 750 : 1280, height = portrait ? 1334 : 720;
    const { character, skin } = selection ?? (book ? all[0] : pool?.rates[0] ?? all[0]);
    const layers = [], buttons = [], alternates = [];
    const rect = (id, cx, cy, w, h) => ({ id, x:cx-w/2, y:cy-h/2, width:w, height:h });
    const image = (id, asset, cx, cy, w, h, style) => layers.push({ ...rect(id,cx,cy,w,h), asset, style });
    const ink = '#09253f', gold = '#ffe1a2', ice = '#bcdeff', white = '#f5fbff';
    const navy = 'brightness(0) saturate(100%) invert(6%) sepia(41%) saturate(1871%) hue-rotate(184deg)';
    const blue = 'brightness(0) saturate(100%) invert(86%) sepia(32%) saturate(1985%) hue-rotate(169deg)';
    const amber = 'brightness(0) saturate(100%) invert(86%) sepia(35%) saturate(699%) hue-rotate(329deg)';
    function label(id, text, x, y, w, size, color = white, serif = false) {
        const h = Math.ceil(size * 1.5);
        const style = { color, fontSize:size+'px', fontWeight:serif || color === ink ? 700 : 500,
            lineHeight:h+'px', textAlign:'center', letterSpacing:serif ? '.07em' : '1px',
            fontFamily:serif ? '"Songti SC",SimSun,serif' : 'Arial,"Microsoft YaHei",sans-serif' };
        if (color !== ink) style.textShadow = '0 2px 6px #02091c';
        layers.push({ ...rect(id,x,y,w,h), text, style });
    }
    function button(id, title, x, y, w, h, filter, size = 22) {
        buttons.push(rect(id,x,y,w,h));
        image(id+'.base','prayer-flat',x,y,w,h,{filter,opacity:filter === navy ? 0.8 : 1});
        label(id+'.text',title,x,y,w,size,filter === navy ? white : ink);
    }
    function star(id, x, y, size) {
        image(id,'prayer-star',x,y,size,size,{filter:amber});
    }
    const mid = width/2;
    image('Background','wish-station',mid,height/2,width,height,
        {objectFit:'cover',objectPosition:portrait ? '31% center' : 'center'});
    if (!portrait) {
        const w = width * (book ? .76 : .66);
        image('veil','prayer-fade',book ? width-w/2 : w/2,height/2,w,height,
            {filter:navy,opacity:.96,transform:book?'scaleX(-1)':'none'});
    }
    const bottom = height * (portrait ? (book ? .76 : .68) : .43);
    image('shade','prayer-fade',mid,height-bottom/2,bottom,width,{filter:navy,transform:'rotate(-90deg)'});
    if (portrait) {
        const depth = height * (book ? .78 : .7);
        image('backdrop','prayer-fade',mid,height-depth/2,depth,width,{filter:navy,opacity:.79,transform:'rotate(-90deg)'});
    }
    image('top','prayer-fade',mid,83,167,width,{filter:navy,opacity:.84,transform:'rotate(90deg)'});
    const top = portrait ? 63 : 46, back = portrait ? 111 : 95, wallet = width-(portrait ? 204 : 176);
    buttons.push(rect('back',back,top,portrait ? 180 : 146,70),rect('eye',width-59,top,77,76));
    label('back.arrow','‹',back-(portrait ? 65 : 56),top-4,48,portrait ? 66 : 54);
    label('back.text',book ? '图鉴' : '祈愿',back+12,top,132,portrait ? 36 : 28);
    image('wallet','prayer-flat',wallet,top,portrait ? 170 : 138,portrait ? 48 : 38,{filter:navy,opacity:.85});
    const icon = portrait ? 37 : 29, eye = portrait ? 51 : 39;
    image('wallet.gem','gem',wallet-(portrait ? 55 : 42),top,icon,icon);
    label('wallet.text',book ? '3,680' : pool?.costName ?? '预览',wallet+19,top,104,portrait ? 26 : 21);
    image('eye.icon','eye',width-(portrait ? 61 : 59),top,eye,eye);

    function signature(group, x, y, title) {
        const unit = portrait ? 1.18 : 1;
        label(group+'.name',character.name,x-111*unit,y,180*unit,portrait ? 54 : 46,'#fff7df',true);
        star(group+'.star',x-22*unit,y+2,13*unit);
        label(group+'.title',title,x+88*unit,y+2,188*unit,portrait ? 38 : 32,skin.color,true);
    }
    function rail(id, x, y, size) {
        buttons.push(rect(id,x,y,size,size));
        image(id+'.rim','prayer-flat',x,y,size,size,{filter:amber});
        image(id+'.base','prayer-flat',x,y,size-6,size-6,{filter:navy});
    }
    if (!book) {
        const x = portrait ? 375 : 279, y = portrait ? 655 : 185;
        const title = pool?.name ?? '暂无开放奖池';
        label('title',title.length <= 4 ? [...title].join(' ') : title,x,y,460,Math.min(portrait ? 66 : 60,420/title.length),'#fff7df',true);
        label('series','星  海  列  车',x,y-62,172,21,gold,true);
        for (const side of [-1,1]) {
            star('title.star'+side,x+side*95,y-62,15);
            image('title.line'+side,'prayer-fade',x+side*153,y-62,115,2,
                {filter:amber,opacity:.8,transform:side === 1 ? 'none' : 'scaleX(-1)'});
        }
        const featureY = portrait ? 754 : 293;
        signature('featured',x,featureY,skin.name);
        label('featured.story','NO. '+character.id.slice(4)+'   /   皮肤 '+skin.id+'   '+'★'.repeat(skin.stars),x,featureY+(portrait ? 58 : 51),430,portrait ? 23 : 18,ice);
        const railY = portrait ? 924 : 457;
        rail('outfit',x,railY,portrait ? 100 : 76);
        const subtitle = pool ? '皮肤预览    '+(pool.rates.findIndex(entry=>entry.skin===skin)+1)+' / '+pool.rates.length : '可前往图鉴查看全部皮肤';
        label('subtitle',subtitle,x,railY+(portrait ? 81 : 72),405,portrait ? 24 : 18,ice);
        const offset = portrait ? 121 : 100, by = portrait ? 1086 : 636;
        const w = portrait ? 218 : 176, h = portrait ? 62 : 50;
        button('rates','概率说明',x-offset,by,w,h,navy,portrait ? 24 : 19);
        button('book','人物图鉴',x+offset,by,w,h,navy,portrait ? 24 : 19);
        const bonus = !pool ? '' : pool.pityCount
            ? '最多再抽 '+(pool.pityCount-pool.misses)+' 次必得 '+'★'.repeat(pool.pityStars)+(pool.pityStars < 5 ? ' 或以上' : '')
            : '从本期 '+pool.rates.length+' 套皮肤中随机获得';
        label('bonus',bonus,portrait ? 375 : 1003,portrait ? 1302 : 569,490,portrait ? 21 : 17,white);
        for (const single of [true,false]) {
            const id = single ? 'single' : 'ten';
            const dx = portrait ? (single ? 208 : 542) : (single ? 882 : 1122);
            const dy = portrait ? 1221 : 636, font = portrait ? 23 : 17;
            const w = portrait ? 312 : 221, h = portrait ? 110 : 78;
            buttons.push(rect(id,dx,dy,w,h));
            image(id+'.base','prayer-flat',dx,dy,w,h,{filter:single ? 'brightness(0) saturate(100%) invert(92%) sepia(10%) saturate(794%) hue-rotate(177deg)' : amber});
            label(id+'.title',single ? '祈愿一次' : '祈愿十次',dx,dy-(portrait ? 19 : 13),w,portrait ? 32 : 24,ink);
            // 保留旧模板的图层编号，按钮统一用文字显示资源名称和数量。
            image(id+'.gem','gem',dx-(single ? 1.12 : 1.54)*font,dy+font,font+6,font+6,{opacity:0});
            const cost = pool ? (pool.unitCost*(single ? 1 : 10)).toLocaleString('en-US')+' '+pool.costName : '暂未开放';
            label(id+'.cost',cost,dx,dy+font,w,font,ink);
        }
    } else {
        const x = portrait ? 375 : 943, y = portrait ? 541 : 103;
        star('heading.star',x-236,y-2,24);
        label('title','人物图鉴',x-131,y,203,portrait ? 37 : 33,'#fff7df',true);
        label('progress',collectible ? '皮肤 0 / '+collectible : '皮肤预览',x+171,y,209,portrait ? 26 : 21,ice);
        image('line','prayer-fade',x,y+37,500,2,{filter:blue,opacity:.7});
        rail('avatar',x,portrait ? 668 : 208,portrait ? 116 : 92);
        signature('profile',x,portrait ? 795 : 311,character.title);
        label('profile.story',character.story,x,portrait ? 855 : 365,portrait ? 625 : 565,portrait ? 25 : 20);
        rail('outfit',x,portrait ? 962 : 455,portrait ? 100 : 76);
        label('skin.label',skin.name,x,portrait ? 1074 : 541,portrait ? 332 : 275,portrait ? 39 : 31,skin.color,true);
        const infoY = portrait ? 1136 : 586;
        label('skin.index','★'.repeat(skin.stars)+'   ·   '+(character.skins.indexOf(skin)+1)+' / '+character.skins.length,x-(portrait ? 99 : 80),infoY,portrait ? 245 : 196,portrait ? 24 : 19,ice);
        star('skin.mark',x+(portrait ? 48 : 40),infoY,10);
        label('profile.count',available.has(skin) ? '未获得' : '仅展示',x+(portrait ? 147 : 115),infoY,portrait ? 154 : 121,portrait ? 24 : 19,gold);
        button('action','互动',portrait ? 140 : 335,portrait ? 457 : 628,portrait ? 178 : 148,portrait ? 63 : 48,navy,portrait ? 25 : 20);
        button('gacha','前往祈愿',x,portrait ? 1237 : 658,portrait ? 433 : 293,portrait ? 82 : 61,amber,portrait ? 30 : 23);
    }
    return { width, height, buttons, layers, alternates };
}

if (typeof module !== 'undefined') module.exports = { wishFiles, wishLayout, railSpec };

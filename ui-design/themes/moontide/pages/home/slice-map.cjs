// Runs inside the local lobby document. Measure the actual layout before isolating the artwork.
module.exports = async function measure(page) {
  await document.fonts.ready;
  await Promise.all([...document.images].map(img => img.decode()));
  const {width, height} = stage.getBoundingClientRect();
  const layers = [], assets = [], buttons = [], alternates = [];
  const box = node => {
    const {x,y,width,height} = node.getBoundingClientRect();
    return {x,y,width,height};
  };
  const draw = (id,asset,rect,style) => layers.push({id,asset,...rect,style});
  const get = s => document.querySelector(s);
  const all = s => [...document.querySelectorAll(s)].filter(n => n.getBoundingClientRect().width);
  const prop = (node, pseudo) => getComputedStyle(node,pseudo);
  const rounded = (node, pseudo) => {
    const css = prop(node,pseudo);
    return {background:css.background, borderRadius:css.borderRadius, border:css.border};
  };
  function asset(id,name,group,w,h,style,html='',nineSlice=null) {
    if (!assets.some(a => a.id === id)) assets.push({id,name,group,w,h,style,html,nineSlice});
    return id;
  }
  // 九宫格边距从 PNG 外沿算起，包含每侧 16px 的透明留白。
  function nine(id,name,node,r,h=0,group='controls') {
    const x = r+2, y = h ? Math.floor((h-1)/2) : x;
    return asset(id,name,group,x*2+18,h || y*2+18,rounded(node),'',{
      axis:h?'x':'both',left:x+16,right:x+16,top:y+16,bottom:y+16,repeat:'round'
    });
  }
  const hud = get('#hud');
  draw('illustration','art-'+page,box(stage),{objectFit:'cover',objectPosition:prop(get('.art')).objectPosition});
  draw('vignette','shade-'+page,box(hud));
  const currency = {energy:'体力',coin:'金币',gem:'星钻'};
  const player = get('.portrait');
  asset('avatar','汐月头像','art',216,216,{borderRadius:'50%',overflow:'hidden'},
    '<img src="art/landscape.png" style="display:block;width:375%;margin:-16% 0 0 -141%">');
  asset('frame','头像金边','decoration',162,162,{...rounded(player),borderWidth:'4px'});
  draw('player.avatar','avatar',box(get('.portrait i')));
  draw('player.frame','frame',box(player));
  const exp = get('.rank i');
  const bar = box(exp);
  bar.x += (bar.width-exp.offsetWidth)/2;
  bar.width = exp.offsetWidth;
  const ratio = parseFloat(prop(exp).backgroundImage.match(/([\d.]+)%/)[1])/100;
  for (const [id,name,fill,x,fraction] of [
    ['progress','经验条填充',prop(stage).getPropertyValue('--accent'),0,ratio],
    ['track','经验条底槽','#ffffff3d',ratio,1-ratio]
  ]) {
    asset(id,name,'controls',64,5,{background:fill});
    draw('player.'+id,id,{...bar,x:bar.x+x*bar.width,width:bar.width*fraction},{transform:prop(exp).transform});
  }
  for (const btn of all('.wallet button')) {
    const key = btn.dataset.open, h = btn.offsetHeight;
    const bg = nine('wallet-'+h,'资源栏底板 · 高 '+h,btn,h/2,h);
    draw(key+'.bar',bg,box(btn));
    const img = btn.querySelector('img');
    asset(key,currency[key],'icons',128,128,{},'<img width="128" height="128" src="'+img.getAttribute('src')+'">');
    draw(key+'.icon',key,box(img));
    const plus = btn.querySelector('i');
    if (plus) {
      asset('plus','资源补充','controls',108,108,rounded(plus),
        '<i style="position:absolute;background:white;inset:48px 23px"></i><i style="position:absolute;background:white;inset:23px 48px"></i>');
      draw(key+'.add','plus',box(plus));
    }
  }
  for (const notice of all('.notice')) {
    const tag = notice.querySelector('span');
    asset('notice','公告渐隐底','decoration',512,39,rounded(notice));
    draw('notice.strip','notice',box(notice));
    draw('notice.tag',nine('event-tag','公告标签',tag,4),box(tag));
  }
  asset('round','快捷入口圆底','controls',160,160,rounded(get('.round')));
  for (const node of all('.round, .focus')) {
    draw(node.closest('button').dataset.open+'.base','round',box(node));
  }
  const enter = get('.enter');
  draw('workshop.base',nine('enter','进入工坊按钮',enter,10),box(enter));
  const foot = get('footer');
  asset('divider','底栏分隔线','decoration',960,1,rounded(foot,'::before'));
  draw('footer.line','divider',{...box(foot),height:1});
  for (const el of all('#hud svg.icon')) {
    const btn = el.closest('button'), key = btn.dataset.open;
    const svg = el.cloneNode(true);
    svg.removeAttribute('class');
    svg.setAttribute('width',128);
    svg.setAttribute('height',128);
    asset(key,key==='eye'?'隐藏界面':labels[key],'icons',128,128,{color:prop(el).color},svg.outerHTML);
    draw(key+'.icon',key,box(el));
  }
  for (const el of all('.badge')) {
    const id = el.classList.contains('count') ? 'count' : 'alert';
    asset(id,id==='count'?'数字角标底':'提醒红点','controls',el.offsetWidth*4,el.offsetHeight*4,
      {...rounded(el),borderRadius:id==='count'?'48px':'50%'});
    draw(el.closest('button').dataset.open+'.badge',id,box(el));
  }
  const stars = all('.stars i');
  asset('star','角色星级','decoration',80,80,{...rounded(stars[0]),clipPath:prop(stars[0]).clipPath});
  stars.forEach((el,i) => draw('character.star'+(i+1),'star',box(el)));
  const trail = prop(get('.stars'),'::after');
  const end = box(stars.at(-1));
  asset('trail','星级尾线','decoration',82,1,{background:trail.background});
  draw('character.trail','trail',{x:end.x+end.width+9,y:end.y+9.5,width:82,height:1});
  const chev = get('.chevrons');
  asset('arrows','工坊前进箭头','decoration',160,112,{color:prop(chev).color},
    '<span class="chevrons" style="position:absolute;left:40px;top:26px;transform-origin:top left;transform:scale(4)"></span>');
  const arrow = box(chev);
  draw('workshop.arrow','arrows',{x:arrow.x-10,y:arrow.y-6.5,width:40,height:28});
  const promo = get('#promo');
  const poster = box(promo);
  for (let i=0;i<promos.length;i++) {
    showPromo(i);
    const art = promo.querySelector('img');
    await art.decode();
    const css = prop(art);
    const key = 'banner-'+(i+1);
    const content = '<img src="'+art.getAttribute('src')+'" style="display:block;width:100%;height:'+
      Math.round(art.getBoundingClientRect().height/poster.height*100)+'%;object-fit:cover;object-position:'+css.objectPosition+'">'+
      '<i style="position:absolute;inset:0;background:'+prop(promo,'::before').backgroundImage+'"></i>';
    asset(key,promos[i][0]+' · 无字活动图','art',640,296,{overflow:'hidden',borderRadius:'18px'},content);
    const [title,description,tag] = promos[i];
    alternates.push({id:'promo.'+i,asset:key,title,description,tag,...poster,tagRect:box(get('.tag'))});
  }
  showPromo(0);
  draw('promo.art','banner-1',poster);
  const tag = get('.tag');
  draw('promo.tag',nine('time-tag','活动角标底',tag,8),box(tag));
  all('.pages button').forEach((node,index) => {
    const css = prop(node,'::before');
    const {x,y,width,height} = box(node);
    const w = parseFloat(css.width), h = parseFloat(css.height);
    const active = node.getAttribute('aria-pressed')==='true';
    const id = asset(active?'current':'dot',active?'轮播选中':'轮播未选中','controls',
      w*4,h*4,{background:css.background,borderRadius:'32px'});
    draw('promo.page'+index,id,{x:x+(width-w)/2,y:y+(height-h)/2,width:w,height:h});
  });
  for (const node of all('#hud button')) {
    const id = node.id || (node.classList.contains('notice') ? 'notice' : node.dataset.open) ||
      'promo-page-'+[...node.parentElement.children].indexOf(node);
    buttons.push({id,...box(node),action:node.dataset.open || 'change-promo'});
    const walk = document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
    let n, index = 0;
    while ((n=walk.nextNode())) {
      if (!n.nodeValue.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const rect = box(range);
      const css = prop(n.parentElement);
      const style = {lineHeight:rect.height+'px'};
      for (const k of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','color','textShadow']) style[k]=css[k];
      layers.push({id:id+'.label'+(++index),text:n.nodeValue,...rect,style});
    }
  }
  const extras = [];
  openPanel('workshop');
  const extra = (id,node) => extras.push({layer:id,asset:id,width:box(node).width,height:box(node).height});
  extra(nine('panel','弹窗底板',get('article'),16,0,'dialog'),get('article'));
  extra(nine('primary','弹窗主按钮',get('#actions button'),7,0,'dialog'),get('#actions button'));
  extra(nine('secondary','弹窗次按钮',get('#actions button + button'),7,0,'dialog'),get('#actions button + button'));
  const close = get('.close');
  asset('close','弹窗关闭','dialog',124,124,{},'<button class="close" style="top:31px;left:31px;scale:2"></button>');
  extras.push({layer:'close',asset:'close',width:close.offsetWidth,height:close.offsetHeight});
  asset('scrim','弹窗暗幕','dialog',32,32,{background:prop(get('#shade')).backgroundColor});
  extras.push({layer:'scrim',asset:'scrim',width,height});
  asset('title-line','标题分隔线','dialog',384,1,rounded(get('h1'),'::after'));
  extras.push({layer:'title-line',asset:'title-line',width:parseFloat(prop(get('h1'),'::after').width),height:1});
  return {width,height,layers,buttons,alternates,extras,assets,background:prop(hud).background};
};

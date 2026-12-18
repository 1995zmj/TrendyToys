const $ = s => document.querySelector(s);
const stage = $('#stage');
const shade = $('#shade');
const actions = $('#actions');
const sections = {
  tools: {bell:'公告', mail:'邮件', settings:'设置', menu:'菜单'},
  left: {home:'我的小屋', friends:'好友', guild:'公会', calendar:'每日签到', chat:'星语', heart:'亲密度'},
  right: {order:'订单', pass:'通行证', gift:'限时礼包'},
  dock: {gacha:'祈愿', doll:'玩偶', bag:'背包', pack:'开包', book:'图鉴', task:'任务', trophy:'成就', event:'活动', shop:'商店'}
};
const labels = Object.assign({
  profile:'玩家资料', energy:'体力补给', coin:'金币', gem:'星钻',
  workshop:'合成工坊', character:'星织师 · 汐月'
}, ...Object.values(sections));
const promos = [
  ['月下星愿','星海列车','皮肤祈愿','gacha','art/snowbunny.png'],
  ['星织之约','汐月的故事','角色档案','character','art/landscape.png'],
  ['星夜工坊','制作限定玩偶','委托进行中','order','art/portrait.png']
];
const state = { energy:68, coin:128640, gem:3680, packs:3, dolls:0, collected:0, claimed:new Set() };
const alerts = new Set(['mail','calendar','order','gift','task','event']);
const format = n => n.toLocaleString('en-US');
let lastFocus;

function fit() {
  // Keep the controls at the edges as taller phones reveal more of the artwork.
  const portrait = matchMedia('(orientation: portrait)').matches;
  const scale = portrait
    ? Math.min(innerWidth/750, innerHeight/1200)
    : Math.min(innerWidth/1640, innerHeight/1080);
  stage.style.width = innerWidth/scale+'px';
  stage.style.height = innerHeight/scale+'px';
  stage.style.setProperty('--fit',scale);
}
fit();
window.addEventListener('resize',fit);
function clock() {
  $('time').textContent = new Date().toTimeString().slice(0,5);
}
clock();
setInterval(clock,10000);

function updateHud() {
  for (const currency of ['energy','coin','gem']) {
    $('#'+currency).textContent = format(state[currency]);
  }
  for (const [zone, entries] of Object.entries(sections)) {
    const side = zone === 'left' || zone === 'right';
    $('.'+zone).innerHTML = Object.entries(entries).map(([key,label]) => {
      let glyph = icon(key);
      if (alerts.has(key)) glyph += '<i class="badge" aria-hidden="true"></i>';
      if (key === 'pack' && state.packs) glyph += '<i class="badge count">'+state.packs+'</i>';
      if (side) glyph = '<span class="round">'+glyph+'</span>';
      return '<button data-open="'+key+'" aria-label="'+label+'">'+glyph+(zone === 'tools' ? '' : label)+'</button>';
    }).join('');
  }
}
$('.focus').innerHTML = icon('eye');
$('.stars').innerHTML = '<i></i>'.repeat(5);
$('.entry-art').innerHTML = icon('workshop');
updateHud();

function showPromo(index) {
  const [title,description,tag,target,image] = promos[index];
  const banner = $('#promo');
  banner.dataset.index = index;
  banner.dataset.open = target;
  banner.innerHTML = '<img src="'+image+'" alt=""><span class="tag">'+tag+'</span><strong>'+title+'</strong><small>'+description+'</small>';
  [...$('.pages').children].forEach((b,i) => b.setAttribute('aria-pressed', i === index));
}
promos.forEach(([name], i) => {
  const b = document.createElement('button');
  b.setAttribute('aria-label',name);
  b.onclick = () => showPromo(i);
  $('.pages').append(b);
});
showPromo(0);

function closePanel() {
  shade.hidden = true;
  $('#hud').hidden = false;
  $('#hud').inert = false;
  $('#restore').hidden = true;
  const trigger = lastFocus?.isConnected ? lastFocus : $('#hud [data-open="'+lastFocus?.dataset.open+'"]');
  trigger?.focus({preventScroll:true});
}
function admire() {
  shade.hidden = true;
  $('#hud').hidden = true;
  $('#restore').hidden = false;
  $('#restore').focus({preventScroll:true});
}
function panel(title,text,buttons = [['返回大厅',closePanel]],art = '') {
  $('#hud').inert = true;
  shade.hidden = false;
  $('#heading').textContent = title;
  const detail = $('#detail');
  detail.innerHTML = art === 'snow' ? '<img src="art/snowbunny.png" alt="雪绒兔">' : art ? icon(art) : '';
  detail.append(document.createTextNode(text));
  actions.classList.toggle('grid',buttons.length > 3);
  actions.replaceChildren(...buttons.map(([label,fn]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.disabled = !fn;
    b.onclick = fn;
    return b;
  }));
  $('.close').focus({preventScroll:true});
}
const go = key => [labels[key], () => openPanel(key)];
const claimables = {
  calendar: ['今日签到', 'coin', 300],
  mail: ['星织师的见面礼', 'packs', 1],
  task: ['每日任务 · 登录大厅', 'energy', 10],
  gift: ['月下星愿 · 限时赠礼', 'gem', 60]
};
function openPanel(key) {
  if (key === 'eye') return admire();
  const title = labels[key];
  const {energy,packs,coin,gem,dolls,collected,claimed} = state;
  const show = (text,buttons,art) => panel(title,text,buttons,art);
  if (key in claimables) {
    const [name,kind,num] = claimables[key];
    const label = {coin:'金币',energy:'体力',packs:'卡包',gem:'星钻'}[kind];
    const button = claimed.has(key) ? ['已领取',null] : ['领取',() => {
      state[kind] += num;
      claimed.add(key);
      alerts.delete(key);
      updateHud();
      openPanel(key);
    }];
    return show(name+'\n'+label+' × '+num,[button,['返回大厅',closePanel]],key);
  }
  switch (key) {
    case 'menu':
      return show('',Object.keys({...sections.left,...sections.right,...sections.dock}).map(go));
    case 'settings':
      return show('月潮星愿 · 本地预览\n资源和收藏进度仅在本次预览中保留。',[
        [document.fullscreenElement?'退出全屏':'全屏显示',async () => {
          try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
            closePanel();
          } catch { show('当前浏览器不支持全屏显示。'); }
        }],['欣赏原画',admire]]);
    case 'workshop':
      return show('雪绒兔玩偶\n制作消耗  5 体力   ·   已拥有 '+dolls+' 件',[
        energy >= 5 ? ['制作一件',() => {
          state.energy -= 5;
          state.dolls++;
          alerts.add('order');
          updateHud();
          panel('制作完成','雪绒兔已放入背包。',[go('order'),go('bag')],'snow');
        }] : go('energy'),go('order')],'snow');
    case 'order':
      return show('委托物品  雪绒兔 × 1   ·   持有 '+dolls+' 件\n报酬  120 金币和 1 个卡包',[
        dolls ? ['交付订单',() => {
          state.dolls--;
          state.coin += 120;
          state.packs++;
          if (!state.dolls) alerts.delete('order');
          updateHud();
          panel('订单已交付','金币 +120    卡包 +1',[go('pack'),['返回大厅',closePanel]],'order');
        }] : go('workshop'),go('bag')],'order');
    case 'pack':
      return show('月下星愿卡包 × '+packs,[packs ? ['拆开卡包',() => {
        state.packs--;
        state.collected++;
        updateHud();
        panel('获得卡片','月下星愿 · 雪绒兔  × 1',[go('bag'),go('pack')],'snow');
      }] : go('order'),go('bag')],'pack');
    case 'book':
      return location.assign('../book/index.html');
    case 'gacha':
      return location.assign('../gacha/index.html');
    case 'bag': case 'home': case 'doll':
      return show('雪绒兔玩偶 × '+dolls+'    卡包 × '+packs+'\n雪绒兔卡片 × '+collected,[go('workshop'),go('pack')],'doll');
    case 'event': case 'bell':
      alerts.delete('event');
      updateHud();
      return panel('月下星愿','星海列车已到站，祈愿获得角色皮肤。\n完成工坊订单可领取雪绒兔卡包。',[go('gacha'),go('order')],'gacha');
    case 'character': case 'chat': case 'heart':
      return panel(labels.character,'“在每只玩偶的心口，我都缝进了一颗星星。”\n亲密度  Lv. 5',[['欣赏原画',admire],go('workshop')],'heart');
    case 'shop': case 'gem': case 'coin':
      return show('金币 '+format(coin)+'   ·   星钻 '+format(gem)+'\n完成订单可获得金币，限时礼包可领取星钻。',[go('order'),go('gift')],'shop');
    case 'energy':
      return show('体力 '+energy+' / 80\n每日任务可领取体力。',[go('task')],'task');
    case 'profile':
      return show('星海旅人    Lv. 36\n雪绒兔玩偶 × '+dolls+'    收藏卡片 × '+collected,[go('bag'),go('settings')]);
    case 'friends': case 'guild':
      return show(key === 'friends' ? '好友列表为空。' : '尚未加入公会。',undefined,key);
    case 'pass': case 'trophy':
      return show('初遇星海 · 登录造物屋\n'+(claimed.has('task')?'奖励已领取':'任务已完成，可领取奖励。'),[go('task')],key);
  }
}

$('#hud').addEventListener('click', e => {
  const button = e.target.closest('[data-open]');
  if (!button) return;
  lastFocus = button;
  openPanel(button.dataset.open);
});
$('#restore').onclick = $('.close').onclick = closePanel;
shade.onclick = e => { if (e.target === shade) closePanel(); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (!shade.hidden || !$('#restore').hidden)) closePanel();
});

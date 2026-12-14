'use strict';

const $ = id => document.getElementById(id);
const stage = $('stage');
const pages = document.querySelectorAll('[data-page]');
const fields = { text:'文字', icon:'图标', x:'X', y:'Y', w:'宽度', h:'高度', font:'字号', radius:'圆角', color:'文字颜色', fill:'底色', stitch:'缝线颜色', hidden:'隐藏' };
const names = {
    downloadCard:'下载进度', confirmCard:'更新确认', retryCard:'失败重试',
    barBg:'进度槽', barFill:'进度填充', progressPin:'进度纽扣',
    brand:'标题组', pin:'纽扣', agreement:'协议组', check:'勾选框',
    profile:'玩家信息', avatar:'头像', track:'经验槽', progress:'经验条', stamina:'体力栏',
    bolt:'闪电', wallet:'金币栏', currency:'金币', settings:'设置', cog:'齿轮',
    daily:'签到入口', calendar:'日历', quests:'任务入口', notebook:'任务本', dot:'提示红点',
    inbox:'卡包入口', booster:'待拆卡包', order:'订单条', customer:'顾客', product:'订单玩偶',
    rewardCoin:'奖励金币', rewardPack:'奖励卡包', dock:'底部导航', workshop:'工坊入口',
    machine:'缝纫机', orders:'订单入口', clipboard:'订单夹', packs:'开包入口',
    pack:'卡包', album:'图鉴入口', book:'收藏册',
    envelope:'惊喜布包', stock:'卡包数量', stockIcon:'布包图标', titlePin:'标题纽扣',
    rabbitGroup:'雪绒兔卡片', bearGroup:'可可熊卡片', catGroup:'橘子船长卡片',
    rabbitArt:'兔子卡面', bearArt:'小熊卡面', catArt:'小猫卡面', collection:'收藏图鉴',
    rabbitSlot:'兔子卡位', bearSlot:'小熊卡位', catSlot:'小猫卡位',
    rabbitThumb:'兔子缩略图', bearThumb:'小熊缩略图', catThumb:'小猫缩略图',
};
const entries = new Map();
const templates = new Map();
const historyStack = [];
let layout, saved, etag, selected, drag, scale, saving = false;
let page = 'login', playing = false, checked = false;
let progressFrame;
let packs = new PackPreview();
let island, origin = 'home', modalHistory = [];
const assetsByName = new Map();
const [route,requestedView] = location.hash.slice(1).split('/');
const still = new URLSearchParams(location.search).has('still');
if (still) document.body.classList.add('still');

function fit() {
    if (!layout) return;
    const area = stage.parentElement.parentElement;
    scale = still ? Math.min(innerWidth / layout.width,innerHeight / layout.height)
        : Math.min((area.clientWidth - 24) / layout.width, (area.clientHeight - 72) / layout.height);
    stage.style.transform = 'scale(' + scale + ')';
    $('viewport').style.width = layout.width * scale + 'px';
    $('viewport').style.height = layout.height * scale + 'px';
}
new ResizeObserver(fit).observe(document.querySelector('section'));

function buttons() {
    $('undo').disabled = !historyStack.length || playing;
    $('save').disabled = saving || JSON.stringify(layout) === saved;
}
function remember() {
    const snapshot = JSON.stringify(layout);
    if (historyStack.at(-1)?.snapshot === snapshot) return;
    historyStack.push({ snapshot, page, id:selected?.data.id, state:$('updateState').value, pack:$('packState').value });
    if (historyStack.length > 80) historyStack.shift();
}
function undo() {
    const last = historyStack.pop();
    if (!last) return;
    layout = JSON.parse(last.snapshot);
    $('updateState').value = last.state;
    $('packState').value = last.pack;
    show(last.page, last.id);
}

// 切图是可选的。换色、改圆角或缩小到无法容纳固定边时，立即回到实时绘制。
async function loadTemplates() {
    const response = await fetch('/slices/manifest.json');
    if (!response.ok) return;
    const { images } = await response.json();
    await Promise.allSettled(images.filter(i => i.nineSlice && (!still || i.uses.some(u=>u.page===route))).map(async image => {
        if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.png$/.test(image.file)) return;
        const png = new Image();
        png.src = '/slices/' + image.file;
        await png.decode();
        if (png.naturalWidth !== image.width || png.naturalHeight !== image.height) return;
        for (const use of image.uses) templates.set(use.page + '/' + use.layer, { image, use, png });
    }));
}

function paintPanel(el, d, width = d.w) {
    const template = templates.get(page + '/' + d.id);
    let active = false;
    if (template && !d.icon) {
        const { image, use, png } = template;
        const { left, right, top, bottom, axis } = image.nineSlice;
        const w = Math.round(width) + 2*image.padding, h = Math.round(d.h) + 2*image.padding;
        active = d.fill === use.fill && d.stitch === use.stitch && d.radius === use.radius &&
            w > left + right && h > top + bottom &&
            (axis === 'both' || d.h === use.height);
        if (active) {
            const canvas = el.querySelector(':scope > canvas') || document.createElement('canvas');
            if (!canvas.parentNode || canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
                canvas.style.inset = -image.padding + 'px';
                drawNineSlice(canvas, png, image.nineSlice);
                el.prepend(canvas);
            }
        }
    }
    el.classList.toggle('sliced', active);
    el.classList.toggle('panel', !active && !!d.fill);
    el.classList.toggle('sewn', !active && !!d.stitch);
    el.style.backgroundColor = active ? '' : d.fill || '';
}
function setIcon(el, name) {
    if (!name) return;
    const {source,cols,rows,index} = assetsByName.get(name);
    el.classList.toggle('packArt', source==='pack-art');
    el.dataset.icon=name;
    Object.assign(el.style,{
        backgroundImage:'url('+source+'.png)',backgroundSize:cols*100+'% '+rows*100+'%',
        backgroundPosition:(index%cols)*100/Math.max(1,cols-1)+'% '+Math.floor(index/cols)*100/Math.max(1,rows-1)+'%',
    });
}
function paint({ data:d, el, row, caption }) {
    setIcon(el,d.icon);
    paintPanel(el,d);
    el.style.setProperty('--thread', d.stitch || 'transparent');
    Object.assign(el.style, {
        left:d.x+'px', top:d.y+'px', width:d.w+'px', height:d.h+'px', display:d.hidden?'none':'grid',
        fontSize:(d.font || 24)+'px', color:d.color || '',
        borderRadius:(d.radius || 0)+'px',
    });
    if (caption) caption.textContent = playing && checked && d.action === 'check' ? '✓' : d.text;
    const position = /^cell\d+$/.test(d.id) ? '格子 ' + (Number(d.id.slice(4))+1) : '';
    row.textContent = (d.children ? '▾  ' : '') + (d.text || position || names[d.id] || d.icon || d.id) + (d.hidden ? ' · 隐藏' : '');
    row.classList.toggle('dim', !!d.hidden);
}
function add(d, parent, depth) {
    const el = document.createElement('div');
    el.className = 'node';
    el.dataset.id = d.id;
    if (d.icon) el.dataset.icon = '';
    if (d.action) el.dataset.action = d.action;
    const caption = 'text' in d ? document.createElement('span') : null;
    if (caption) el.append(caption);
    (parent?.el || stage).append(el);
    const row = document.createElement('button');
    row.className = 'layer';
    row.title = d.id;
    row.style.paddingLeft = (depth*15+8)+'px';
    const entry = { data:d, el, row, caption, parent };
    row.onclick = () => select(entry);
    $('layers').append(row);
    entries.set(d.id, entry);
    paint(entry);
    d.children?.forEach(child => add(child, entry, depth+1));
}
function select(entry) {
    selected?.el.classList.remove('selected');
    selected?.row.classList.remove('on');
    selected = entry;
    $('fields').replaceChildren();
    $('name').textContent = entry ? entry.data.id : playing ? '交互预览' : '请选择图层';
    $('parent').hidden = !entry?.parent;
    if (!entry) return;
    const d = entry.data;
    entry.el.classList.add('selected');
    entry.row.classList.add('on');
    entry.row.scrollIntoView({ block:'nearest' });
    $('parent').onclick = () => select(entry.parent);
    for (const [key,title] of Object.entries(fields)) {
        if (!(key in d) && key !== 'hidden') continue;
        const label = document.createElement('label');
        label.textContent = title;
        const input = document.createElement(key === 'icon' ? 'select' : 'input');
        input.name = key;
        if (key === 'icon') {
            const choices = ['home','hotupdate','login'].includes(page) ? layout.icons : Array.from(assetsByName.keys());
            choices.forEach(name => input.add(new Option(name,name)));
        } else if (key === 'hidden') {
            input.type = 'checkbox';
            input.checked = !!d.hidden;
        } else if (typeof d[key] === 'number') {
            input.type = 'number';
            input.min = ['x','y'].includes(key) ? -3000 : key === 'radius' ? 0 : 1;
            input.max = 3000;
        } else input.type = key === 'text' ? 'text' : 'color';
        if (key === 'text' || key === 'icon') label.className = 'wide';
        input.value = d[key] ?? '';
        let editing = false;
        input.oninput = () => {
            if (!input.validity.valid || (input.type === 'number' && !input.value)) return;
            if (!editing) remember();
            editing = true;
            if (key === 'hidden' && !input.checked) delete d.hidden;
            else d[key] = key === 'hidden' ? true : input.type === 'number' ? input.valueAsNumber : input.value;
            paint(entry);
            buttons();
            $('status').textContent = '修改未保存';
        };
        input.onchange = () => { editing = false; };
        input.onblur = () => { if (input.type === 'number') input.value = d[key]; };
        label.append(input);
        $('fields').append(label);
    }
}
function show(next, id) {
    cancelAnimationFrame(progressFrame);
    stopDragging();
    if (!catalog.dialogs[next]) {
        origin=next;
        modalHistory=[];
    }
    page = next;
    drag = null;
    entries.clear();
    stage.replaceChildren();
    $('layers').replaceChildren();
    $('layers').inert = playing;
    const updating = page === 'hotupdate';
    const packing = page === 'pack';
    const view = playing ? packs.view : $('packState').value;
    stage.dataset.page = page;
    stage.dataset.view = packing ? view : '';
    stage.classList.toggle('modalPage',!!catalog.dialogs[page]);
    $('screen').value=page;
    $('packState').hidden = !packing || playing;
    $('updateState').hidden = !updating;
    $('status').textContent = updating ? '在画布下方切换更新状态。进度和下载大小为预览示例。'
        : packing ? (playing ? '点击布包拆卡。已收藏的卡片可在图鉴中点开回看，退出预览后重置。' : '在画布下方切换布包、三张卡面和图鉴，点击交互预览体验拆包。')
        : page === 'workshop' ? '拖动相同材料合成，也可先后点选两个格子。右上角的问号可以查看配方。'
        : playing ? '点击按钮体验流程。示例进度仅在本轮预览有效。' : '';
    pages.forEach(b => b.classList.toggle('on', b.dataset.page === (packing && view==='album' ? 'album' : page)));
    stage.classList.toggle('playing',playing);
    const background = catalog.backgrounds[playing && catalog.dialogs[page] ? origin : page] || 'home';
    stage.style.setProperty('--backdrop','url('+background+'.png)');
    Object.assign(stage.style, { width:layout.width+'px',height:layout.height+'px',backgroundImage:'url('+background+'.png)' });
    for (const d of layout[page]) {
        if (updating && d.id.endsWith('Card') && d.id !== $('updateState').value) continue;
        if (d.view && d.view !== view && !(d.view === 'reveal' && packs.cards.includes(view))) continue;
        add(d, null, 0);
    }
    if (packing) renderPack(view);
    renderIsland();
    if (page === 'home' && playing) {
        const badge = entries.get('badge');
        badge.caption.textContent = packs.remaining;
        if (!packs.remaining) badge.el.style.display = 'none';
    }
    select(entries.get(id));
    fit();
    buttons();
    if (playing && updating && entries.has('downloadCard')) previewDownload();
}
$('updateState').onchange = () => show('hotupdate');
$('packState').onchange = () => show('pack');

function renderPack(view) {
    const el = id => entries.get(id).el;
    const text = (id,value) => { entries.get(id).caption.textContent = value; };
    el(view === 'album' ? 'albumText' : 'packsText').classList.add('currentTab');
    if (!playing) return;
    text('remaining','× ' + packs.remaining);
    if (packs.reviewing) {
        el('newBadge').style.display = 'none';
        text('collectCard','返回图鉴');
    } else if (packs.pending && packs.collected===packs.cards.length && view!=='album') {
        text('newBadge','重复');
        text('collectCard','收下卡片');
    }
    if (view !== 'album') return;
    text('collected','已收藏  ' + packs.collected + ' / ' + packs.cards.length);
    if (packs.pending) text('nextPack','查看新卡');
    else if (!packs.remaining) text('nextPack','返回大厅');
    else if (!packs.collected) text('nextPack','去开包');
    packs.cards.forEach((id,index) => {
        if (index < packs.collected) el(id+'Slot').dataset.action = id;
        else {
            el(id+'Thumb').style.backgroundImage='none';
            el(id+'Thumb').classList.add('uncollected');
            text(id+'Caption','未收藏');
        }
    });
}

function previewDownload() {
    const fill = entries.get('barFill'), pin = entries.get('progressPin');
    const full = entries.get('barBg').data.w - 2 * fill.data.x;
    const start = performance.now();
    function frame(now) {
        const elapsed = now - start;
        const ratio = Math.min(1, Math.max(0, (elapsed-650)/4800));
        fill.el.style.width = full * ratio + 'px';
        paintPanel(fill.el, fill.data, full * ratio);
        pin.el.style.left = (fill.data.x + full * ratio - pin.data.w/2) + 'px';
        entries.get('percent').caption.textContent = Math.round(ratio * 100) + '%';
        entries.get('status').caption.textContent = !ratio ? '正在检查更新…'
            : ratio < 1 ? entries.get('status').data.text : '正在进入游戏…';
        if (elapsed > 6300) show('login');
        else progressFrame = requestAnimationFrame(frame);
    }
    frame(start);
}
function move(x,y) {
    const d = selected.data;
    d.x = Math.round(x);
    d.y = Math.round(y);
    for (const key of ['x','y']) $('fields').querySelector('[name='+key+']').value = d[key];
    paint(selected);
    buttons();
    $('status').textContent = '修改未保存';
}
stage.onpointerdown = e => {
    if (playing) return beginMerge(e);
    if (e.button !== 0 || drag) return;
    const hit = entries.get(e.target.closest('.node')?.dataset.id);
    // 从图层树选中一组后，可抓住其中任意元素拖动整组。
    const entry = selected?.el.contains(e.target) ? selected : hit;
    select(entry);
    if (!entry) return;
    stage.setPointerCapture(e.pointerId);
    drag = { pointer:e.pointerId, hit, x:entry.data.x, y:entry.data.y, left:e.clientX, top:e.clientY };
};
stage.onpointermove = e => {
    if (playing) return moveMerge(e);
    if (drag?.pointer !== e.pointerId) return;
    const dx = e.clientX-drag.left, dy = e.clientY-drag.top;
    if (!drag.moved) {
        if (Math.hypot(dx,dy)<3) return;
        remember();
        drag.moved = true;
    }
    move(drag.x+dx/scale,drag.y+dy/scale);
};
stage.onpointerup = e => {
    if (playing) return endMerge(e);
    if (drag?.pointer !== e.pointerId) return;
    if (!drag.moved) select(drag.hit);
    drag = null;
};
stage.onlostpointercapture = () => { drag = null; stopDragging(); };
stage.onclick = e => {
    if (!playing) return;
    const el = e.target.closest('[data-action]');
    const action = el?.dataset.action;
    if (islandAction(action,el)) return;
    if (['update','retry'].includes(el?.dataset.action)) {
        $('updateState').value = 'downloadCard';
        show('hotupdate');
    }
    if (el?.dataset.action === 'home') show('home');
    if (el?.dataset.action === 'check') {
        checked = !checked;
        paint(entries.get(el.dataset.id));
    }
};
document.onkeydown = e => {
    if (!layout || playing || drag) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('save').click(); return; }
    if (e.target.matches('input, select')) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); return; }
    const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if (!delta || !selected) return;
    e.preventDefault();
    if (!e.repeat) remember();
    const step = e.shiftKey ? 10 : 1;
    move(selected.data.x + delta[0]*step,selected.data.y + delta[1]*step);
};
$('undo').onclick = undo;
$('preview').onclick = () => {
    if (!layout) return;
    playing = !playing;
    island = new IslandPreview(layout);
    modalHistory=[];
    if (catalog.dialogs[page]) origin = ['terms','privacy'].includes(page) ? 'login' : 'home';
    packs = new PackPreview(playing && page === 'pack' ? $('packState').value : 'sealed');
    $('preview').classList.toggle('on',playing);
    $('preview').textContent = playing ? '返回编辑' : '交互预览';
    if (playing && page==='workshop') navigate('workshop');
    else show(page);
};
$('save').onclick = async () => {
    saving = true;
    buttons();
    const body = JSON.stringify(layout);
    try {
        const response = await fetch('/layout.json', { method:'PUT', headers:{'Content-Type':'application/json','If-Match':etag}, body });
        if (response.status === 412) throw new Error('文件已在别处修改，未覆盖。请刷新后再编辑。');
        if (response.status === 400) throw new Error('布局未保存，' + await response.text());
        if (!response.ok) throw new Error('保存失败，请检查服务。');
        etag = response.headers.get('etag');
        saved = body;
        $('status').textContent = '布局已保存到 ui-design/assets/layout.json。';
    } catch (e) { $('status').textContent = e.message; }
    finally { saving = false; buttons(); }
};
window.onbeforeunload = e => {
    if (layout && JSON.stringify(layout) !== saved) { e.preventDefault(); e.returnValue = true; }
};
async function start() {
    const response = await fetch('/layout.json');
    etag = response.headers.get('etag');
    layout = await response.json();
    for (const [key,[source,cols,rows]] of Object.entries(catalog.atlases)) {
        layout[key].forEach((name,index)=>assetsByName.set(name,{source,cols,rows,index}));
    }
    island = new IslandPreview(layout);
    await loadTemplates().catch(() => templates.clear());
    saved = JSON.stringify(layout);
    $('size').textContent = layout.width + ' × ' + layout.height;
    for (const [label,items] of [['主界面',catalog.screens],['弹窗',catalog.dialogs]]) {
        const group = document.createElement('optgroup');
        group.label = label;
        for (const [key,title] of Object.entries(items)) group.append(new Option(title,key));
        $('screen').append(group);
    }
    pages.forEach(b => b.onclick = () => navigate(b.dataset.page));
    $('screen').onchange = () => navigate($('screen').value);
    if (route==='pack' && requestedView && [...$('packState').options].some(o=>o.value===requestedView)) $('packState').value=requestedView;
    if (route==='hotupdate' && requestedView && [...$('updateState').options].some(o=>o.value===requestedView)) $('updateState').value=requestedView;
    show(Object.hasOwn(catalog.screens,route) || Object.hasOwn(catalog.dialogs,route) ? route : 'hotupdate');
}
start().catch(() => $('status').textContent = '请在 ui-design 目录运行 npm start，再打开 http://127.0.0.1:7631/');

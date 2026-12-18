'use strict';

const stage = document.querySelector('main'), modal = document.querySelector('dialog');
const page = document.body.dataset.page;
const png = key => '../../shared/' + wishFiles[key];
const names = { back:'返回大厅', eye:'隐藏界面', rates:'概率说明', book:'人物图鉴', gacha:'前往祈愿', action:'互动',
    single:'祈愿一次', ten:'祈愿十次' };
const idOf = ({ character, skin }) => character.id + skin.id;
const titleOf = ({ character, skin }) => character.name + ' · ' + skin.name;
const link = (to, item) => '../'+to+'/index.html?skin='+encodeURIComponent(idOf(item));

function preview(roster) {
    const outfits = new Map(roster.map(character => [character, character.skins.map(skin => ({ character, skin }))]));
    const all = [...outfits.values()].flat();
    const pool = all.filter(({ skin }) => skin.weight > 0);
    const weight = pool.reduce((sum, { skin }) => sum + skin.weight, 0);
    const available = page === 'book' ? all : pool;
    const request = new URLSearchParams(location.search).get('skin');
    let current = available.find(item => idOf(item) === request)
        || available.find(item => item.character.id === request?.slice(0, -2)) || available[0];
    const selected = new Map(roster.map(character => [character, outfits.get(character)[0]]));

    function choose(item) {
        current = item;
        selected.set(item.character, item);
        render();
    }

    function show(title, message, rows = []) {
        modal.querySelector('h2').textContent = title;
        const content = modal.querySelector('p');
        content.textContent = message;
        for (const [item, value] of rows) {
            const row = document.createElement('a');
            row.href = link('book', item);
            row.style.color = item.skin.color;
            row.textContent = titleOf(item) + '　' + value;
            content.append(row);
        }
        modal.showModal();
    }

    function openAction(key) {
        if (key === 'back') return location.assign('../home/index.html');
        if (key === 'book' || key === 'gacha') return location.assign(link(key, current));
        if (key === 'eye') return stage.classList.add('hide');
        if (key === 'action') return show(titleOf(current),'可在客户端点击角色，查看 Spine 互动动作。');
        if (key === 'rates') {
            const rates = pool.map(item => {
                const p = item.skin.weight / weight * 100;
                return [item, p < .01 ? '<0.01%' : p > 99.99 && pool.length > 1 ? '>99.99%' : Number(p.toFixed(2))+'%'];
            });
            return show(names[key],'每次获得一套皮肤。重复获得时，持有数量累加。', rates);
        }
        if (key === 'single' || key === 'ten') {
            const results = new Map();
            for (let i = 0; i < (key === 'single' ? 1 : 10); i++) {
                let roll = Math.random() * weight;
                const hit = pool.find(item => (roll -= item.skin.weight) < 0) || pool.at(-1);
                results.set(hit, (results.get(hit) || 0) + 1);
            }
            show(names[key], '结果预览，不扣除星钻。点击皮肤查看图鉴。',
                Array.from(results, ([item, count]) => [item, '× ' + count]));
        }
    }

    function place(el, rect) {
        Object.assign(el.style,{left:rect.x+'px',top:rect.y+'px',width:rect.width+'px',height:rect.height+'px'},rect.style);
        stage.append(el);
    }

    function button(rect, label, click) {
        const el = document.createElement('button');
        el.setAttribute('aria-label',label);
        el.onclick = click;
        place(el,rect);
        return el;
    }

    function rail(rect, skinLabel, portrait) {
        const avatar = rect.id === 'avatar';
        const { limit, gap } = railSpec[rect.id];
        const items = avatar ? [...selected.values()] : page === 'gacha' ? pool : outfits.get(current.character);
        const index = items.indexOf(current);
        const first = Math.floor(index / limit) * limit;
        const visible = items.slice(first, first + limit);
        const step = rect.width + gap;
        const byName = page === 'book' && !avatar;
        const move = (delta, swipe = false) => {
            const item = (byName && !swipe) || items.length <= limit
                ? items[(index + delta + items.length) % items.length] : items[first + delta * limit];
            if (item) choose(item);
            else if (byName) choose(delta < 0 ? items.at(-1) : items[0]);
        };
        visible.forEach((item, i) => {
            const data = avatar ? item.character : item.skin;
            const box = { ...rect, x:rect.x + (i - (visible.length - 1)/2) * step };
            let dragged = false;
            const el = button(box, avatar ? data.name : titleOf(item), () => { if (!dragged) choose(item); });
            el.className = rect.id;
            el.setAttribute('aria-pressed', item === current);
            el.style.setProperty('--accent',item.skin.color);
            el.dataset.code = avatar ? data.id.slice(4) : data.id;
            const img = new Image();
            img.alt = data.name;
            img.src = '../../../../../client/assets/bundle/Char/' + data.avatar;
            el.append(img);
            if (items.length < 2) return;
            let start;
            el.onpointerdown = e => { dragged = false; start = e.clientX; el.setPointerCapture(e.pointerId); };
            el.onpointerup = e => {
                const dx = start - e.clientX;
                dragged = Math.abs(dx) > 30;
                if (dragged) move(Math.sign(dx), true);
            };
        });
        const width = portrait ? 72 : 56;
        const reach = byName ? (portrait ? 201 : 165) : limit * step/2 + (portrait ? 32 : 25);
        const anchor = byName ? skinLabel : rect;
        for (const delta of [-1,1]) {
            if (byName ? items.length < 2 : !items[first + delta * limit]) continue;
            const x = rect.x + (rect.width - width)/2 + delta * reach;
            const y = anchor.y + (anchor.height - width)/2;
            const label = byName ? (delta === 1 ? '下一套皮肤' : '上一套皮肤') : (delta === 1 ? '下一页' : '上一页');
            const el = button({ x, y, width, height:width }, label, () => move(delta));
            el.className = 'arrow';
            el.textContent = delta === 1 ? '›' : '‹';
        }
    }

    function render() {
        const portrait = innerHeight >= innerWidth;
        const {width,height,layers,buttons} = wishLayout(page,portrait,roster,current);
        const scale = Math.min(innerWidth/width,innerHeight/height);
        Object.assign(stage.style,{width:width+'px',height:height+'px',transform:'translate(-50%,-50%) scale('+scale+')'});
        stage.style.setProperty('--accent',current.skin.color);
        stage.replaceChildren();
        for (const layer of layers) {
            if (/^(avatar|outfit)\./.test(layer.id)) continue;
            if (!current.skin.motion && layer.id.startsWith('action.')) continue;
            const flat = layer.asset === 'prayer-flat';
            const el = document.createElement(flat ? 'div' : layer.asset ? 'img' : 'span');
            if (flat) {
                el.style.background = 'url("'+png(layer.asset)+'") center / 350% 350% no-repeat';
                el.style.borderRadius = '6px';
            } else if (layer.asset) {
                el.src = png(layer.asset);
                el.alt = '';
            } else el.textContent = layer.text;
            place(el,layer);
            if (layer.id === 'ten.base' || layer.id === 'gacha.base') {
                el.style.filter = 'none';
                el.style.background = current.skin.color;
            }
        }
        for (const rect of buttons) {
            if (rect.id === 'action' && !current.skin.motion) continue;
            if (railSpec[rect.id]) rail(rect,layers.find(layer => layer.id === 'skin.label'),portrait);
            else button(rect,names[rect.id],() => openAction(rect.id));
        }
    }
    stage.onclick = event => { if (event.target === stage) stage.classList.remove('hide'); };
    document.addEventListener('keydown',event => { if (event.key === 'Escape') stage.classList.remove('hide'); });
    modal.onclick = event => { if (event.target === modal) modal.close(); };
    window.addEventListener('resize',render);
    choose(current);
}

// file:// 使用同一份配置生成的离线索引，预览服务器优先读当前配置。
if (location.protocol === 'file:') preview(offlineWishRoster);
else fetch('../../../../../config/wish-characters.json').then(response => response.json())
    .catch(() => offlineWishRoster).then(preview);

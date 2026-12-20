'use strict';

const stage = document.querySelector('main'), modal = document.querySelector('dialog');
const page = document.body.dataset.page;
const png = key => '../../shared/' + wishFiles[key];
const names = { back:'返回大厅', eye:'隐藏界面', rates:'概率说明', book:'人物图鉴', gacha:'前往祈愿', action:'互动',
    single:'祈愿一次', ten:'祈愿十次' };
const idOf = ({ character, skin }) => character.id + skin.id;
const titleOf = ({ character, skin }) => '★'.repeat(skin.stars) + ' ' + character.name + ' · ' + skin.name;
const link = (to, item) => '../'+to+'/index.html?skin='+encodeURIComponent(idOf(item));

function preview(data) {
    const { outfits, at } = createWishPreview(data);
    let view = at(), timer;
    const available = page === 'book' ? view.all : view.pool?.rates ?? [];
    const request = new URLSearchParams(location.search).get('skin');
    let current = available.find(item => idOf(item) === request)
        || available.find(item => item.character.id === request?.slice(0, -2)) || available[0] || view.all[0];
    const selected = new Map(data.roster.map(character => [character, outfits.get(character)[0]]));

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
        content.scrollTop = 0;
    }

    function openAction(key) {
        if (key === 'back') return location.assign('../home/index.html');
        if (key === 'book' || key === 'gacha') return location.assign(link(key, current));
        if (key === 'eye') return stage.classList.add('hide');
        if (key === 'action') return show(titleOf(current),'可在客户端点击角色，查看 Spine 互动动作。');
        const { pool } = view;
        if (pool !== at().pool) {
            render();
            return show('奖池已更新', '请重新确认奖池和消耗。');
        }
        if (!pool) return show(names[key], '暂无开放奖池。');
        if (key === 'rates') {
            const odds = rate => rate.percent + (pool.pityCount ? ' / '+(rate.pityPercent ?? '0%') : '');
            const lines = [pool.name+' · 每次消耗 '+pool.unitCost+' '+pool.costName];
            if (pool.startAt || pool.endAt) lines.push('北京时间 '+(pool.startAt || '不限')+' 至 '+(pool.endAt || '不限'));
            if (pool.pityCount) {
                const threshold = pool.pityStars === 5 ? '5 星' : pool.pityStars+' 星及以上';
                lines.push('最多 '+pool.pityCount+' 抽必得'+threshold+'皮肤，抽到后重新计数。');
                lines.push('当前连续未中 '+pool.misses+' 次。以下为基础概率 / 保底概率。');
            } else lines.push('本期无保底。');
            lines.push(pool.starRates.map(rate => '★'.repeat(rate.stars)+' '+odds(rate)).join('\n'));
            return show(names[key], lines.join('\n'), pool.rates.map(item => [item, odds(item)]));
        }
        if (key === 'single' || key === 'ten') {
            const count = key === 'single' ? 1 : 10;
            const results = drawPreview(pool, count);
            render();
            show(names[key], pool.name+' · 模拟消耗 '+(count*pool.unitCost).toLocaleString('en-US')+' '+pool.costName+'，不实际扣除。点击皮肤查看图鉴。',
                Array.from(results, ([item, count]) => [item, '× ' + count]));
        }
    }

    // 图层按清单 id 复用，头像按可见格子复用。方向专属图层首次出现时再创建。
    const nodes = new Map(), active = new Set(), actions = new WeakMap();
    function place(id, tag, rect) {
        let el = nodes.get(id);
        if (!el) {
            el = document.createElement(tag);
            nodes.set(id, el);
            stage.append(el);
        }
        active.add(el);
        el.style.cssText = '';
        Object.assign(el.style, { zIndex: active.size, left: rect.x+'px', top: rect.y+'px',
            width: rect.width+'px', height: rect.height+'px' }, rect.style);
        return el;
    }

    function button(rect, label, click, swipe) {
        const el = place('button.'+rect.id, 'button', rect);
        el.setAttribute('aria-label',label);
        actions.set(el, { click, swipe });
        if (el.onclick) return el;
        // 翻页时格子会换内容，保留手势状态，防止滑动松手后又选中下一页的皮肤。
        let start, dragged = false;
        el.onclick = e => {
            if (!dragged || !e.detail) actions.get(el).click();
            dragged = false;
        };
        if (swipe) {
            el.onpointerdown = e => { dragged = false; start = e.clientX; el.setPointerCapture(e.pointerId); };
            el.onpointerup = e => {
                const dx = start - e.clientX;
                dragged = Math.abs(dx) > 30;
                if (dragged) actions.get(el).swipe(Math.sign(dx));
            };
        }
        return el;
    }

    function rail(rect, skinLabel, portrait) {
        const avatar = rect.id === 'avatar';
        const { limit, gap } = railSpec[rect.id];
        const items = avatar ? [...selected.values()] : page === 'gacha' ? view.pool.rates : outfits.get(current.character);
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
            const box = { ...rect, id:rect.id+'.'+i, x:rect.x + (i - (visible.length - 1)/2) * step };
            const el = button(box, avatar ? data.name : titleOf(item), () => choose(item),
                delta => { if (items.length > 1) move(delta, true); });
            el.className = rect.id;
            el.setAttribute('aria-pressed', item === current);
            el.style.setProperty('--accent',item.skin.color);
            el.dataset.code = avatar ? data.id.slice(4) : data.id;
            const img = el.firstElementChild ?? el.appendChild(new Image());
            img.alt = data.name;
            const src = '../../../../../client/assets/bundle/Char/' + data.avatar;
            if (img.getAttribute('src') !== src) img.src = src;
        });
        const width = portrait ? 72 : 56;
        const reach = byName ? (portrait ? 201 : 165) : limit * step/2 + (portrait ? 32 : 25);
        const anchor = byName ? skinLabel : rect;
        for (const delta of [-1,1]) {
            if (byName ? items.length < 2 : !items[first + delta * limit]) continue;
            const x = rect.x + (rect.width - width)/2 + delta * reach;
            const y = anchor.y + (anchor.height - width)/2;
            const label = byName ? (delta === 1 ? '下一套皮肤' : '上一套皮肤') : (delta === 1 ? '下一页' : '上一页');
            const el = button({ id:rect.id+'.arrow.'+delta, x, y, width, height:width }, label, () => move(delta));
            el.className = 'arrow';
            if (!el.textContent) el.textContent = delta === 1 ? '›' : '‹';
        }
    }

    function render() {
        const previous = view.pool;
        view = at();
        clearTimeout(timer);
        if (Number.isFinite(view.next)) timer = setTimeout(render, Math.min(view.next-Date.now(), 2147483647));
        const { pool } = view;
        if (page === 'gacha' && previous !== pool) {
            current = pool?.rates.find(item => item.skin === current.skin) ?? pool?.rates[0] ?? view.all[0];
            if (modal.querySelector('h2').textContent === names.rates) modal.close();
        }
        layout(innerHeight >= innerWidth);
    }

    let size;
    function fit() {
        const { width, height } = size;
        const scale = Math.min(innerWidth/width,innerHeight/height);
        stage.style.transform = 'translate(-50%,-50%) scale('+scale+')';
    }

    function layout(portrait) {
        const { pool } = view;
        const {width,height,layers,buttons} = wishLayout(page,portrait,view,current);
        size = { width, height, portrait };
        fit();
        Object.assign(stage.style,{width:width+'px',height:height+'px'});
        stage.style.setProperty('--accent',current.skin.color);
        active.clear();
        for (const layer of layers) {
            if (layer.style?.opacity === 0) continue;
            if (/^(avatar|outfit)\./.test(layer.id)) continue;
            if (!current.skin.motion && layer.id.startsWith('action.')) continue;
            if (!pool && layer.id.startsWith('featured.')) continue;
            if (page === 'gacha' && pool?.costId !== 'gem') {
                if (layer.id === 'wallet.gem') continue;
                if (layer.id === 'wallet.text') layer.x -= 19;
            }
            const flat = layer.asset === 'prayer-flat';
            const el = place(layer.id, flat ? 'div' : layer.asset ? 'img' : 'span', layer);
            if (flat) {
                el.style.background = 'url("'+png(layer.asset)+'") center / 350% 350% no-repeat';
                el.style.borderRadius = '6px';
            } else if (layer.asset) {
                const src = png(layer.asset);
                if (el.getAttribute('src') !== src) el.src = src;
                el.alt = '';
            } else if (el.textContent !== layer.text) el.textContent = layer.text;
            if (!pool && /^(single|ten)\./.test(layer.id)) el.style.opacity = '.55';
            if (layer.id === 'ten.base' || layer.id === 'gacha.base') {
                el.style.filter = 'none';
                el.style.background = current.skin.color;
            }
        }
        for (const rect of buttons) {
            if (rect.id === 'action' && !current.skin.motion) continue;
            if (!pool && page === 'gacha' && rect.id === 'outfit') continue;
            if (railSpec[rect.id]) rail(rect,layers.find(layer => layer.id === 'skin.label'),portrait);
            else button(rect,names[rect.id],() => openAction(rect.id)).disabled = !pool && ['single','ten'].includes(rect.id);
        }
        for (const el of nodes.values()) if (!active.has(el)) el.style.display = 'none';
    }
    stage.onclick = event => { if (event.target === stage) stage.classList.remove('hide'); };
    document.addEventListener('keydown',event => { if (event.key === 'Escape') stage.classList.remove('hide'); });
    modal.onclick = event => { if (event.target === modal) modal.close(); };
    window.addEventListener('resize', () => {
        const portrait = innerHeight >= innerWidth;
        if (portrait === size.portrait) fit();
        else layout(portrait);
    });
    choose(current);
}

preview(offlineWishData);

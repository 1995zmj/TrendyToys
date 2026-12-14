'use strict';

const element = id => entries.get(id)?.el;
function caption(id,value) {
    const node=entries.get(id)?.caption;
    if (node) node.textContent=value;
}
function navigate(target) {
    modalHistory=[];
    if (target==='album' || target==='pack' || target==='packs') {
        if (playing) show(packs.act(target==='album'?'album':'packs'));
        else {
            $('packState').value=target==='album'?'album':'sealed';
            show('pack');
        }
    } else if (target==='workshop' && playing && !island.guided) {
        origin='workshop';
        island.guided=true;
        show('guide');
    } else show(target);
}
function popDialog() {
    show(modalHistory.pop() || origin);
}
function toast(message) {
    stage.querySelector('.toast')?.remove();
    const node=document.createElement('div');
    node.className='toast';
    node.setAttribute('role','status');
    node.textContent=message;
    stage.append(node);
    setTimeout(()=>node.remove(),1750);
}

function renderIsland() {
    if (page==='orders' || page==='workshop') element(page+'Text')?.classList.add('currentTab');
    if (!playing) return;
    caption('energyValue',island.energy+'/'+island.max);
    caption('balance',String(island.coins));
    switch (page) {
        case 'workshop':
            island.board.forEach((name,i)=>{
                const art=element('item'+i);
                art.style.display=name?'grid':'none';
                if (name) setIcon(art,name);
                element('cell'+i).dataset.slot=i;
                element('cell'+i).classList.toggle('chosen',i===island.selected);
            });
            break;
        case 'orders':
            island.orders.forEach(({icon},i)=>{
                const have=island.board.includes(icon);
                const done=island.done.has(i);
                caption('owned'+i,done?'✓':have?'1/1':'0/1');
                element('owned'+i).style.color=done||have?'#218065':'#bd5b30';
                caption('submit'+i,done?'已交付':have?'交付':'去合成');
                element('ticket'+i).classList.toggle('complete',done);
            });
            if (island.done.size===island.orders.length) {
                caption('submit2','再接单');
                element('submit2').dataset.action='playAgain';
                element('ticket2').classList.remove('complete');
            }
            break;
        case 'home': {
            const i=island.orders.findIndex((o,k)=>!island.done.has(k));
            if (i<0) {
                caption('orderTitle','全部订单已交付');
                for (const id of ['product','count','rewardCoin','reward','rewardPack']) element(id).style.display='none';
                caption('deliver','查看');
            } else {
                const order=island.orders[i], have=island.board.includes(order.icon);
                setIcon(element('customer'),['bunny','chick','bear'][i]);
                setIcon(element('product'),order.icon);
                caption('count',have?'1/1 ✓':'0/1');
                caption('reward',order.coins);
                caption('deliver',have?'交付':'合成');
            }
            if (island.signed) element('daily')?.classList.add('complete');
            if (island.claimed.size===island.goals.length) element('dot').style.display='none';
            break;
        }
        case 'profile':
            [island.points[2],island.points[1],packs.collected+' / 3'].forEach((v,i)=>caption('stat'+i,v));
            break;
        case 'settings':
            island.options.forEach((on,i)=>{
                caption('switch'+i,on?'开启':'关闭');
                element('switch'+i).classList.toggle('off',!on);
            });
            break;
        case 'energy':
            caption('gauge',island.energy+' / '+island.max);
            if (island.refilled) caption('snack','今日已领取');
            else if (island.energy===island.max) caption('snack','体力已满');
            else caption('snack','领取 '+Math.min(10,island.max-island.energy)+' 体力');
            break;
        case 'coins':
            caption('total',island.coins.toLocaleString('zh-CN'));
            break;
        case 'tasks':
            island.points[3]=packs.collected;
            island.points.forEach((value,i)=>{
                const goal=island.goals[i], done=island.claimed.has(i);
                caption('goal'+i,Math.min(value,goal)+' / '+goal);
                if (done || value>=goal) caption('claim'+i,done?'已领取':'领取');
                if (done) element('mission'+i).classList.add('complete');
            });
            break;
        case 'signin':
            if (island.signed) {
                caption('signNow','今日已签到');
                caption('units2','已签到');
                caption('streak','已连续签到  3  天');
            }
            break;
        case 'reward': {
            const reward=island.reward;
            if (!reward) break;
            caption('source',reward.message);
            if (reward.coins) caption('rewardValue0','金币 +'+reward.coins);
            else {
                element('rewardIcon1').style.display=element('rewardValue1').style.display='none';
                setIcon(element('rewardIcon0'),'energy');
                element('rewardIcon0').style.left='233px';
                element('rewardValue0').style.left='217px';
                caption('rewardValue0','体力 +'+reward.amount);
            }
            break;
        }
    }
}

function islandAction(action,el) {
    if (!action) return false;
    const index=Number(el.dataset.id.match(/\d+$/)?.[0] || 0);
    if (Object.hasOwn(catalog.dialogs,action)) {
        if (catalog.dialogs[page]) modalHistory.push(page);
        show(action);
    } else if (['workshop','orders','packs','album'].includes(action)) navigate(action);
    else if (page==='pack' && action!=='home') show(packs.act(action));
    else if (action==='close' || action==='accept') popDialog();
    else if (action==='startCraft') {
        island.guided=true;
        show('workshop');
    } else if (action==='leave') {
        island=new IslandPreview(layout);
        packs=new PackPreview();
        checked=false;
        show('login');
    } else if (action==='toggle') {
        island.options[index]=!island.options[index];
        renderIsland();
    } else if (action==='playAgain') {
        island.done.clear();
        show('orders');
        toast('新订单到了！');
    } else if (action==='produceCotton' || action==='produceYarn') {
        const result=island.produce(action==='produceCotton'?'cotton':'yarn');
        if (typeof result==='number') {
            island.selected=null;
            renderIsland();
            element('item'+result).animate([{scale:.3},{scale:1}],{duration:240});
        } else if (result==='energy') show('energy');
        else toast(result);
    } else if (action==='submit') {
        const id=page==='home'?island.orders.findIndex((o,i)=>!island.done.has(i)):index;
        if (id<0) { show('orders'); return true; }
        const result=island.submit(id);
        if (result==='reward') {
            packs.bonus++;
            show('reward');
        } else if (result==='workshop') navigate(result);
        else toast(result);
    } else if (['claim','sign','refill'].includes(action)) {
        const result=island.receive(action,index);
        if (result==='reward') {
            modalHistory.push(page);
            show('reward');
        } else if (['workshop','orders','packs'].includes(result)) navigate(result);
        else toast(result);
    } else return false;
    return true;
}

// 预览拖动使用单独的浮层，设计器仍能独立调整格子和物品的位置。
let mergeDrag;
function stopDragging() {
    mergeDrag?.ghost?.remove();
    mergeDrag=undefined;
    stage.querySelector('.overSlot')?.classList.remove('overSlot');
}
function beginMerge(e) {
    if (page!=='workshop' || e.button!==0 || mergeDrag) return;
    const slot=e.target.closest('[data-slot]');
    if (!slot) return;
    mergeDrag={from:Number(slot.dataset.slot),x:e.clientX,y:e.clientY,id:e.pointerId};
    stage.setPointerCapture(e.pointerId);
}
function slotAt(e) {
    return document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot]');
}
function moveMerge(e) {
    const d=mergeDrag;
    if (!d || d.id!==e.pointerId || !island.board[d.from]) return;
    if (!d.ghost) {
        if (Math.hypot(e.clientX-d.x,e.clientY-d.y)<6) return;
        d.ghost=element('item'+d.from).cloneNode(false);
        d.ghost.classList.add('dragItem');
        stage.append(d.ghost);
    }
    const rect=stage.getBoundingClientRect();
    d.ghost.style.left=(e.clientX-rect.left)/scale-59+'px';
    d.ghost.style.top=(e.clientY-rect.top)/scale-59+'px';
    stage.querySelector('.overSlot')?.classList.remove('overSlot');
    slotAt(e)?.classList.add('overSlot');
}
function endMerge(e) {
    const d=mergeDrag;
    if (!d || d.id!==e.pointerId) return;
    const slot=slotAt(e);
    stopDragging();
    if (!slot) return;
    const to=Number(slot.dataset.slot);
    const from=d.ghost?d.from:island.selected;
    if (from===null || from===to) {
        island.selected=from===to || !island.board[to]?null:to;
        caption('hint',island.selected===null?'拖动或点选两个相同物品进行合成':'已选中，点另一件相同物品进行合成');
    } else {
        const msg=island.move(from,to);
        if (msg) caption('hint',msg);
        island.selected=null;
        element('item'+to).animate([{scale:.65},{scale:1.12},{scale:1}],{duration:230});
    }
    renderIsland();
}

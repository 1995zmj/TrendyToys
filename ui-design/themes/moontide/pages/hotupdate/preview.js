'use strict';

// 这个预览只演示状态切换，不请求版本接口，也不改动存档。
const stage = document.querySelector('#stage');
const state = document.querySelector('#state');
const params = new URLSearchParams(location.search);
const textures = {
    'shore-tall':'art/portrait.png', 'shore-wide':'art/landscape.png',
    shade:'slices/overlay/shade.png', veil:'slices/overlay/veil.png',
    logotype:'slices/decoration/brand.png', spark:'slices/decoration/spark.png',
    flourish:'slices/decoration/flourish.png', rail:'slices/controls/rail.png', stream:'slices/controls/stream.png',
    enter:'../../shared/buttons/nine-enter.png', arrows:'../../shared/decorations/decoration-arrows.png',
};
state.value = params.get('state') || 'download';
if (!state.value) state.value = 'download';
document.querySelector('aside').hidden = params.has('clean');
const progress = () => ({check:0, local:0, ready:1}[state.value] ?? .68);
let ratio = progress(), frame, nextPage;
function draw() {
    const portrait = innerHeight >= innerWidth, layout = updateLayout(portrait);
    const {width,height,layers,groups,states} = layout;
    const scale = Math.min(innerWidth / width, innerHeight / height);
    const w = innerWidth / scale, h = innerHeight / scale;
    const dx = (w-width)/2, dy = (h-height)/2;
    const current = {check:'download', local:'download', ready:'download', upgrade:'retry'}[state.value] || state.value;
    const status = {check:'正在检查更新…', local:'正在加载游戏资源…', ready:'正在进入游戏…'};
    const upgrade = state.value === 'upgrade';
    stage.style.transform = 'scale(' + scale + ') translate(' + -width/2 + 'px,' + -height/2 + 'px)';
    stage.replaceChildren();
    function place(el, item) {
        const id = item.id.split('.')[0];
        let {x,y,width:sw,height:sh} = item;
        if (['Background','shade','promptShade'].includes(item.id)) {
            x = -dx; y = -dy; sw = w; sh = h;
            if (id === 'Background') el.style.objectFit = 'cover';
        } else if (id === 'Background') {
            const cover = Math.max(w/width, h/height);
            x = width/2 + (x-width/2)*cover;
            y = height/2 + (y-height/2)*cover;
            sw *= cover;
            sh *= cover;
        } else if (id === 'version') { x -= dx; y -= dy; }
        else if (id === 'downloadCard') { y += dy; }
        else if (portrait) y += id === 'brand' ? -dy : dy;
        else x += 2 * dx * (456 / width - .5);
        Object.assign(el.style,{ left:x+'px',top:y+'px',width:sw+'px',height:sh+'px' });
        el.dataset.layer = item.id;
        stage.appendChild(el);
    }
    for (const layer of layers) {
        const root = layer.id.split('.')[0];
        if (Object.values(states).flat().includes(root) && !states[current].includes(root)) continue;
        const el = document.createElement(layer.asset === 'enter' ? 'div' : layer.asset ? 'img' : 'span');
        if (layer.asset === 'enter') {
            // 用共享底图中心取色，避免缩放时出现 CSS 九宫格拼接缝。正式组装按清单切边。
            el.style.background = 'url("' + textures.enter + '") center / 350% 350% no-repeat';
            el.style.borderRadius = '10px';
        } else if (layer.asset) {
            el.src = textures[layer.asset]; el.alt = '';
            Object.assign(el.style, layer.style);
        } else {
            el.textContent = layer.text;
            Object.assign(el.style,layer.style);
            if (layer.id === 'downloadCard.status') el.textContent = status[state.value] || layer.text;
            if (layer.id === 'downloadCard.hint' && state.value !== 'download') el.textContent = '';
            if (upgrade && layer.id === 'retryCard.title') el.textContent = '更新客户端';
            if (upgrade && layer.id === 'retryCard.retryDesc') el.textContent = '当前版本过低，请更新游戏后重试';
            if (upgrade && layer.id === 'retryCard.retryBtn.Text') el.textContent = '重新检查';
        }
        place(el,layer);
    }
    for (const rect of groups.filter(item => item.id.endsWith('Btn') && states[current].includes(item.id.split('.')[0]))) {
        const button = document.createElement('button');
        button.setAttribute('aria-label',current === 'confirm' ? '立即更新' : upgrade ? '重新检查' : '重新加载');
        button.onclick = playback;
        place(button,rect);
    }
    setProgress(ratio);
    if (state.value === 'local' || state.value === 'check') {
        const pin = stage.querySelector('[data-layer="downloadCard.barBg.progressPin"]');
        const distance = stage.querySelector('[data-layer="downloadCard.barBg"]').style.width;
        stage.querySelector('[data-layer="downloadCard.percent"]').textContent = '';
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
            pin.animate([{translate:'0px'}, {translate:distance}],
                {duration:1750, direction:'alternate', easing:'ease-in-out', iterations:Infinity});
    }
}
function setProgress(value) {
    ratio = value;
    const layer = key => stage.querySelector('[data-layer="downloadCard.' + key + '"]');
    if (!layer('barBg')) return;
    const left = parseFloat(layer('barBg').style.left), filled = parseFloat(layer('barBg').style.width)*ratio;
    layer('barBg.barFill').style.width = filled+'px';
    layer('barBg.progressPin').style.left = (left+filled-34)+'px';
    layer('percent').textContent = (ratio === 1 ? 100 : Math.min(99, Math.round(100*ratio)))+'%';
    if (state.value === 'download')
        layer('status').textContent = ratio < .75 ? '正在加载界面资源…' : '正在加载游戏音效…';
}
function playback() {
    state.value = 'download';
    ratio = 0;
    draw();
    const start = performance.now();
    function tick(now) {
        setProgress(Math.min(1, (now-start)/4000));
        if (ratio < 1) frame = requestAnimationFrame(tick);
        else {
            state.value = 'ready';
            draw();
            nextPage = setTimeout(() => location.assign('../login/index.html'), 650);
        }
    }
    frame = requestAnimationFrame(tick);
}
state.onchange = () => {
    cancelAnimationFrame(frame);
    clearTimeout(nextPage);
    ratio = progress();
    draw();
};
window.addEventListener('resize', draw);
draw();

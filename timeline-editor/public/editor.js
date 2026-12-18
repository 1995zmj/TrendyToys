import { sceneId, query, validateTimeline, keyIndex, valuesAt, timelineFrame, sampleScene, clips, limits } from './scene.js';
import { createPreview } from './preview.js';

const $ = id => document.getElementById(id);
const cameras = {
    landscape: ['横屏镜头', '#ffc26f', '中心 X', '中心 Y', '取景宽度'],
    portrait: ['竖屏镜头', '#ffc26f', '中心 X', '中心 Y', '取景宽度'],
};
const tracks = sceneId === 'char000708' ? {
    actor: ['夜澜动作', '#63ccbb'],
    ...cameras,
    room: ['月夜背景', '#a5a1f4', '枕边占比 %', '水平位移 %', '垂直位移 %', '缩放 %'],
    rose: ['前景蔷薇', '#f299be', '水平位置 %', '垂直位置 %', '尺寸 %', '旋转角度', '不透明度 %'],
    petals: ['花瓣飘落', '#f299be', '风偏 %', '轨迹进度', '不透明度 %'],
    light: ['月光', '#95cafa', '水平位置 %', '垂直位置 %', '亮度 %'],
    sparkles: ['微光', '#95cafa', '不透明度 %', '大小'],
    veil: ['转场柔光', '#d1b1ff', '不透明度 %'],
} : {
    captain: ['舰长动作', '#63ccbb'],
    funnel: ['浮游炮', '#66c2e6'],
    ...cameras,
    clouds: ['云层视差', '#a5a1f4', '水平偏移 %', '景深位移 %'],
    ship: ['舰体与炮管', '#a5a1f4', '水平偏移 %', '垂直偏移 %', '后坐力 %'],
    flyby: ['掠过编队', '#a5a1f4', '中心 X %', '中心 Y %', '尺寸 %', '不透明度 %'],
    light: ['蓄力辉光', '#f299be', '光心 X', '光心 Y', '强度 %', '喷射 %'],
    mist: ['前景雾', '#f299be', '不透明度 %'],
    flash: ['镜头闪白', '#f299be', '不透明度 %'],
    particles: ['光尘', '#f299be', '不透明度 %', '半径倍数'],
};
const curves = {
    linear: ['线性', 'M0 50 L100 0'], smooth: ['缓入缓出', 'M0 50 C33.33 50 66.67 0 100 0'],
    in: ['缓入', 'M0 50 Q50 50 100 0'], out: ['缓出', 'M0 50 Q50 0 100 0'],
    hold: ['保持', 'M0 50 H100 V0'],
};
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = v => Math.round(v * 100) / 100;
const pad = n => String(n).padStart(2, '0');
const plot = $('plot'), lanes = $('lanes'), canvas = $('preview');
const undo = [], redo = [];
let data, saved, tag, renderer, playing = false, saving = false, portrait = false;
let exporting = false, exported;
let frame = 0, track = 'landscape', animation;
const keys = () => data.tracks[track];
const index = () => keyIndex(keys(), frame);
const exact = () => keys()[index()].frame === frame;
const at = f => (100 * f / data.duration) + '%';
const toFrame = e => {
    const rect = plot.getBoundingClientRect();
    return clamp(Math.round((e.clientX - rect.left) / rect.width * data.duration), 0, data.duration - 1);
};
const snapshot = () => ({ json: JSON.stringify(data), track, frame, portrait });
const changed = () => saved !== JSON.stringify(data);

function bindScene() {
    const choice = $('scene'), dialog = $('switchScene');
    choice.value = sceneId;
    if (!choice.value || new URLSearchParams(query).get('scene') !== sceneId) {
        choice.selectedIndex = -1;
        choice.onchange = () => location.assign('/?scene=' + choice.value);
        throw Error('无法读取场景，请重新选择场景或刷新页面。');
    }
    const title = choice.selectedOptions[0].text;
    document.title = title + ' | 场景时间轴';
    $('sceneId').textContent = sceneId;
    $('avatar').src = $('icon').href = '/art/avatar.png' + query;
    document.body.style.setProperty('--tracks', Object.keys(tracks).length);

    let discard = false;
    choice.onchange = () => {
        const target = choice.selectedOptions[0];
        choice.value = sceneId;
        if (target.value === sceneId || saving || exporting) return;
        stop();
        const navigate = () => location.assign('/?scene=' + target.value);
        if (!saved || !changed()) return navigate();
        $('switchPrompt').textContent = '「' + title + '」有未保存的更改。即将切换到「' + target.text + '」。';
        dialog.onsubmit = async ({ submitter }) => {
            if (submitter.value === 'save') {
                if (!await save() || changed()) return;
            } else if (submitter.value === 'discard') discard = true;
            else return;
            navigate();
        };
        dialog.showModal();
    };
    window.addEventListener('beforeunload', e => {
        if (!discard && saved && changed()) { e.preventDefault(); e.returnValue = true; }
    });
    window.addEventListener('pageshow', () => { discard = false; choice.value = sceneId; });
}

function status(text, tone = '') {
    $('state').textContent = text;
    $('state').title = text;
    $('state').dataset.tone = tone;
}
function dirty() {
    const modified = changed();
    $('undo').disabled = !undo.length;
    $('redo').disabled = !redo.length;
    $('scene').disabled = saving || exporting;
    $('save').disabled = !modified || saving || exporting;
    $('export').disabled = modified || saving || exporting;
    $('export').title = modified ? '请先保存时间轴' : '将已保存的 JSON 写入客户端';
    if (exporting) status('正在导出…');
    else if (saving) status('保存中…');
    else if (modified) status('有未保存的更改', 'dirty');
    else if (exported?.tag === tag) {
        status('已导出到客户端', 'exported');
        $('state').title = exported.files.join('\n');
    }
    else status('已保存');
}
function commit(before) {
    if (before.json !== JSON.stringify(data)) {
        undo.push(before);
        if (undo.length > 100) undo.shift();
        redo.length = 0;
    }
    refresh();
}
function restore(from, to) {
    if (!from.length) return;
    stop();
    to.push(snapshot());
    const item = from.pop();
    data = JSON.parse(item.json);
    ({ frame, track, portrait } = item);
    refresh();
}
async function save() {
    if (saving || $('save').disabled) return;
    const body = JSON.stringify(data);
    saving = true;
    dirty();
    try {
        validateTimeline(data);
        const response = await fetch('/api/timeline' + query, {
            method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': tag }, body,
        });
        if (!response.ok) throw Error((await response.json()).error);
        tag = response.headers.get('etag');
        saved = body;
        saving = false;
        dirty();
        return true;
    } catch (error) {
        saving = false;
        dirty();
        status(error.message, 'error');
    }
}

async function exportToClient() {
    if ($('export').disabled || changed()) return;
    exporting = true;
    exported = undefined;
    dirty();
    try {
        const response = await fetch('/api/export' + query, { method: 'POST', headers: { 'If-Match': tag } });
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        exported = { tag: response.headers.get('etag'), files: result.files };
        exporting = false;
        dirty();
    } catch (error) {
        exporting = false;
        dirty();
        status(error.message, 'error');
    }
}

function buildRows() {
    const step = plot.clientWidth / data.duration;
    const major = [5, 10, 15, 30, 60, 120, 300, 600].find(v => v * step >= 54) || 1200;
    plot.style.setProperty('--tick', at(major));
    let ruler = '';
    for (let i = 0; i < data.duration; i += major / 5) {
        const minor = i % major !== 0;
        const legend = minor || (data.duration - i) * step < 18 ? '' : i;
        ruler += '<span class="tick ' + (minor ? 'minor' : '') + '" style="left:' + at(i) + '">' + legend + '</span>';
    }
    let labels = '<div class="ruler">轨道　/　' + data.fps + ' FPS</div>';
    let rows = '<div class="ruler">' + ruler + '</div><div class="loop-zone" style="left:' + at(data.loopStart) + '"></div>';
    let count = 0;
    for (const [id, [label, color]] of Object.entries(tracks)) {
        const list = data.tracks[id];
        const attrs = ' data-id="' + id + '" style="--track:' + color + '"';
        const active = id === track ? ' active' : '';
        labels += '<div class="track' + active + '"' + attrs + '>' + label + '<span>' + list.length + '</span></div>';
        rows += '<div class="lane' + active + '"' + attrs + '>';
        list.forEach((key, i) => {
            const left = 'left:' + at(key.frame);
            const end = list[i + 1]?.frame ?? data.duration;
            if (clips[id] && key.clip) rows += '<span class="clip" style="' + left + ';width:' + at(end - key.frame) + '">' + key.clip + '</span>';
            const selected = track === id && key.frame === frame;
            rows += '<span class="key' + (selected ? ' selected' : '') + '" data-key="' + i + '" style="' + left +
                '" title="' + label + ' · 第 ' + key.frame + ' 帧"></span>';
        });
        count += list.length;
        rows += '</div>';
    }
    $('labels').innerHTML = labels;
    plot.innerHTML = rows + '<div id="head"></div>';
    $('meta').textContent = count + ' 个关键帧　·　' + data.duration + ' 帧　·　从第 ' + data.loopStart + ' 帧循环';
    $('head').style.left = at(frame);
}

function inspector() {
    const [name, color, ...fields] = tracks[track];
    const list = keys(), i = index(), key = list[i], hit = exact();
    const low = i ? list[i - 1].frame + 1 : 0;
    const high = i ? (list[i + 1]?.frame ?? data.duration) - 1 : 0;
    const prev = hit ? i - 1 : i;
    $('channel').textContent = name;
    document.querySelector('aside').style.setProperty('--track', color);
    $('add').disabled = hit;
    $('delete').disabled = !hit || !frame;
    const root = $('inspector');
    const label = hit ? '关键帧  ' + (i + 1) + ' / ' + list.length : '第 ' + frame + ' 帧 · 采样值';
    root.innerHTML = '<div class="key-nav"><b>' + label + '</b><span class="spacer"></span>' +
        '<button id="preKey" title="上一关键帧">‹ ◆</button><button id="nextKey" title="下一关键帧">◆ ›</button></div>';
    $('preKey').disabled = prev < 0;
    $('nextKey').disabled = !list[i + 1];
    $('preKey').onclick = () => jump(list[prev].frame);
    $('nextKey').onclick = () => jump(list[i + 1].frame);
    function field(title, value, change, options) {
        const row = document.createElement('label');
        row.textContent = title;
        const el = document.createElement(Array.isArray(options) ? 'input' : 'select');
        if (Array.isArray(options)) {
            const [min, max, step] = options;
            Object.assign(el, { type: 'number', min, max, step, disabled: min === max });
        } else {
            for (const [id, text] of Object.entries(options)) el.add(new Option(text, id));
        }
        el.value = value;
        el.onchange = () => {
            const before = snapshot();
            if (el.type === 'number') {
                if (!Number.isFinite(el.valueAsNumber)) { el.value = value; return; }
                change(clamp(el.valueAsNumber, Number(el.min), Number(el.max)));
            } else change(el.value);
            commit(before);
        };
        row.append(el);
        root.append(row);
    }
    if (hit) field('帧号', frame, v => { frame = key.frame = Math.round(v); }, [low, high, 1]);
    if (clips[track]) {
        field('Spine 动作', key.clip, v => { ensureKey().clip = v; },
            Object.fromEntries(clips[track].map(id => [id, id || '隐藏'])));
        if (key.clip) field('播放方式', key.fit ? 'fit' : 'normal', v => { ensureKey().fit = v === 'fit'; },
            { normal: '原速 · 末帧保持', fit: '适配区间时长' });
    } else {
        const values = valuesAt(data, track, frame);
        fields.forEach((title, j) => {
            const [min, max] = limits[track][j];
            field(title, round(values[j]), v => { ensureKey().values[j] = round(v); },
                [min, max, max - min <= 20 ? .01 : .1]);
        });
        field('过渡曲线', key.ease, v => { ensureKey().ease = v; },
            Object.fromEntries(Object.entries(curves).map(([id, [name]]) => [id, name])));
        root.insertAdjacentHTML('beforeend', '<svg class="curve" viewBox="-3 -5 106 60" preserveAspectRatio="none"><path d="' +
            curves[key.ease][1] + '" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>');
    }
    const info = hit ? (list[i + 1] ? '下一关键帧在第 ' + list[i + 1].frame + ' 帧' : '本轨最后一个关键帧') :
        '修改属性将在当前位置插入关键帧。';
    root.insertAdjacentHTML('beforeend', '<p>' + info + '</p>');
}

function paint() {
    renderer.draw(data, frame, portrait);
    $('head').style.left = at(frame);
    $('frame').value = frame;
    $('time').textContent = pad(Math.floor(frame / data.fps / 60)) + ':' + pad(Math.floor(frame / data.fps) % 60) + ':' + pad(frame % data.fps);
}
function refresh() {
    $('wide').setAttribute('aria-pressed', !portrait);
    $('tall').setAttribute('aria-pressed', portrait);
    buildRows();
    inspector();
    paint();
    dirty();
}
function stop() {
    if (!playing) return;
    playing = false;
    cancelAnimationFrame(animation);
    $('play').textContent = '▶';
    $('inspector').inert = false;
    refresh();
}
function jump(f, reveal = true) {
    stop();
    frame = clamp(Math.round(f), 0, data.duration - 1);
    refresh();
    if (reveal) revealFrame();
}
function revealFrame() {
    const x = $('head').getBoundingClientRect().left;
    const start = plot.offsetLeft;
    if (x < start || x > lanes.clientWidth - 14) lanes.scrollLeft += x - lanes.clientWidth * .55;
}
function play() {
    if (playing) return stop();
    if (frame === data.duration - 1) frame = 0;
    playing = true;
    $('play').textContent = 'Ⅱ';
    $('inspector').inert = true;
    $('add').disabled = $('delete').disabled = true;
    plot.querySelector('.selected')?.classList.remove('selected');
    let last = performance.now(), cursor = frame;
    function tick(now) {
        if (!playing) return;
        cursor += Math.max(0, now - last) / 1000 * data.fps * Number($('speed').value);
        last = now;
        if (cursor >= data.duration) {
            if ($('repeat').value === 'once') return jump(data.duration - 1);
            cursor = $('repeat').value === 'scene' ? timelineFrame(data, cursor) : cursor % data.duration;
        }
        if (frame !== Math.floor(cursor)) {
            frame = Math.floor(cursor);
            paint();
            revealFrame();
        }
        animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
}
function select(id) {
    if (!id) return;
    track = id;
    if (id === 'portrait' || id === 'landscape') portrait = id === 'portrait';
}
function ensureKey() {
    const list = keys(), i = index();
    if (exact()) return list[i];
    const key = { ...list[i], frame };
    if (key.values) key.values = valuesAt(data, track, frame).map(round);
    list.splice(i + 1, 0, key);
    return key;
}
function add() {
    stop();
    const before = snapshot();
    ensureKey();
    commit(before);
}
function remove() {
    stop();
    if (!exact() || !frame) return;
    const before = snapshot();
    keys().splice(index(), 1);
    commit(before);
}
function drag(event, move, end) {
    event.preventDefault();
    const area = event.currentTarget;
    area.setPointerCapture(event.pointerId);
    const finish = () => {
        area.onpointermove = area.onlostpointercapture = null;
        end();
    };
    area.onpointermove = move;
    area.onlostpointercapture = finish;
}
function bind() {
    // 拖拽会阻止浏览器默认的焦点切换。先提交输入，避免拖动后快捷键仍写入数字框。
    for (const area of [plot, canvas]) area.addEventListener('pointerdown', () => {
        if (document.activeElement.matches('input,select')) document.activeElement.blur();
    }, true);
    $('labels').onclick = e => { stop(); select(e.target.closest('.track')?.dataset.id); refresh(); };
    let previousTap;
    plot.onpointerdown = event => {
        if (event.button !== 0) return;
        const row = event.target.closest('.lane'), diamond = event.target.closest('.key');
        stop();
        select(row?.dataset.id);
        if (!diamond) {
            // 选中轨道会重画整行，原生 dblclick 的目标节点可能已经被替换。
            const tap = row && { track, x: event.clientX, time: event.timeStamp };
            const double = tap && previousTap && previousTap.track === track &&
                tap.time - previousTap.time < 420 && Math.abs(previousTap.x - tap.x) <= 4;
            previousTap = double ? null : tap;
            jump(toFrame(event), false);
            if (double) return add();
            drag(event, e => {
                if (Math.abs(e.clientX - event.clientX) > 4) previousTap = null;
                frame = toFrame(e);
                paint();
            }, refresh);
            return;
        }
        previousTap = null;
        const list = keys(), i = Number(diamond.dataset.key);
        frame = list[i].frame;
        refresh();
        if (!i) return;
        const before = snapshot();
        drag(event, e => {
            frame = list[i].frame = clamp(toFrame(e), list[i - 1].frame + 1, (list[i + 1]?.frame ?? data.duration) - 1);
            buildRows();
            paint();
        }, () => commit(before));
    };
    canvas.onpointerdown = event => {
        if (event.button !== 0) return;
        stop();
        select(portrait ? 'portrait' : 'landscape');
        const [x, y] = valuesAt(data, track, frame);
        const rect = canvas.getBoundingClientRect();
        const scale = sampleScene(data, frame, canvas.width, canvas.height).camera.scale * rect.width / canvas.width;
        const before = snapshot();
        drag(event, e => {
            const key = ensureKey();
            key.values[0] = round(clamp(x - (e.clientX - event.clientX) / scale, ...limits[track][0]));
            key.values[1] = round(clamp(y + (e.clientY - event.clientY) / scale, ...limits[track][1]));
            paint();
            inspector();
        }, () => commit(before));
    };
    $('frame').max = data.duration - 1;
    $('frame').onchange = () => jump(Number($('frame').value));
    $('home').onclick = () => jump(0);
    $('loopStart').onclick = () => jump(data.loopStart);
    $('prev').onclick = () => jump(frame - 1);
    $('next').onclick = () => jump(frame + 1);
    $('play').onclick = play;
    $('play').disabled = false;
    $('save').onclick = save;
    $('export').onclick = exportToClient;
    $('add').onclick = add;
    $('delete').onclick = remove;
    $('undo').onclick = () => restore(undo, redo);
    $('redo').onclick = () => restore(redo, undo);
    $('capture').onclick = () => {
        const a = document.createElement('a');
        a.download = sceneId + '-' + (portrait ? 'portrait' : 'landscape') + '-' + frame + '.png';
        a.href = canvas.toDataURL();
        a.click();
    };
    for (const id of ['wide', 'tall']) $(id).onclick = () => {
        stop(); select(id === 'wide' ? 'landscape' : 'portrait'); refresh();
    };
    $('zoom').oninput = () => {
        $('sheet').style.width = Number($('zoom').value) * 100 + '%';
        buildRows();
        revealFrame();
    };
    $('fit').onclick = () => { $('zoom').value = 1; $('zoom').oninput(); };
    window.addEventListener('resize', buildRows);
    document.addEventListener('keydown', e => {
        if ($('switchScene').open) return;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.code === 'KeyS') { e.preventDefault(); e.target.blur(); save(); return; }
        if (e.key === 'Enter' && e.target.matches('input[type=number]')) {
            e.preventDefault();
            e.target.blur();
            return;
        }
        if (e.target.matches('input,select')) return;
        if (mod && e.code === 'KeyZ') { e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); }
        else if (mod && e.code === 'KeyY') { e.preventDefault(); $('redo').click(); }
        else if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) play(); }
        else if (e.code === 'ArrowLeft') jump(frame - 1);
        else if (e.code === 'ArrowRight') jump(frame + 1);
        else if (e.code === 'Home') jump(0);
        else if (e.code === 'KeyK') add();
        else if (e.code === 'Delete') remove();
    });
}

async function init() {
    bindScene();
    const response = await fetch('/api/timeline' + query);
    if (!response.ok) throw Error('未能读取时间轴');
    data = await response.json();
    validateTimeline(data);
    tag = response.headers.get('etag');
    saved = JSON.stringify(data);
    renderer = await createPreview(canvas);
    $('loading').hidden = true;
    bind();
    refresh();
    window.addEventListener('pagehide', e => { if (!e.persisted) renderer.dispose(); });
}
init().catch(error => {
    console.error(error);
    $('loading').hidden = false;
    $('loading').textContent = error.message;
    status('加载失败', 'error');
});

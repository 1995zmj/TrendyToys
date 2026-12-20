'use strict';

// 把布局内嵌在预览页，直接双击也能读取同目录下的 PNG。
module.exports = function rebuild({ images, pages }, drawNineSlice, name) {
  const title = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const assets = images.map(({ id, file, padding, nineSlice }) => ({ id, file, padding, nineSlice }));
  const layout = JSON.stringify({ assets, pages }).replaceAll('<', '\\u003c');
  const directions = Object.entries({ portrait: '竖屏', landscape: '横屏' });
  if (pages.portrait?.states) directions.reverse(); // 热更新保持横屏优先。
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · 切图组装预览</title>
<style>
:root{color-scheme:dark;--ice:#9ee0ff;--gold:#ffe2a4;--line:#2a4261}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;height:100vh;height:100dvh;display:flex;flex-direction:column;background:#061122;color:#edf7ff;font:14px/1.5 "Microsoft YaHei","PingFang SC",sans-serif}
header,nav,fieldset,label{display:flex;align-items:center;gap:10px}
header{justify-content:space-between;flex-wrap:wrap;padding:12px clamp(14px,3vw,42px);background:#0d1e35;border-bottom:1px solid var(--line)}
a,button{color:inherit;font:inherit;text-decoration:none}
a:hover,button:hover{color:var(--ice)}
button,label,input{cursor:pointer}
:focus-visible{outline:2px solid var(--gold);outline-offset:3px}
h1{margin:0;font-size:16px;color:var(--gold)}
h1:before{content:"";margin-right:12px;border-left:1px solid var(--line)}
fieldset{margin:0;padding:0;border:0;gap:6px}
button{background:none;border:1px solid transparent;padding:6px 14px;border-radius:6px}
button[aria-pressed=true]{background:#153451;color:var(--ice);border-color:#325a7c}
output{margin-left:6px;font:14px Consolas,monospace;color:#a4b7ce;min-width:100px}
label{gap:6px;padding:6px}
input{margin:0;width:16px;height:16px;accent-color:var(--ice)}
label:has(:disabled){opacity:.5}
main{flex:1;min-height:0;position:relative;overflow:hidden;margin:16px}
header[hidden]+main{margin:0}
#stage{position:absolute;left:50%;top:50%;overflow:hidden;isolation:isolate;color:white;white-space:pre}
#stage>*{position:absolute;display:block}
#stage.no-art{background:repeating-conic-gradient(#22334a 0 25%,#1c2a40 0 50%) 0 0/28px 28px}
#stage.no-art>:first-child,#stage.no-art>[data-layer^="Background."],#stage.no-ui>:not(:first-child),#stage.no-text>span{display:none}
#error{position:absolute;inset:0;display:grid;place-items:center;color:var(--gold);background:#061122eb}
@media(max-width:600px){
  header{gap:4px;padding:6px 12px;font-size:13px}h1{font-size:14px}
  fieldset{gap:3px}button,label{padding:5px 8px}main{margin:8px}
}
</style>
</head>
<body>
<header>
  <nav><a href="index.html">‹ 切图一览</a><h1>${title} · 组装预览</h1></nav>
  ${pages.portrait?.states ? '<select id="state" aria-label="热更新状态"><option value="download">下载中</option><option value="confirm">更新确认</option><option value="retry">更新提示</option></select>' : ''}
  <fieldset aria-label="画布方向">
    ${directions.map(([key, label]) => `<button data-page="${key}">${label}</button>`).join('\n    ')}
    <output aria-label="设计尺寸"></output>
  </fieldset>
  <fieldset aria-label="显示图层">
    <label><input type="checkbox" id="art" checked>底图</label>
    <label><input type="checkbox" id="ui" checked>界面 UI</label>
    <label><input type="checkbox" id="text" checked>文字</label>
  </fieldset>
</header>
<main>
  <div id="stage" aria-label="界面组装效果"></div>
  <div id="error" role="alert" hidden></div>
</main>
<script>
'use strict';
const { assets, pages } = ${layout};
const drawGrid = ${drawNineSlice.toString()};
const images = new Map(assets.map(item => [item.id, item]));
const params = new URLSearchParams(location.search);
document.querySelector('header').hidden = params.get('bare') === '1';
const stage = document.querySelector('#stage');
const error = document.querySelector('#error');
const directions = document.querySelectorAll('[data-page]');
const state = document.querySelector('#state');
if (state && Object.hasOwn(pages.portrait.states, params.get('state'))) state.value = params.get('state');
const toggles = document.querySelectorAll('input');
function showLayers() {
  for (const input of toggles) stage.classList.toggle('no-' + input.id, !input.checked);
  document.querySelector('#text').disabled = !document.querySelector('#ui').checked;
}
toggles.forEach(input => input.onchange = showLayers);
showLayers();

// 每张切图按设计尺寸定位。整页只缩放一次，保留图层之间的小数坐标。
function fit() {
  const viewport = stage.parentElement;
  const zoom = Math.min(viewport.clientWidth / stage.offsetWidth, viewport.clientHeight / stage.offsetHeight);
  stage.style.transform = 'translate(-50%,-50%) scale(' + zoom + ')';
}
new ResizeObserver(fit).observe(stage.parentElement);

async function addLayer(layer) {
  const item = images.get(layer.asset);
  const grid = item?.nineSlice;
  const pad = grid ? item.padding : 0;
  const el = document.createElement(grid ? 'canvas' : item ? 'img' : 'span');
  el.dataset.layer = layer.id;
  Object.assign(el.style, {
    left: layer.x - pad + 'px', top: layer.y - pad + 'px',
    width: layer.width + pad * 2 + 'px', height: layer.height + pad * 2 + 'px',
  }, layer.style);
  stage.append(el);
  if (!item) {
    if (layer.asset) throw new Error('缺少切图 ' + layer.asset);
    el.textContent = layer.text;
    return;
  }
  const png = grid ? new Image() : el;
  png.alt = '';
  png.src = item.file;
  try {
    await png.decode();
    if (grid) {
      el.width = Math.round(layer.width) + pad * 2;
      el.height = Math.round(layer.height) + pad * 2;
      drawGrid(el, png, grid);
    }
  } catch (reason) {
    throw new Error(item.file + ' 加载失败，' + reason.message);
  }
}

let version = 0;
async function render(page) {
  const current = ++version;
  document.documentElement.dataset.ready = 'false';
  const { width, height, layers, states } = pages[page];
  if (state) state.onchange = () => render(page);
  directions.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.page === page)));
  document.querySelector('output').textContent = width + ' × ' + height;
  error.hidden = true;
  stage.style.width = width + 'px';
  stage.style.height = height + 'px';
  stage.replaceChildren();
  fit();
  try {
    const visible = states ? layers.filter(layer => {
      const name = layer.id.split('.')[0];
      return !Object.values(states).flat().includes(name) || states[state.value].includes(name);
    }) : layers;
    await Promise.all(visible.map(addLayer));
    await document.fonts.ready;
    if (current === version) document.documentElement.dataset.ready = 'true';
  } catch (reason) {
    if (current !== version) return;
    error.textContent = reason.message;
    error.hidden = false;
  }
}
directions.forEach(button => button.onclick = () => render(button.dataset.page));
const requested = params.get('page');
render(requested === 'portrait' || requested === 'landscape' ? requested : directions[0].dataset.page);
</script>
</body>
</html>
`;
};

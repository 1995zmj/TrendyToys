// 生成静态目录，双击 index.html 时无需请求本地 JSON。
module.exports = function gallery({ images }, drawNineSlice, title) {
  const groups = { icons: '图标', controls: '控件', decoration: '装饰', art: '插画', overlay: '遮罩', dialog: '弹窗' };
  const pages = { landscape: '横屏', portrait: '竖屏', dialog: '弹窗' };
  const sections = Object.entries(groups).map(([key, name]) => ({
    key, name, items: images.filter(item => item.group === key),
  })).filter(group => group.items.length);
  const esc = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

  function preview({ id, name, padding, nineSlice: grid, uses }) {
    if (!grid) return '';
    const sizes = new Map();
    for (const { width, height, page, layer } of uses) {
      const label = `${width} × ${height} px`;
      if (!sizes.has(label)) sizes.set(label, { width, height, layers: new Set() });
      sizes.get(label).layers.add(`${pages[page]} / ${layer}`);
    }
    const axis = grid.axis === 'x' ? '横向' : '双向';
    return `<button class="preview" type="button">九宫格 · ${axis} <span>↗</span></button>
      <dialog aria-labelledby="title-${esc(id)}" data-grid="${esc(JSON.stringify(grid))}">
        <header><h2 id="title-${esc(id)}">${esc(name)} · ${axis}平铺</h2>
          <form method="dialog"><button>关闭</button></form>
        </header>
        <div class="samples">
          <p>切线距 PNG 外沿的距离为上 ${grid.top}、右 ${grid.right}、下 ${grid.bottom}、左 ${grid.left} px。下方标注的设计尺寸不含四周各 ${padding} px 留白。</p>
          ${Array.from(sizes, ([label, { width, height, layers }]) => `
            <figure>
              <figcaption><b>${label}</b> ${esc([...layers].join('　·　'))}</figcaption>
              <div class="board"><canvas width="${Math.round(width) + 2 * padding}" height="${Math.round(height) + 2 * padding}"></canvas></div>
            </figure>`).join('')}
        </div>
      </dialog>`;
  }

  function card(item) {
    const name = esc(item.name), file = esc(item.file);
    return `<article>
      <a class="board" href="${file}" target="_blank" rel="noopener" title="查看原图">
        <img src="${file}" alt="${name}">
      </a>
      <div class="info">
        <div class="row"><b>${name}</b><a href="${file}" download aria-label="下载${name}" title="下载 PNG">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <path d="M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5"/>
          </svg>
        </a></div>
        <code>${file}</code>
        <small>${item.component ? esc(item.component) : item.shared ? '主题共享' : '页面专属'} · ${item.width} × ${item.height} px</small>
        ${preview(item)}
      </div>
    </article>`;
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · 切图一览</title>
<style>
:root{color-scheme:dark;--gold:#ffe2a4;--ice:#9ee0ff;--muted:#a4b7ce;--line:#2a4261;--surface:#0d1e35}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:auto;padding:34px clamp(14px,4vw,58px) 80px;max-width:1540px;color:#edf7ff;background:radial-gradient(ellipse 80% 450px at 27% 0,#163052,transparent),#061122;font:14px/1.55 "Microsoft YaHei","PingFang SC",sans-serif}
header,.row,nav,.tools,.filters,h2{display:flex;align-items:center;gap:12px}
header,.row,.tools{justify-content:space-between}
header,.tools,.filters{flex-wrap:wrap}
h1,h2,figure,p{margin:0}
h1{font:700 clamp(23px,3vw,32px)/1.4 "Noto Serif SC",SimSun,serif;letter-spacing:.06em}
h1 span{color:var(--gold)}
p,small,figcaption{color:var(--muted);font-size:13px}
header p{margin-top:6px}
a,button,input{color:inherit;text-decoration:none;font:inherit}
button,nav a,input{padding:8px 14px;border-radius:6px;background:var(--surface);border:1px solid var(--line)}
button{cursor:pointer}
button:hover,nav a:hover,article:hover{border-color:#6dbadc}
button:hover,a:hover,.preview,output{color:var(--ice)}
:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
nav a:first-child{background:#a8e4ff;color:#0a2543;font-weight:700}
.tools{position:sticky;top:0;z-index:1;margin-top:22px;padding:12px 0;background:#071527f5;border-block:1px solid var(--line);box-shadow:0 0 0 1px #071527}
.filters{gap:5px}
.filters button{background:none;border-color:transparent;padding:6px 12px}
.filters [aria-pressed=true]{color:var(--ice);border-color:#325a7c;background:#153451}
.tools .row{gap:8px}
input{width:216px;min-width:0;background:#081427}
input::placeholder{color:var(--muted)}
#contrast{display:flex;gap:8px;align-items:center;white-space:nowrap}
#contrast:before{content:"";width:14px;height:14px;background:linear-gradient(135deg,#e5f1ff 50%,#15233a 50%);border:1px solid var(--muted);border-radius:50%}
h2{font-size:19px;letter-spacing:.03em}
section h2{margin:28px 0 14px}
section h2:before{content:"✦";color:var(--gold);font-size:16px}
section h2:after{content:"";height:1px;flex:1;background:linear-gradient(90deg,var(--line),transparent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,192px),1fr));gap:14px}
article{overflow:hidden;border:1px solid var(--line);background:var(--surface);border-radius:9px;overflow-wrap:anywhere}
.board{background:repeating-conic-gradient(#22334a 0 25%,#1c2a40 0 50%) 0 0/20px 20px;display:block}
.light .board{background-image:repeating-conic-gradient(#cad5e3 0 25%,#edf2f8 0 50%)}
img{display:block;width:100%;height:134px;object-fit:scale-down;padding:12px}
.info{padding:10px 14px 14px}
.info a{display:grid;place-items:center;color:var(--ice);padding:6px;margin-right:-6px}
code{display:block;font:12px/1.5 Consolas,monospace;color:var(--muted);margin:2px 0 6px}
small{font-variant-numeric:tabular-nums}
.preview{width:100%;display:flex;justify-content:space-between;padding:6px 10px;margin-top:12px;background:#13314f;font-size:13px}
dialog{width:min(840px,94vw);max-height:90vh;padding:0;border-radius:10px;border:1px solid #436281;background:var(--surface);color:inherit;overflow-wrap:anywhere}
dialog::backdrop{background:#010819c9}
dialog header{position:sticky;top:0;padding:16px 20px;background:var(--surface);border-bottom:1px solid var(--line)}
.samples{padding:20px}
figure{margin-top:20px}
figcaption{margin-bottom:8px}
figcaption b{color:var(--gold);margin-right:12px}
figure .board{overflow:auto}
canvas{display:block;margin:auto}
#empty{text-align:center;margin:60px 0}
@media(max-width:700px){
  body{padding-top:20px}.tools{position:static}.filters button{padding:5px 8px}
  .tools .row{width:100%}input{flex:1;width:auto}
  .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
  .info{padding:6px 10px 10px}img{height:108px}code{font-size:11px}
}
</style>
</head>
<body>
<header>
  <div>
    <h1><span>${esc(title)}</span> · 切图一览</h1>
    <p>共 ${images.length} 张 PNG，含 ${images.filter(item => item.nineSlice).length} 张九宫格　<output id="count"></output></p>
  </div>
  <nav><a href="rebuild.html">查看组装效果 ↗</a><a href="manifest.json">资源清单</a></nav>
</header>
<div class="tools">
  <div class="filters" role="group" aria-label="素材分类">
    <button aria-pressed="true" data-key="">全部</button>
    ${sections.map(group => `<button aria-pressed="false" data-key="${group.key}">${group.name}</button>`).join('')}
  </div>
  <div class="row">
    <input type="search" placeholder="搜索中文名或文件名" aria-label="搜索中文名或文件名">
    <button id="contrast" aria-pressed="false">浅色底</button>
  </div>
</div>
<main>
  ${sections.map(group => `<section data-key="${group.key}">
    <h2>${group.name} <small>${group.items.length}</small></h2>
    <div class="grid">${group.items.map(card).join('\n')}</div>
  </section>`).join('\n')}
  <p id="empty" hidden>未找到匹配的切图　<button>清除筛选</button></p>
</main>
<script>
const drawGrid = ${drawNineSlice.toString()};
const search = document.querySelector('input');
const filters = document.querySelectorAll('.filters button');
const empty = document.querySelector('#empty');
const contrast = document.querySelector('#contrast');
const groups = [...document.querySelectorAll('section')].map(section => ({
  section,
  cards: [...section.querySelectorAll('article')].map(el => ({
    el, text: (el.querySelector('b').textContent + ' ' + el.querySelector('code').textContent).toLowerCase()
  }))
}));
function filter() {
  const key = document.querySelector('.filters [aria-pressed=true]').dataset.key;
  const term = search.value.trim().toLowerCase();
  let total = 0;
  for (const { section, cards } of groups) {
    let count = 0;
    for (const { el, text } of cards) {
      el.hidden = (key !== '' && section.dataset.key !== key) || !text.includes(term);
      if (!el.hidden) count++;
    }
    section.hidden = !count;
    section.querySelector('small').textContent = count;
    total += count;
  }
  document.querySelector('#count').textContent = key || term ? '显示 ' + total + ' 张' : '';
  empty.hidden = total > 0;
  if (window.scrollY > 0) window.scrollTo(0, 0);
}
search.addEventListener('input', filter);
filters.forEach(button => button.onclick = () => {
  filters.forEach(other => other.setAttribute('aria-pressed', String(button === other)));
  filter();
});
empty.querySelector('button').onclick = () => {
  search.value = '';
  filters[0].click();
};
contrast.onclick = () => {
  const light = document.body.classList.toggle('light');
  contrast.setAttribute('aria-pressed', String(light));
  contrast.textContent = light ? '深色底' : '浅色底';
};
document.querySelectorAll('.preview').forEach(button => button.onclick = async () => {
  const dialog = button.nextElementSibling;
  const png = new Image();
  png.src = button.closest('article').querySelector('img').src;
  const grid = JSON.parse(dialog.dataset.grid);
  button.disabled = true;
  try {
    await png.decode();
    for (const canvas of dialog.querySelectorAll('canvas')) drawGrid(canvas, png, grid);
    dialog.showModal();
    dialog.scrollTop = 0;
  } catch (error) {
    alert('无法预览切图 ' + png.src + '\\n' + error.message);
  } finally {
    button.disabled = false;
  }
});
</script>
</body>
</html>
`;
};

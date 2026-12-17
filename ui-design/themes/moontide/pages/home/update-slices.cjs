// Run with Node.js, Playwright, pngjs, and local Chromium. No HTTP server required.
const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { pathToFileURL } = require('node:url');
const measure = require('./slice-map.cjs');
const { saveReview, readTheme } = require('../../../../tools/theme.cjs');
const shared = new Map(readTheme('moontide').shared.map(item => [item.id, item]));
const runtime = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const dependency = name => require(require.resolve(name, {paths:[__dirname,runtime]}));
const { chromium } = dependency('playwright');
const { PNG } = dependency('pngjs');
const sizes = {landscape:[1920,1080,'art/landscape.png','横屏'], portrait:[750,1334,'art/portrait.png','竖屏']};
const files = new Map();
const images = new Map();
const pages = {};
const atlas = new Map();

function register(id,name,group,data,nineSlice=null) {
  if (images.has(id)) throw Error('重复 ID '+id);
  const prefix = nineSlice ? 'nine' : group === 'icons' ? 'icon' : group;
  const common = shared.get(id);
  const file = common?.file || group+'/'+prefix+'-'+id+'.png';
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
  const item = {id,name,group,file,width,height,padding:nineSlice?16:0,nineSlice,uses:[]};
  if (common) Object.assign(item, {shared:true,component:common.component});
  images.set(id,item);
  files.set(file,data);
}

// Render isolated CSS and SVG elements onto a transparent sheet. The source
// document is left intact on disk. No game screenshot or baked label is used.
async function renderParts(tab) {
  const sheetWidth=2048;
  let x=0,y=0,row=0;
  const rects = [...atlas.values()].map(part=>{
    const padding=part.nineSlice ? 16 : 0;
    const width=part.w+2*padding, height=part.h+2*padding;
    if (x+width>sheetWidth) { y+=row+4; x=0; row=0; }
    const rect={...part,x,y,width,height,padding};
    row=Math.max(row,height);
    x+=width+4;
    return rect;
  });
  await tab.setViewportSize({width:sheetWidth,height:y+row});
  await tab.evaluate(async rects=>{
    document.body.replaceChildren();
    document.body.style.background='transparent';
    for (const r of rects) {
      const node=document.createElement('div');
      Object.assign(node.style,{
        position:'absolute',left:r.x+r.padding+'px',top:r.y+r.padding+'px',
        width:r.w+'px', height:r.h+'px',...r.style
      });
      node.innerHTML=r.html;
      document.body.append(node);
    }
    await Promise.all([...document.images].map(i=>i.decode()));
  },rects);
  const sheet=PNG.sync.read(await tab.screenshot({omitBackground:true,animations:'disabled'}));
  for (const r of rects) {
    const png=new PNG({width:r.width,height:r.height});
    PNG.bitblt(sheet,png,r.x,r.y,r.width,r.height,0,0);
    register(r.id,r.name,r.group,PNG.sync.write(png),r.nineSlice);
  }
}

async function extract(tab,page) {
  const [width,height,source,label]=sizes[page];
  await tab.setViewportSize({width,height});
  await tab.goto(pathToFileURL(path.join(__dirname,'index.html')).href);
  const {assets,background,extras,...layout}=await tab.evaluate(measure,page);
  for (const part of assets) {
    const previous=atlas.get(part.id);
    if (previous && JSON.stringify(previous)!==JSON.stringify(part)) {
      throw Error('横竖屏同名素材样式不一致 '+JSON.stringify([previous,part]));
    }
    atlas.set(part.id,part);
  }
  register('art-'+page,label+'原画','art',fs.readFileSync(path.join(__dirname,source)));
  await tab.evaluate(fill=>{
    document.body.replaceChildren();
    document.body.style.background=fill;
    document.body.style.height='100vh';
  },background);
  register('shade-'+page,label+'边缘遮罩','overlay',await tab.screenshot({omitBackground:true}));
  pages[page]=layout;
  return extras;
}

function buildManifest(extras) {
  function usage(page,asset,layer,width,height,variant) {
    const image=images.get(asset);
    if (!image) throw Error('缺少切图 '+asset);
    image.uses.push({page,layer,width,height,variant});
  }
  for (const [page,layout] of Object.entries(pages)) {
    for (const l of layout.layers) if (l.asset) usage(page,l.asset,l.id,l.width,l.height);
    for (const alt of layout.alternates.slice(1)) {
      usage(page,alt.asset,alt.id,alt.width,alt.height);
      usage(page,'time-tag',alt.id+'.tag',alt.tagRect.width,alt.tagRect.height);
    }
    for (const item of extras[page]) usage('dialog',item.asset,item.layer,item.width,item.height,page);
  }
  return {
    title:'月潮星愿',version:1,coordinates:'px, top-left, x right, y down, back to front',
    backgrounds:Object.fromEntries(Object.keys(pages).map(p=>[p,images.get('art-'+p).file])),
    images:[...images.values()],pages,
  };
}

async function main() {
  const executablePath=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p && fs.existsSync(p));
  const browser=await chromium.launch({executablePath,headless:true,chromiumSandbox:true,args:['--disable-lcd-text']});
  const extras={};
  try {
    const tab=await browser.newPage({offline:true,deviceScaleFactor:1,locale:'zh-CN',hasTouch:true});
    const errors=[];
    tab.on('pageerror',e=>errors.push(e.message));
    tab.on('requestfailed',r=>errors.push(r.url()));
    // Match the clock in the approved still, while leaving the live page dynamic.
    await tab.clock.setFixedTime(new Date(2026,11,16,18,11));
    for (const page of Object.keys(sizes)) extras[page]=await extract(tab,page);
    await renderParts(tab);
    if (errors.length) throw Error(errors.join('\n'));
  } finally { await browser.close(); }
  const manifest=buildManifest(extras);
  saveReview('moontide', 'home', manifest, files);
}

main().catch(err=>{console.error(err);process.exitCode=1;});

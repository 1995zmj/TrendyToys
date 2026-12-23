// Loopback-only test preview. Static files come from the matching deployment
// build, while every API response comes from the running test server.
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { fingerprint, open, seal, validRoute } from './linux/preview-api.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)), '..');
const instance=process.env.TT_INSTANCE_ID;
const profile=process.env.TT_PROFILE || 'trendytoys-test';
const region=process.env.TT_REGION || 'cn-hangzhou';
if (!/^[0-9a-f]{32}$/.test(instance || '')) throw Error('Set TT_INSTANCE_ID to your SWAS test server ID.');
const origin='http://127.0.0.1:17890';
const roots = [
  ['admin', realpathSync(join(root,'backend/admin-web'))],
  ['trendytoys', realpathSync(resolve(root,process.argv[2] || 'client/build/test-site','trendytoys'))],
];
const localVersion=fingerprint(roots);
const types={'.json':'application/json','.js':'application/javascript','.html':'text/html; charset=utf-8',
  '.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp',
  '.wasm':'application/wasm','.ico':'image/x-icon','.mp3':'audio/mpeg','.ttf':'font/ttf','.woff2':'font/woff2'};

async function run(...args) {
  if (!args.every(a=>/^[a-zA-Z0-9_-]+$/.test(a))) throw Error('Invalid preview command');
  const cmd='/opt/trendytoys/node/bin/node /opt/trendytoys/current/deploy/linux/preview-api.mjs '+args.join(' ');
  try {
    const {stdout}=await promisify(execFile)('workbench', ['exec','--profile',profile,'-r',region,
      '--product','swas','-i',instance,'--command',cmd,'--timeout','22'],
      {windowsHide:true,timeout:30000,maxBuffer:1024*1024});
    if (!stdout.trim() && args[0] !== 'end') throw Error('Empty reply');
    return stdout.trim();
  } catch (err) {
    const reason = String(err.stderr || '');
    if (err.message === 'Empty reply') throw Error('Workbench returned no data');
    if (/EOF|handshake|network|timed? ?out|context deadline|connection.*(closed|reset)/i.test(reason) || err.killed) {
      throw Error('Workbench connection timed out');
    }
    if (reason.includes('Private preview request failed')) throw Error('API preview rejected the request');
    throw Error('Workbench command failed, exit '+(err.code || 'unknown'));
  }
}

let current,opening;
async function begin() {
  let session;
  for (let n=1; n<=3; n++) {
    try {
      const raw=await run('begin');
      try {session=JSON.parse(raw);} catch {throw Error('Unexpected CLI response format');}
      break;
    } catch(e) {
      if (!/timed out|no data/.test(e.message) || n===3) throw e;
      await new Promise(resolve=>setTimeout(resolve,1200));
    }
  }
  if (session.version !== localVersion) {
    await run('end',session.sid);
    throw Error('Web files differ from the deployed release. Rebuild or use the matching client directory.');
  }
  return {id:session.sid,key:Buffer.from(session.key,'hex'),started:Date.now()};
}
async function session() {
  if (current && Date.now()-current.started < 55*60*1000) return current;
  if (!opening) opening=begin().then(s => current=s).finally(()=>opening=undefined);
  return opening;
}
// SWAS reuses a single Workbench session. Concurrent exec commands can
// interfere with each other's stdout. Queue requests, including background reads.
let inFlight=0;
let pending=Promise.resolve();
async function forward(req,res,auth,path,body) {
  if (res.destroyed) return;
  const {key,id}=await session();
  for (let attempt=1; ; attempt++) {
    if (res.destroyed) return;
    const requestId=randomUUID();
    const payload=seal(key,{auth,method:req.method,path,body,requestId,timestamp:Date.now()});
    if (payload.length>20000) {res.writeHead(413);return res.end();}
    let result;
    try {
      result=open(key,await run('request',id,payload));
      if(result.requestId!==requestId) throw Error();
    } catch (err) {
      // Never log a CLI command, body, token, query string or user input.
      const reason=/^Workbench (connection timed out|returned no data|command failed, exit \w+)$/.test(err.message)
        ? err.message : 'Invalid preview response';
      console.warn(req.method,reason);
      // A timed-out write may already have committed. Only retry reads.
      if (req.method!=='GET' || attempt>=2) throw err;
      continue;
    }
    res.writeHead(result.status,{'Content-Type':'application/json; charset=utf-8'});
    return res.end(result.body);
  }
}
async function handle(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','SAMEORIGIN');
  const fail = n => {res.writeHead(n);res.end();};
  if (req.headers.host !== '127.0.0.1:17890' || (req.headers.origin && req.headers.origin !== origin) ||
      ['cross-site','same-site'].includes(req.headers['sec-fetch-site']) && req.headers['sec-fetch-mode'] !== 'navigate') return fail(403);
  const url=new URL(req.url,origin);
  if (url.origin !== origin || !req.url.startsWith('/')) return fail(403);
  const path=url.pathname+url.search;
  if (url.pathname.startsWith('/game-api/')) {
    if (!validRoute(req.method,path)) return fail(404);
    if (req.method === 'POST' && req.headers.origin !== origin) return fail(403);
    let body='';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body+=chunk;
      if (Buffer.byteLength(body)>8192) return fail(413);
    }
    const auth=req.headers.authorization;
    if (auth && (auth.length>2048 || !/^Bearer [A-Za-z0-9._-]+$/.test(auth))) return fail(400);
    if (inFlight>=8) return fail(429);
    inFlight++;
    try {
      const task=pending.then(()=>forward(req,res,auth,path,body));
      pending=task.catch(()=>{});
      return await task;
    } finally { inFlight--; }
  }
  if (!['GET','HEAD'].includes(req.method)) return fail(405);
  if(url.pathname==='/') {res.writeHead(302,{Location:'/trendytoys/app/'});return res.end();}
  if(url.pathname==='/admin') {res.writeHead(302,{Location:'/admin/'});return res.end();}
  const [,name,...parts]=decodeURIComponent(url.pathname).split('/');
  const dir=roots.find(([prefix])=>prefix===name)?.[1];
  if (!dir || parts.some(p=>p.startsWith('.') || /[\\:\0]|\.local\.js$|\.map$/i.test(p))) return fail(404);
  if (parts.at(-1)==='') parts.push('index.html');
  let file;
  try {file=realpathSync(join(dir,...parts));} catch {return fail(404);}
  if(!file.startsWith(dir+sep) || !statSync(file).isFile()) return fail(404);
  res.setHeader('Content-Type',types[extname(file)] || 'application/octet-stream');
  if(req.method==='HEAD') return res.end();
  await pipeline(createReadStream(file),res);
}
const server=createServer((req,res)=>handle(req,res).catch(()=>{
  if (!res.headersSent) res.writeHead(502,{'Content-Type':'application/json'});
  res.end('{"ok":false,"error":{"message":"Private preview unavailable"}}');
}));
async function close() {
  server.close();
  if (current) await run('end',current.id).catch(()=>{});
  process.exit(0);
}
process.on('SIGINT',close);
process.on('SIGTERM',close);
try {
  await session();
  server.listen(17890,'127.0.0.1',()=>console.log('Private test ready: '+origin+'/trendytoys/app/  '+origin+'/admin/'));
} catch(e) { console.error('Preview unavailable.',e.message); process.exitCode=1; }

// Request adapter for a private Web test via Workbench CLI. No socket listeners,
// SSH keys, password files, arbitrary upstreams, command parameters or eval.
import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, lstatSync, unlinkSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function fingerprint(roots) {
  const hash = createHash('sha256');
  function visit(dir, prefix) {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith('.') || name.endsWith('.map') || name.endsWith('.local.js')) continue;
      const path = join(dir, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) visit(path, prefix + name + '/');
      else if (stat.isFile()) {
        hash.update(prefix + name + '\0').update(createHash('sha256').update(readFileSync(path)).digest());
      } else throw Error('Nonregular site entry');
    }
  }
  for (const [prefix,dir] of roots) visit(dir, prefix + '/');
  return hash.digest('hex');
}

// WB exec has no stdin. Keep request bodies and Bearer headers out of process
// arguments and logs, even on machines with process auditing.
export function seal(key, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const parts = [iv, cipher.update(JSON.stringify(value), 'utf8'), cipher.final(), cipher.getAuthTag()];
  return Buffer.concat(parts).toString('base64url');
}
export function open(key, packet) {
  const data = Buffer.from(packet, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0,12));
  decipher.setAuthTag(data.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(12,-16)),decipher.final()]).toString());
}

export function validRoute(method, path) {
  return ['GET','POST'].includes(method) && typeof path === 'string' && path.length < 1200 &&
    /^\/game-api\/(healthz|readyz|v1\/(?:auth|admin|inventory|points|wish)(?:\/[a-zA-Z0-9_-]+)*)(?:\?[^#\s\\]*)?$/.test(path);
}

async function serve() {
  const [op,id,packet] = process.argv.slice(2);
  const root = '/opt/trendytoys/current/site';
  const keydir = '/dev/shm';
  const keyfile = sid => join(keydir, 'tt-preview-' + sid);
  const lifetime = 60 * 60 * 1000;
  if (op === 'begin') {
    for (const name of readdirSync(keydir)) {
      if (!/^tt-preview-[a-f0-9]{32}$/.test(name)) continue;
      const f=join(keydir,name);
      const stat=lstatSync(f);
      if (stat.isFile() && stat.uid === process.getuid() && Date.now() - stat.mtimeMs > lifetime) unlinkSync(f);
    }
    const version = fingerprint(['admin','trendytoys'].map(n => [n, join(root,n)]));
    const key = randomBytes(32);
    const sid = randomBytes(16).toString('hex');
    writeFileSync(keyfile(sid), key, {flag:'wx',mode:0o600});
    console.log(JSON.stringify({sid, key:key.toString('hex'),version}));
    return;
  }
  if (!/^[a-f0-9]{32}$/.test(id)) throw Error();
  const file=keyfile(id);
  const stat=lstatSync(file);
  if (!stat.isFile() || stat.uid !== process.getuid()) throw Error();
  if (op === 'end') { unlinkSync(file); return; }
  if (op !== 'request' || Date.now() - stat.mtimeMs > lifetime || packet.length > 20000) throw Error();
  const key=readFileSync(file);
  const {method,path,body,auth,requestId,timestamp} = open(key,packet);
  if (Math.abs(Date.now()-timestamp) > 120000 || !validRoute(method,path)) throw Error();
  const res=await fetch('http://127.0.0.1:17880'+path, {
    method, redirect:'error', signal:AbortSignal.timeout(12000),
    headers: {'Content-Type':'application/json', ...(auth && {Authorization:auth})},
    body:method==='POST' ? body : undefined,
  });
  console.log(seal(key,{status:res.status,body:await res.text(),requestId}));
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  serve().catch(() => { console.error('Private preview request failed'); process.exitCode=1; });
}

// Portable split release. Explicit allowlist: no developer .env, credential caches, source maps or local DB.
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fingerprint } from './linux/preview-api.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = resolve(repo, process.argv[3] || 'client/build/test-site');
const out = resolve(process.argv[2] || join(repo, 'deploy/dist'));
const stage = mkdtempSync(join(tmpdir(), 'trendy-release-'));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const assets = join(out, 'assets.tar.gz');
const bundle = join(out, 'release.tar.gz');
function copy(from, to) {
    const src = join(repo, from);
    const dest = join(stage, to);
    if (lstatSync(src).isSymbolicLink()) throw Error('Unexpected link: ' + from);
    if (lstatSync(src).isDirectory()) {
        for (const f of readdirSync(src)) {
            if (f.startsWith('.') || f.endsWith('.map') || f.endsWith('.local.js')) continue;
            copy(join(from, f), join(to, f));
        }
        return;
    }
    mkdirSync(dirname(dest), {recursive: true});
    if (/\.(sh|service|conf)$/.test(src)) writeFileSync(dest,readFileSync(src,'utf8').replaceAll('\r\n','\n'));
    else cpSync(src,dest);
}
try {
    mkdirSync(out, {recursive:true});
    for (const part of ['deploy/linux','backend/src','backend/package.json','backend/package-lock.json',
            'backend/scripts/check-setup.js','backend/database/001_init_postgres.sql',
            'backend/database/bootstrap/002_grant_app.sql','backend/database/bootstrap/003_grant_gm.sql',
            'backend/database/seeds/003_player_resources.sql']) copy(part, part);
    copy('backend/admin-web','site/admin');
    const siteRoot = relative(repo, site);
    if (!siteRoot || siteRoot.startsWith('..') || isAbsolute(siteRoot)) throw Error('Use a staged client directory in the project');
    copy(join(siteRoot, 'trendytoys/app'), 'site/trendytoys/app');
    copy(join(siteRoot, 'trendytoys/version.json'), 'site/trendytoys/version.json');
    const version=JSON.parse(readFileSync(join(stage,'site/trendytoys/version.json'),'utf8'));
    if (!existsSync(join(site,'trendytoys/remote/game/config.' + version.game.version + '.json'))) {
        throw Error('Missing game asset version');
    }
    if (process.env.REUSE_ASSETS !== '1') {
        execFileSync('tar', ['-czf',assets,'-C',site,'trendytoys/remote']);
    }
    const sha = digest(assets);
    writeFileSync(join(stage,'assets.sha256'), sha + '\n');
    const web = fingerprint([['admin',join(stage,'site/admin')],['trendytoys',join(site,'trendytoys')]]);
    writeFileSync(join(stage,'site.sha256'), web + '\n');
    execFileSync('tar', ['-czf',bundle,'-C',stage,'backend','site','deploy','assets.sha256','site.sha256']);
    const result = digest(bundle)+'  release.tar.gz\n'+sha+'  assets.tar.gz\n';
    writeFileSync(join(out,'SHA256SUMS'),result);
    console.log(result);
} finally { rmSync(stage,{force:true,recursive:true}); }

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');

// Execute the actual service with platform/storage boundaries replaced; no Creator required.
const source = readFileSync(require('node:path').join(__dirname, '../assets/script/game/AuthService.ts'), 'utf8')
    .replace(/^import[\s\S]*?from '[^']+';\n/gm, '')
    .replace(/export /g, '');
const code = stripTypeScriptTypes(source, { mode: 'transform' });
function setup(post, writable = true) {
    const saved = new Map();
    const api = { available: true, post };
    const context = vm.createContext({
        SafeStorage: {
            get: (key, fallback) => saved.has(key) ? saved.get(key) : fallback,
            set: (key, value) => { if (writable) saved.set(key, value); return writable; },
            remove: key => saved.delete(key),
        },
        platform: { http: {} }, GameApi: class {},
        PlatformAuthError: class extends Error {}, PlatformHttpError: class extends Error {},
        api,
    });
    vm.runInContext(code + '\nglobalThis.service = new AuthService(platform, api);', context);
    return { service: context.service, saved, api };
}
const response = () => ({ ok: true, data: {
    guest_key: 'a'.repeat(64), game_token: 'server-token',
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    player: { player_id: 'server-player', display_name: '匿名玩家' },
} });

test('guest waits for server, persists credentials and resumes after logout', async () => {
    let finish;
    const calls = [];
    const { service, saved, api } = setup((path, body) => {
        calls.push([path, JSON.stringify(body)]);
        return new Promise(resolve => { finish = resolve; });
    });
    const pending = service.loginGuest();
    assert.equal(saved.size, 0);
    assert.deepEqual(calls, [['/v1/auth/guest', '{}']]);
    finish(response());
    const session = await pending;
    assert.equal(session.playerId, 'server-player');
    assert.equal(session.token, 'server-token');
    service.logout();
    assert.equal(service.loadSession(), null);
    api.post = async (path, body) => {
        assert.equal(body.guest_key, 'a'.repeat(64));
        return response();
    };
    assert.equal((await service.loginGuest()).playerId, session.playerId);
});

test('failures never create a local guest session', async () => {
    for (const post of [
        async () => { throw new Error('offline'); },
        async () => ({ ok: false, error: { code: 'PLAYER_BLOCKED', message: 'blocked' } }),
        async () => ({ ok: true, data: { player: { player_id: 'incomplete' } } }),
    ]) {
        const { service, saved } = setup(post);
        await assert.rejects(service.loginGuest());
        assert.equal(saved.size, 0);
    }
    const { service } = setup(async () => response(), false);
    await assert.rejects(service.loginGuest(), { code: 'STORAGE_ERROR' });
});

test('legacy offline guest sessions and expired server sessions are rejected', () => {
    const { service, saved } = setup(async () => response());
    const session = { mode: 'guest', accountId: 'old', playerId: 'old', displayName: '游客', token: null };
    saved.set('trendytoys.auth.session.v1', session);
    assert.equal(service.loadSession(), null);
    session.token = 'expired';
    session.expiresAt = '2000-01-01T00:00:00Z';
    assert.equal(service.loadSession(), null);
});

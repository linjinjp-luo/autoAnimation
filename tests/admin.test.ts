import assert from 'node:assert/strict';
import {spawn, type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {createServer, type Server} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {test} from 'node:test';

async function port(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return address.port;
}
async function stop(child?: ChildProcess) {
  if (child && child.exitCode === null && child.signalCode === null) {const done = once(child, 'exit'); child.kill(); await done;}
}

test('operator routes protect credentials, activate tested settings and reload them after restart', {timeout: 60_000}, async () => {
  const root = await mkdtemp(join(tmpdir(), 'animation-admin-'));
  const password = 'admin-test-password';
  const key = 'isolated-provider-test-key';
  const otherKey = 'second-isolated-provider-test-key';
  let authenticatedRequests = 0;
  const provider = createServer(async (req, res) => {
    if (![key, otherKey].some(item => req.headers.authorization === `Bearer ${item}`)) {res.writeHead(401).end(); return;}
    authenticatedRequests++;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString()) as {model: string};
    if (body.model !== 'valid-model' && body.model !== 'second-model') {res.writeHead(404).end(); return;}
    if (req.headers.authorization !== `Bearer ${body.model === 'second-model' ? otherKey : key}`) {res.writeHead(401).end(); return;}
    res.end(JSON.stringify({choices: [{message: {content: '{"ok":true}'}}]}));
  });
  let child: ChildProcess | undefined;
  try {
    const modelPort = await port(provider);
    const reservedCreator = createServer();
    const reservedAdmin = createServer();
    const [creatorPort, adminPort] = await Promise.all([port(reservedCreator), port(reservedAdmin)]);
    await Promise.all([new Promise<void>(resolve => reservedCreator.close(() => resolve())), new Promise<void>(resolve => reservedAdmin.close(() => resolve()))]);
    const creator = `http://127.0.0.1:${creatorPort}`;
    const admin = `http://127.0.0.1:${adminPort}`;
    const endpoint = `http://127.0.0.1:${modelPort}/v1/chat/completions`;
    const candidate = {endpoint, model: 'valid-model', key};
    const post = (origin: string, path: string, body: unknown, cookie?: string, requestOrigin?: string) => fetch(origin + path, {
      method: 'POST', headers: {'Content-Type': 'application/json', ...(cookie ? {Cookie: cookie} : {}),
        ...(requestOrigin ? {Origin: requestOrigin} : {})}, body: JSON.stringify(body),
    });
    async function start() {
      child = spawn(process.execPath, ['.build/src/web/server.js'], {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: {
        ...process.env, ANIMATION_PORT: String(creatorPort), ANIMATION_ADMIN_PORT: String(adminPort),
        ANIMATION_ADMIN_PASSWORD: '', ANIMATION_ADMIN_DATA_DIR: root,
        ANIMATION_AI_ALLOWED_ORIGINS: `http://127.0.0.1:${modelPort}`, ANIMATION_AI_URL: '', ANIMATION_AI_MODEL: '', ANIMATION_AI_API_KEY: '',
      }});
      let log = '';
      for (const stream of [child.stdout, child.stderr]) stream?.on('data', chunk => {log += String(chunk);});
      for (let attempt = 0; attempt < 100; attempt++) {
        if ((await fetch(admin + '/ops/').catch(() => undefined))?.ok) return;
        if (child.exitCode !== null) break;
        await wait(150);
      }
      throw new Error('Operator server failed to start: ' + log);
    }
    async function login(pass = password) {
      const response = await post(admin, '/ops/api/login', {password: pass});
      assert.equal(response.status, 200);
      const header = response.headers.get('set-cookie')!;
      assert.match(header, /Path=\/ops\/; HttpOnly; SameSite=Strict/);
      return header.split(';')[0];
    }
    const settings = (cookie = '') => fetch(admin + '/ops/api/settings', {headers: {Cookie: cookie}});

    await start();
    assert.equal((await fetch(creator + '/ops/')).status, 404);
    assert.equal((await post(creator, '/api/portraits', {})).status, 404);
    assert.equal((await settings()).status, 401);
    assert.equal((await post(admin, '/ops/api/ai/save', candidate)).status, 401);
    assert.equal((await post(admin, '/ops/api/portraits', {})).status, 401);
    assert.deepEqual(await (await fetch(admin + '/ops/api/account')).json(), {initialized: false});
    assert.equal((await post(admin, '/ops/api/login', {password})).status, 409);
    assert.equal((await post(admin, '/ops/api/setup', {code: 'wrong', password})).status, 401);
    const setupCode = (await readFile(join(root, 'setup-code.txt'), 'utf8')).trim();
    const setup = await post(admin, '/ops/api/setup', {code: setupCode, password});
    assert.equal(setup.status, 200);
    const {recoveryCode} = await setup.json();
    assert(recoveryCode);
    assert.equal((await post(admin, '/ops/api/setup', {code: setupCode, password})).status, 409);
    await assert.rejects(readFile(join(root, 'setup-code.txt')), {code: 'ENOENT'});
    const passwordFile = await readFile(join(root, 'admin-account.json'), 'utf8');
    assert(!passwordFile.includes(password) && !passwordFile.includes(recoveryCode));
    assert.equal((await post(admin, '/ops/api/login', {password: 'incorrect'})).status, 401);
    const cookie = await login();
    assert.equal((await post(admin, '/ops/api/ai/save', candidate, cookie, creator)).status, 403);
    assert.equal((await post(admin, '/ops/api/ai/save', {...candidate, endpoint: 'http://192.0.2.1/v1'}, cookie)).status, 400);
    assert.equal(authenticatedRequests, 0);
    assert.equal((await post(admin, '/ops/api/ai/test', candidate, cookie)).status, 200);
    assert.equal((await (await settings(cookie)).json()).ai.source, 'unconfigured');
    assert.equal((await post(admin, '/ops/api/ai/save', candidate, cookie)).status, 200);
    assert.equal((await post(admin, '/ops/api/ai/save', {endpoint, model: 'invalid-model'}, cookie)).status, 400);
    const publicFace = await (await fetch(creator + '/api/catalog')).json();
    assert.equal(publicFace.ai, true);
    assert(!JSON.stringify(publicFace).includes(endpoint));
    const redacted = await (await settings(cookie)).text();
    assert(!redacted.includes(key));
    assert.equal(JSON.parse(redacted).ai.model, candidate.model);
    assert(!((await readFile(join(root, 'ai-settings.json'), 'utf8')).includes(key)));

    await stop(child);
    await start();
    assert.equal((await settings(cookie)).status, 401);
    const renewed = await login();
    assert.equal((await (await settings(renewed)).json()).ai.hasKey, true);
    assert.equal((await post(admin, '/ops/api/ai/test', {endpoint, model: candidate.model}, renewed)).status, 200);
    assert.equal(authenticatedRequests, 4);
    const changedPassword = 'changed-admin-password';
    assert.equal((await post(admin, '/ops/api/password', {currentPassword: password, password: changedPassword})).status, 401);
    const changed = await post(admin, '/ops/api/password', {currentPassword: password, password: changedPassword}, renewed);
    assert.equal(changed.status, 200);
    const newRecovery = (await changed.json()).recoveryCode;
    assert.equal((await settings(renewed)).status, 401);
    assert.equal((await post(admin, '/ops/api/login', {password})).status, 401);
    const nextSession = await login(changedPassword);
    assert.equal((await post(admin, '/ops/api/reset', {code: recoveryCode, password})).status, 401);
    const reset = await post(admin, '/ops/api/reset', {code: newRecovery, password});
    assert.equal(reset.status, 200);
    assert.notEqual((await reset.json()).recoveryCode, newRecovery);
    assert.equal((await post(admin, '/ops/api/reset', {code: newRecovery, password})).status, 401);
    assert.equal((await settings(nextSession)).status, 401);
    const finalSession = await login();
    assert.equal((await (await settings(finalSession)).json()).ai.hasKey, true);
    const expected = (await (await settings(finalSession)).json()).activeId;
    const second = await post(admin, '/ops/api/profiles/save', {provider: 'custom', endpoint, model: 'second-model', key: otherKey,
      name: '第二套服务', billing: 'multiplier', factor: 1.1}, finalSession);
    assert.equal(second.status, 200);
    const secondBody = await second.json();
    assert.equal(secondBody.activeId, expected);
    assert.equal(secondBody.profiles.find((item: {id: string}) => item.id === secondBody.id).factor, 1.1);
    assert(!JSON.stringify(secondBody).includes(otherKey));
    assert.equal((await post(admin, '/ops/api/profiles/activate', {id: secondBody.id}, finalSession)).status, 200);
    assert.equal((await (await settings(finalSession)).json()).ai.model, 'second-model');
    assert.equal((await post(admin, '/ops/api/profiles/delete', {id: secondBody.id}, finalSession)).status, 400);
    await stop(child);
    await start();
    const lastSession = await login();
    const reloaded = await (await settings(lastSession)).json();
    assert.equal(reloaded.activeId, secondBody.id);
    assert.equal(reloaded.profiles.length, 2);
    assert.equal((await post(admin, '/ops/api/profiles/activate', {id: expected}, lastSession)).status, 200);
    assert.equal((await post(admin, '/ops/api/profiles/delete', {id: secondBody.id}, lastSession)).status, 200);
    assert.equal((await post(admin, '/ops/api/logout', {}, lastSession)).status, 200);
    assert.equal((await settings(lastSession)).status, 401);
  } finally {
    await stop(child);
    await new Promise<void>(resolve => provider.close(() => resolve()));
    await rm(root, {recursive: true, force: true});
  }
});

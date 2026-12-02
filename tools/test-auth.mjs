import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Sessions, sessionAge } from '../server/auth.js';

test('los tokens se guardan como hashes y caducan en la fecha original', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'vlt-session-expiry-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'sessions.json');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);

  const token = new Sessions(file).create('asid', 'agencia');
  assert.equal((await readFile(file, 'utf8')).includes(token), false);
  const sessions = new Sessions(file);
  now += sessionAge.asid * 1000 - 1;
  assert.equal(sessions.get('asid', token)?.subject, 'agencia');
  assert.equal(sessions.get('sid', token), null);
  now++;
  assert.equal(sessions.get('asid', token), null);
  assert.equal(new Sessions(file).get('asid', token), null);
});

test('el servidor recupera los accesos y conserva las revocaciones al reiniciar', { timeout: 30000 }, async (t) => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const dir = await mkdtemp(path.join(tmpdir(), 'vlt-session-restart-'));
  const origin = `http://127.0.0.1:${port}`;
  const password = 'test-session-password';
  let server;

  async function start() {
    server = spawn(process.execPath, ['server/index.js'], {
      env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_PASSWORD: password },
      stdio: 'ignore', windowsHide: true,
    });
    for (let attempt = 0; attempt < 60; attempt++) {
      if ((await fetch(origin + '/api/site').catch(() => null))?.ok) return;
      await delay(100);
    }
    assert.fail('El servidor no respondió');
  }

  async function stop() {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }

  t.after(async () => {
    await stop();
    await rm(dir, { recursive: true, force: true });
  });

  async function request(route, { cookie, data } = {}) {
    const headers = new Headers();
    if (cookie) headers.set('Cookie', cookie);
    if (data) headers.set('Content-Type', 'application/json');
    const response = await fetch(origin + route, {
      headers, method: data ? 'POST' : 'GET', body: data && JSON.stringify(data),
    });
    const value = await response.json();
    assert.equal(response.status, 200, `${route}: ${JSON.stringify(value)}`);
    return { value, cookie: response.headers.getSetCookie()[0]?.split(';')[0] };
  }

  await start();
  const credentials = { username: 'agencia', password };
  const { cookie: registered } = await request('/admin/api/register', { data: credentials });
  const { cookie: admin } = await request('/admin/api/login', { cookie: registered, data: credentials });
  const { cookie: demo, value: demoPlayer } = await request('/api/auth/demo', { data: {} });
  const { value: terminal } = await request('/admin/api/terminals', { cookie: admin, data: { name: 'VLT-01', password } });
  const { value: account } = await request('/admin/api/accounting/accounts', {
    cookie: admin, data: { name: 'Caja', currency: 'VES', methods: ['Efectivo'] },
  });
  const { value: play } = await request(`/admin/api/terminals/${terminal.id}/sessions`, {
    cookie: admin, data: { accountId: account.id, method: 'Efectivo', amount: 50 },
  });

  const terminalCredentials = { agency: credentials.username, name: terminal.name, password };
  const { cookie: replacedAdmin } = await request('/admin/api/login', { data: credentials });
  const { cookie: replacedDemo } = await request('/api/auth/demo', { data: {} });
  const { cookie: previousDevice } = await request('/api/terminal/login', {
    cookie: `${replacedAdmin}; ${replacedDemo}`, data: terminalCredentials,
  });
  const { cookie: device } = await request('/api/terminal/login', { data: terminalCredentials });
  const unlock = { cookie: device, data: { sessionId: play.id, pin: play.pin } };
  const { value: unlocked } = await request('/api/terminal/unlock', unlock);
  assert.equal(unlocked.status, 'active');

  await stop();
  await start();
  assert.equal((await request('/admin/api/me', { cookie: admin })).value.username, credentials.username);
  assert.equal((await request('/api/me', { cookie: demo })).value.id, demoPlayer.id);
  const { value: locked } = await request('/api/terminal', { cookie: device });
  assert.equal(locked.status, 'pin');
  assert.equal(locked.sessionId, play.id);
  assert.equal(locked.player, null);
  const { value: restored } = await request('/api/terminal/unlock', unlock);
  assert.equal(restored.player.balance, 50);
  assert.notEqual(restored.player.sessionId, unlocked.player.sessionId);

  for (const cookie of [registered, replacedAdmin]) {
    assert.equal((await request('/admin/api/me', { cookie })).value, null);
  }
  assert.equal((await request('/api/me', { cookie: replacedDemo })).value, null);
  assert.equal((await request('/api/terminal', { cookie: previousDevice })).value, null);

  await request('/admin/api/logout', { cookie: admin, data: {} });
  await request('/api/auth/logout', { cookie: demo, data: {} });
  await request('/api/terminal/logout', { cookie: device, data: { password } });
  await stop();
  await start();
  assert.equal((await request('/admin/api/me', { cookie: admin })).value, null);
  assert.equal((await request('/api/me', { cookie: demo })).value, null);
  assert.equal((await request('/api/terminal', { cookie: device })).value, null);
});

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Store } from '../server/store.js';
import { hashPassword } from '../server/auth.js';

test('los reportes separan cobros, retiros, premios y saldos históricos por agencia y fecha local', { timeout: 30_000 }, async () => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const dir = await mkdtemp(path.join(tmpdir(), 'vlt-reports-'));
  const password = 'reportes-prueba';
  let server;
  try {
    const store = new Store(dir);
    for (const [username, role, agencyId] of [['admin', 'owner'], ['central', 'agency', 'a'], ['cajero', 'cashier', 'a']]) {
      store.state.admins[username] = { username, role, agencyId, active: true, ...hashPassword(password) };
    }
    store.save();
    const add = (ts, type, data, account = {}) => store.append({
      ts, type, agencyId: 'a', terminalId: 'terminal', playerId: 'sesion', ...account, ...data,
    });
    add('2025-02-01T03:58:00Z', 'play_open', {
      amount: 200_000, payment: { accountId: 'usd', currency: 'USD', amountCents: 100 },
    });
    add('2025-02-01T03:59:00Z', 'round', { roundId: 'r1', gameId: 'juego', bet: 50_000, win: 12_345 });
    add('2025-02-01T03:59:31Z', 'play_cashout', { amount: 162_345 });
    add('2025-02-01T04:00:00Z', 'play_resume', { amount: 162_345 }, { terminalId: 'otra' });
    add('2025-02-01T04:00:01Z', 'play_cashout', { amount: 162_345 }, { terminalId: 'otra' });
    add('2025-02-02T04:01:00Z', 'play_paid', {}, { terminalId: 'otra' });
    add('2025-02-02T04:05:00Z', 'play_open', { amount: 70_000 }, { playerId: 'alternativa', agencyId: 'b' });
    add('2025-02-02T04:06:00Z', 'round', { roundId: 'r2', gameId: 'juego', bet: 10_000, win: 60_000, demo: true }, { playerId: 'demo', terminalId: undefined });

    server = spawn(process.execPath, ['server/index.js'], {
      env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_PASSWORD: password },
      stdio: 'ignore', windowsHide: true,
    });
    const origin = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 80; i++) {
      if ((await fetch(`${origin}/api/site`).catch(() => null))?.ok) break;
      await delay(100);
    }
    async function login(username) {
      const response = await fetch(`${origin}/admin/api/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
      });
      assert.equal(response.status, 200, await response.clone().text());
      return response.headers.get('set-cookie').split(';', 1)[0];
    }
    const agency = await login('central');
    const cashier = await login('cajero');
    const owner = await login('admin');
    async function report(query, cookie = agency, status = 200) {
      const response = await fetch(`${origin}/admin/api/reports?${query}`, { headers: { Cookie: cookie } });
      assert.equal(response.status, status, await response.clone().text());
      return response.json();
    }
    const january = await report('period=monthly&date=2025-01-31');
    assert.equal(january.from, '2025-01-01');
    assert.equal(january.to, '2025-01-31');
    assert.deepEqual(january.outstanding, { balanceUnits: 0, pendingUnits: 162_345, pendingCount: 1 });
    assert.deepEqual(january.summary, {
      receivedVES: 0, receivedUSD: 100, receivedEquivalent: 2000,
      withdrawnCents: 0, recharges: 1, withdrawals: 0,
      wageredUnits: 50_000, prizeUnits: 12_345, rounds: 1,
      movedCents: 2000, balanceCents: 2000, ggrUnits: 37_655,
    });
    const empty = await report('period=daily&date=2025-02-01');
    assert.equal(empty.days.length, 0);
    assert.deepEqual(empty.outstanding, january.outstanding);
    const week = await report('period=weekly&date=2025-02-02');
    assert.equal(week.from, '2025-01-27');
    assert.equal(week.to, '2025-02-02');
    assert.deepEqual(week.days.map(({ day }) => day), ['2025-01-31', '2025-02-02']);
    assert.equal(week.summary.withdrawnCents, 1623);
    assert.equal(week.summary.movedCents, 3623);
    assert.equal(week.summary.balanceCents, 377);
    assert.equal(week.summary.withdrawals, 1);
    assert.deepEqual(week.outstanding, { balanceUnits: 0, pendingUnits: 0, pendingCount: 0 });
    const previousWeek = await report('period=previous-week&date=2025-02-08');
    assert.equal(previousWeek.from, week.from);
    assert.equal(previousWeek.to, week.to);
    assert.deepEqual(previousWeek.summary, week.summary);
    const lastSevenDays = await report('period=last-seven-days&date=2025-02-08');
    assert.equal(lastSevenDays.from, '2025-02-02');
    assert.equal(lastSevenDays.to, '2025-02-08');
    assert.deepEqual(lastSevenDays.days.map(({ day }) => day), ['2025-02-02']);
    const custom = await report('period=custom&from=2025-01-31&to=2025-02-02', owner);
    assert.equal(custom.summary.rounds, 1);
    assert.equal(custom.summary.receivedVES, 700);
    assert.equal(custom.outstanding.balanceUnits, 70_000);
    await report('period=custom&from=2025-02-02&to=2025-01-31', agency, 400);
    await report('period=daily&date=2025-02-29', agency, 400);
    await report('', cashier, 403);
    await report('', '', 401);
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit');
      server.kill();
      await exit;
    }
    await rm(dir, { recursive: true, force: true });
  }
});

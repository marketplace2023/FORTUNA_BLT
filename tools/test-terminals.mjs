import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

test('agencia y terminal aíslan el PIN, las apuestas y el pago por sesión', { timeout: 90000 }, async () => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const dir = await mkdtemp(path.join(tmpdir(), 'vlt-terminals-'));
  const server = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_PASSWORD: 'terminal-test-admin' },
    stdio: 'ignore', windowsHide: true,
  });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      if ((await fetch(origin + '/api/site').catch(() => null))?.ok) break;
      await delay(100);
    }
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const cashier = await browser.newContext({ baseURL: origin });
    const machine = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce' });
    const other = await browser.newContext({ baseURL: origin });
    const panel = await cashier.newPage();
    const screen = await machine.newPage();
    screen.setDefaultTimeout(8000);
    panel.setDefaultTimeout(8000);
    const errors = [];
    for (const page of [panel, screen]) {
      page.on('pageerror', (err) => errors.push(err.message));
      await page.route('https://fonts.*/**', (route) => route.abort());
    }

    async function request(context, url, { data, session, status = 200 } = {}) {
      const response = await context.request.fetch(url, {
        method: data ? 'POST' : 'GET', data, headers: session ? { 'X-Play-Session': session } : {},
      });
      assert.equal(response.status(), status, await response.text());
      return response.json();
    }
    const username = 'agencia_centro';
    const agencyPassword = 'agencia-caja-test';
    const password = 'terminal-cinco-test';
    async function checkModalButton(button) {
      await button.waitFor();
      assert.ok(await button.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const form = element.parentElement.getBoundingClientRect();
        return Math.abs(bounds.right - form.right) < 1 && bounds.width < form.width;
      }));
    }
    await panel.goto('/admin?register');
    await panel.getByLabel('Usuario de la agencia').fill(username);
    await panel.getByLabel('Contraseña').fill(agencyPassword);
    await panel.getByRole('button', { name: 'Crear agencia' }).click();
    await panel.getByRole('button', { name: '+ Crear terminal' }).click();
    await checkModalButton(panel.getByRole('button', { name: 'Crear terminal', exact: true }));
    await panel.getByLabel('Nombre de la terminal').fill('VLT-05');
    await panel.getByLabel('Contraseña de la terminal').fill(password);
    await panel.getByRole('button', { name: 'Crear terminal', exact: true }).click();
    const row = panel.locator('.card').filter({ has: panel.getByRole('heading', { name: 'Máquinas' }) })
      .getByRole('row', { name: /VLT-05/ });
    await row.getByText('Disponible · bloqueada').waitFor();

    await screen.goto('/terminal');
    await screen.getByLabel('Usuario de la agencia').fill(username);
    await screen.getByLabel('Nombre de la terminal').fill('vlt-05');
    await screen.getByLabel('Contraseña de la terminal', { exact: true }).first().fill(password);
    await screen.getByRole('button', { name: 'Activar terminal' }).click();
    await screen.getByText(/Terminal bloqueada/).waitFor();
    await screen.getByRole('heading', { name: 'VLT-05' }).waitFor();
    assert.equal(await screen.locator('#juegos').isVisible(), false);
    await screen.goto('/play/koi-dorado');
    assert.equal(new URL(screen.url()).pathname, '/terminal');

    await row.getByRole('button', { name: 'Abrir sesión' }).click();
    await checkModalButton(panel.getByRole('button', { name: 'Registrar recarga y generar PIN' }));
    await panel.getByLabel('Importe recibido en Bs').fill('20000');
    await panel.getByRole('button', { name: 'Registrar recarga y generar PIN' }).click();
    await panel.locator('.terminal-pin').waitFor();
    const pin = await panel.locator('.terminal-pin').textContent();
    assert.match(pin, /^\d{4}$/);
    const { terminals: [terminal] } = await request(cashier, '/admin/api/terminals');
    assert.equal(terminal.name, 'VLT-05');
    assert.equal('number' in terminal, false);
    await request(cashier, '/admin/api/terminals', { data: { name: ' vlt-05 ', password }, status: 409 });
    const play = terminal.play.id;
    await panel.getByRole('button', { name: 'Cerrar', exact: true }).click();

    await request(other, '/admin/api/register', { data: { username: 'agencia_sur', password: agencyPassword } });
    assert.deepEqual((await request(other, '/admin/api/terminals')).terminals, []);
    await request(other, `/admin/api/terminals/${terminal.id}/sessions`, { data: { amount: 99 }, status: 404 });
    await request(other, `/admin/api/play-sessions/${play}/cashout`, { data: {}, status: 404 });
    await request(cashier, `/admin/api/terminals/${terminal.id}/sessions`, { data: { amount: 99 }, status: 409 });
    await request(machine, '/api/auth/demo', { data: {}, status: 423 });
    await request(machine, '/api/spin', { data: { gameId: 'koi-dorado', bet: 1 }, session: play, status: 423 });

    const input = screen.getByLabel('PIN de juego');
    await input.fill(pin === '0000' ? '1111' : '0000');
    await screen.getByRole('button', { name: 'Desbloquear' }).click();
    await screen.getByText('PIN incorrecto').waitFor();
    await input.fill(pin);
    await screen.getByRole('button', { name: 'Desbloquear' }).click();
    await screen.getByRole('link', { name: /Koi Dorado/ }).click();
    await screen.waitForURL('**/play/koi-dorado');

    await screen.waitForFunction(() => document.querySelector('#balVal').textContent !== '—');
    const spin = screen.waitForResponse((response) => response.url().endsWith('/api/spin'));
    await screen.getByRole('button', { name: 'Girar', exact: true }).click();
    const spinResponse = await spin;
    assert.equal(spinResponse.status(), 200);
    const slot = await spinResponse.json();
    const { token } = await request(machine, '/api/racing/card', { session: play });
    const race = await request(machine, '/api/racing/bet', { session: play, data: { token, horseId: 1, bet: 1 } });
    assert.equal(race.balance, Number((slot.balance - race.bet + race.win).toFixed(4)));
    const rounds = await request(cashier, '/admin/api/rounds?q=VLT-05');
    assert.equal(rounds.length, 2);
    assert.ok(rounds.every((round) => round.username === 'VLT-05'));
    assert.deepEqual(await request(other, '/admin/api/rounds'), []);
    await request(other, `/admin/api/rounds/${race.roundId}`, { status: 404 });
    assert.equal((await request(other, '/admin/api/dashboard')).liability, 0);

    await screen.getByRole('link', { name: 'Volver al lobby' }).click();
    await screen.getByRole('button', { name: 'Retirar saldo' }).click();
    await checkModalButton(screen.getByRole('button', { name: 'Cerrar sesión de juego' }));
    await screen.getByRole('button', { name: 'Cerrar sesión de juego' }).click();
    await screen.getByText('Para cobrar, indica en la agencia el nombre de la máquina: VLT-05.').waitFor();
    assert.equal(await screen.locator('#terminalReceipt code').textContent(), play);
    const retry = await request(machine, '/api/terminal/cashout', { data: { sessionId: play } });
    assert.equal(retry.payout, race.balance);
    assert.equal(retry.status, 'pending');
    assert.equal((await request(cashier, '/admin/api/dashboard')).liability, race.balance);
    await request(cashier, `/admin/api/terminals/${terminal.id}/sessions`, { data: { amount: 100 }, status: 409 });
    await row.getByRole('button', { name: 'Ver retiro' }).click();
    assert.equal(await panel.getByRole('searchbox', { name: 'Buscar retiro' }).inputValue(), 'VLT-05');
    await panel.getByRole('row', { name: /VLT-05.*Registrar pago/ }).getByRole('button', { name: 'Registrar pago' }).click();
    await panel.getByRole('button', { name: 'Confirmar pago' }).click();
    await panel.getByText('Pago registrado', { exact: true }).waitFor();

    const next = await request(cashier, `/admin/api/terminals/${terminal.id}/sessions`, { data: { amount: 100 } });
    assert.notEqual(next.pin, pin);
    await request(machine, '/api/terminal/unlock', { data: { sessionId: play, pin }, status: 409 });
    await request(machine, '/api/terminal/unlock', { data: { sessionId: next.id, pin: next.pin } });
    await request(machine, '/api/spin', { data: { gameId: 'koi-dorado', bet: 1 }, session: play, status: 423 });
    assert.deepEqual(await request(machine, '/api/history', { session: next.id }), []);
    assert.equal((await request(machine, '/api/me')).balance, 100);

    const paid = await request(cashier, `/admin/api/play-sessions/${play}/pay`, { data: {} });
    assert.equal(paid.status, 'paid');
    assert.equal((await request(cashier, '/admin/api/dashboard')).liability, 100);
    const ledger = await request(cashier, '/admin/api/ledger?type=play_paid');
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].playerId, play);
    assert.deepEqual(errors, []);
    const audit = execFileSync(process.execPath, ['tools/verify-ledger.js', path.join(dir, 'ledger.jsonl'), path.join(dir, 'state.json')], { encoding: 'utf8' });
    assert.match(audit, /Rondas reproducidas: 2, discrepancias: 0/);
  } finally {
    await browser?.close();
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});

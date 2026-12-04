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
import { Store } from '../server/store.js';

test('un ticket conserva el saldo y permite reanudar la sesión o cobrar una sola vez', { timeout: 120000 }, async () => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const dir = await mkdtemp(path.join(tmpdir(), 'vlt-terminals-'));
  const server = spawn(process.execPath, ['server/index.js', '--dev'], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_PASSWORD: 'terminal-test-admin' },
    stdio: 'ignore', windowsHide: true,
  });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      if ((await fetch(origin + '/api/site').catch(() => null))?.ok) break;
      await delay(100);
    }
    browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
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
    const owner = await browser.newContext({ baseURL: origin });
    await request(owner, '/admin/api/login', { data: { username: 'admin', password: 'terminal-test-admin' } });
    assert.ok((await request(owner, '/admin/api/games')).some(({ id }) => id === 'club-frutal'));
    const clubSettings = '/admin/api/games/club-frutal';
    await request(owner, clubSettings, { data: { enabled: false } });
    assert.ok(!(await request(owner, '/api/games')).some(({ id }) => id === 'club-frutal'));
    await request(owner, '/api/games/club-frutal', { status: 403 });
    await request(owner, clubSettings, { data: { enabled: true, minBet: 1, maxBet: 20 } });
    assert.deepEqual((await request(owner, '/api/games/club-frutal')).bets, [1, 2, 4, 10, 20]);
    await owner.close();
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
    const terminalCard = panel.getByRole('region', { name: 'Máquinas' }).getByRole('listitem')
      .filter({ has: panel.getByRole('heading', { name: 'VLT-05', exact: true }) });
    await terminalCard.getByText('Disponible · bloqueada').waitFor();
    await terminalCard.getByRole('button', { name: 'Abrir sesión' }).click();
    await panel.getByRole('link', { name: 'Ir a Finanzas' }).click();
    await panel.getByRole('button', { name: 'Agregar cuenta' }).click();
    await panel.getByLabel('Nombre de la cuenta').fill('Cuenta principal');
    await panel.getByLabel('Banco o entidad').fill('Banco de prueba');
    await panel.getByLabel('Tipos de pago').fill('Pago móvil, Transferencia');
    await panel.getByRole('button', { name: 'Guardar cuenta' }).click();
    await panel.getByRole('row', { name: /Cuenta principal.*Pago móvil, Transferencia/ }).waitFor();
    const accountingPath = '/admin/api/accounting';
    const { accounts: [vesAccount] } = await request(cashier, accountingPath);
    const usdAccount = await request(cashier, accountingPath + '/accounts', {
      data: { name: 'Cuenta en dólares', currency: 'USD', methods: ['Zelle'] },
    });
    await request(cashier, '/admin/api/currency', {
      data: { primary: 'VES', source: 'manual', effectiveOnly: false, manualRate: 249.9875 },
    });
    await panel.getByRole('link', { name: 'Terminales' }).click();

    await screen.goto('/terminal');
    await screen.getByLabel('Usuario de la agencia').fill(username);
    await screen.getByLabel('Nombre de la terminal').fill('vlt-05');
    await screen.getByLabel('Contraseña de la terminal', { exact: true }).first().fill(password);
    await screen.getByRole('button', { name: 'Activar terminal' }).click();
    await screen.getByText(/Terminal bloqueada/).waitFor();
    await screen.getByRole('heading', { name: 'VLT-05' }).waitFor();
    await screen.getByLabel('PIN de juego').fill('1234');
    await screen.getByRole('button', { name: 'Desbloquear' }).click();
    await screen.getByText('Pide a la agencia que abra una sesión en esta terminal').waitFor();
    assert.equal(await screen.getByText('Usar ticket de saldo', { exact: true }).isVisible(), true);
    assert.equal(await screen.getByLabel('Referencia del ticket').isVisible(), false);
    assert.equal(await screen.locator('#juegos').isVisible(), false);
    await screen.goto('/play/koi-dorado');
    assert.equal(new URL(screen.url()).pathname, '/terminal');

    await terminalCard.getByRole('button', { name: 'Abrir sesión' }).click();
    await checkModalButton(panel.getByRole('button', { name: 'Confirmar cobro y generar PIN' }));
    await panel.getByLabel('Cuenta receptora').selectOption(usdAccount.id);
    await panel.getByLabel('Importe recibido en USD').fill('0.40');
    const configuredRate = panel.getByText(/por USD · Manual/);
    await configuredRate.waitFor();
    await panel.getByRole('status').filter({ hasText: /Recarga de la terminal: Bs 100/ }).waitFor();
    await panel.getByLabel('Cuenta receptora').selectOption(vesAccount.id);
    assert.equal(await configuredRate.isVisible(), false);
    await panel.getByLabel('Tipo de pago').selectOption('Pago móvil');
    await panel.getByLabel('Importe recibido en Bs').fill('20000');
    await panel.getByLabel('Referencia del pago').fill('MOV-01');
    await panel.getByRole('button', { name: 'Confirmar cobro y generar PIN' }).click();
    await panel.locator('.terminal-pin').waitFor();
    const pin = await panel.locator('.terminal-pin').textContent();
    assert.match(pin, /^\d{4}$/);
    const { terminals: [terminal] } = await request(cashier, '/admin/api/terminals');
    assert.equal(terminal.name, 'VLT-05');
    assert.equal('number' in terminal, false);
    await request(cashier, '/admin/api/terminals', { data: { name: ' vlt-05 ', password }, status: 409 });
    const play = terminal.play.id;
    const pay = `/admin/api/play-sessions/${play}/pay`;
    const recoverPin = `/admin/api/play-sessions/${play}/recover-pin`;
    await panel.getByRole('button', { name: 'Cerrar', exact: true }).click();
    assert.equal('pin' in terminal.play, false);
    assert.deepEqual(await request(cashier, recoverPin, { data: {} }), { pin });
    const { payments: [firstPayment] } = await request(cashier, accountingPath);
    assert.deepEqual(
      [firstPayment.sessionId, firstPayment.currency, firstPayment.method, firstPayment.amountCents, firstPayment.rateUnits, firstPayment.reference],
      [play, 'VES', 'Pago móvil', 2_000_000, null, 'MOV-01'],
    );

    await request(other, '/admin/api/register', { data: { username: 'agencia_sur', password: agencyPassword } });
    assert.deepEqual((await request(other, '/admin/api/terminals')).terminals, []);
    const south = await request(other, '/admin/api/terminals', { data: { name: 'VLT-SUR', password } });
    assert.deepEqual((await request(other, accountingPath)).payments, []);
    await request(other, accountingPath + '?account=' + vesAccount.id, { status: 404 });
    await request(other, accountingPath + '/accounts/' + vesAccount.id, { data: {}, status: 404 });
    await request(other, `/admin/api/terminals/${south.id}/sessions`, {
      data: { accountId: vesAccount.id, method: 'Pago móvil', amount: 99 }, status: 400,
    });
    const otherMachine = await browser.newContext({ baseURL: origin });
    await request(otherMachine, '/api/terminal/login', { data: { agency: 'agencia_sur', name: 'VLT-SUR', password } });
    await request(other, recoverPin, { data: {}, status: 404 });
    await request(otherMachine, recoverPin, { data: {}, status: 401 });
    const second = await request(cashier, '/admin/api/terminals', { data: { name: 'VLT-06', password } });
    const secondMachine = await browser.newContext({ baseURL: origin });
    const secondScreen = await secondMachine.newPage();
    secondScreen.setDefaultTimeout(8000);
    secondScreen.on('pageerror', (err) => errors.push(err.message));
    await secondScreen.route('https://fonts.*/**', (route) => route.abort());
    const secondCredentials = { agency: username, name: second.name, password };
    await request(secondMachine, '/api/terminal/login', { data: secondCredentials });
    await request(other, `/admin/api/terminals/${terminal.id}/sessions`, { data: { amount: 99 }, status: 404 });
    const gamesPath = `/admin/api/terminals/${terminal.id}/games`;
    await request(other, gamesPath, { data: { disabledGameIds: ['koi-dorado'] }, status: 404 });
    await request(cashier, gamesPath, { data: { disabledGameIds: ['desconocido'] }, status: 400 });
    await request(other, `/admin/api/play-sessions/${play}/cashout`, { data: {}, status: 404 });
    await request(cashier, `/admin/api/terminals/${terminal.id}/sessions`, { data: { amount: 99 }, status: 409 });
    await request(machine, '/api/auth/demo', { data: {}, status: 423 });
    await request(machine, '/api/spin', { data: { gameId: 'koi-dorado', bet: 1 }, session: play, status: 423 });

    await screen.getByText('Introduce el PIN de cuatro dígitos que te entregaron en la agencia.').waitFor();
    const input = screen.getByLabel('PIN de juego');
    await input.fill(pin === '0000' ? '1111' : '0000');
    await screen.getByRole('button', { name: 'Desbloquear' }).click();
    await screen.getByText('PIN incorrecto').waitFor();
    await input.fill(pin);
    await screen.getByRole('button', { name: 'Desbloquear' }).click();
    await screen.getByRole('link', { name: /Koi Dorado/ }).click();
    await screen.waitForURL('**/play/koi-dorado');
    let { sessionId: access } = await request(machine, '/api/me');

    const koiSpin = screen.getByRole('button', { name: 'GIRAR', exact: true });
    await koiSpin.waitFor({ timeout: 20000 });
    const spin = screen.waitForResponse((response) => response.url().endsWith('/api/spin'));
    await koiSpin.press('Enter');
    const spinResponse = await spin;
    assert.equal(spinResponse.status(), 200);
    const slot = await spinResponse.json();
    const { token } = await request(machine, '/api/racing/card', { session: access });
    const race = await request(machine, '/api/racing/bet', { session: access, data: { token, horseId: 1, bet: 1 } });
    const { token: unusedToken } = await request(machine, '/api/racing/card', { session: access });
    assert.equal(race.balance, Number((slot.balance - race.bet + race.win).toFixed(4)));
    const rounds = await request(cashier, '/admin/api/rounds?q=VLT-05');
    assert.equal(rounds.length, 2);
    assert.ok(rounds.every((round) => round.username === 'VLT-05'));
    assert.deepEqual(await request(other, '/admin/api/rounds'), []);
    await request(other, `/admin/api/rounds/${race.roundId}`, { status: 404 });
    assert.equal((await request(other, '/admin/api/dashboard')).liability, 0);

    await screen.getByRole('button', { name: 'Volver al lobby' }).press('Enter');
    const koi = screen.getByRole('link', { name: /Koi Dorado/ });
    await koi.waitFor();
    const terminalOptions = terminalCard.getByRole('button', { name: 'Opciones de VLT-05' });
    // Rebind the device to reproduce a locked terminal with a live play session.
    await request(machine, '/api/terminal/logout', { data: { password } });
    await request(machine, '/api/terminal/login', { data: { agency: username, name: terminal.name, password } });
    await screen.reload();
    await input.waitFor();
    await terminalCard.getByText('En juego', { exact: true }).waitFor();
    await terminalOptions.click();
    await terminalCard.getByRole('button', { name: 'Ver PIN', exact: true }).click();
    const displayedPin = panel.locator('#modal .terminal-pin');
    await displayedPin.waitFor();
    const recoveredPin = await displayedPin.textContent();
    assert.equal(recoveredPin, pin);
    await panel.keyboard.press('Escape');
    await displayedPin.waitFor({ state: 'detached' });
    await input.fill(recoveredPin);
    await screen.getByRole('button', { name: 'Desbloquear' }).click();
    await koi.waitFor();
    const recoveredPlayer = await request(machine, '/api/me');
    assert.equal(recoveredPlayer.id, play);
    assert.equal(recoveredPlayer.balance, race.balance);
    assert.notEqual(recoveredPlayer.sessionId, access);
    access = recoveredPlayer.sessionId;
    const pinConsultations = (await request(cashier, '/admin/api/ledger?type=admin'))
      .filter((entry) => entry.action === 'terminal_pin_recover');
    assert.equal(pinConsultations.length, 2);
    assert.ok(pinConsultations.every((entry) => entry.playerId === play && entry.by === username && !('pin' in entry)));
    await screen.getByRole('link', { name: /Frutas Neón/ }).click();
    await screen.waitForURL('**/play/frutas-neon');
    await screen.getByRole('button', { name: 'GIRAR', exact: true }).waitFor({ timeout: 20000 });
    assert.equal(await screen.getByRole('button', { name: 'Jugar demo', exact: true }).count(), 0);
    await screen.getByRole('button', { name: 'Volver al lobby' }).press('Enter');
    await screen.waitForURL('**/terminal');
    const desktop = screen.viewportSize();
    await screen.setViewportSize({ width: 640, height: 400 });
    const pageLabel = screen.locator('#catalogPage');
    const firstCard = screen.locator('#grid .card').first();
    await pageLabel.filter({ hasText: /Página 1 de/ }).waitFor();
    const firstHref = await firstCard.getAttribute('href');
    await firstCard.press('ArrowRight');
    assert.ok(await screen.locator('#grid .card').nth(1).evaluate((card) => card === document.activeElement));
    await screen.keyboard.press('ArrowLeft');
    await screen.keyboard.press('ArrowLeft');
    assert.ok(await firstCard.evaluate((card) => card === document.activeElement));
    await screen.keyboard.press('PageDown');
    await pageLabel.filter({ hasText: /Página 2 de/ }).waitFor();
    assert.notEqual(await firstCard.getAttribute('href'), firstHref);
    assert.ok(await firstCard.evaluate((card) => card === document.activeElement));
    await screen.keyboard.press('PageUp');
    assert.equal(await firstCard.getAttribute('href'), firstHref);
    assert.ok(await screen.evaluate(() => {
      const controls = [...document.querySelectorAll('#grid .card, #catalogPager')];
      return document.documentElement.scrollHeight === innerHeight
        && controls.every((control) => control.getBoundingClientRect().bottom <= innerHeight);
    }));
    const chanceArcadeIds = ['cara-de-plata', 'keno-estelar', 'nueve-en-el-salon'];
    const expansionArcadeIds = [
      'el-ultimo-atraco', 'cafe-de-altura',
      'gasolinera-66', 'jukebox-de-medianoche', 'forja-de-titanio', 'relojeria-secreta', 'arcade-de-bolsillo',
      'estacion-aurora', 'expreso-polar', 'mision-titan', 'ciudad-de-vapor', 'el-palacio-de-cristal',
      'volcan-de-obsidiana', 'biblioteca-de-los-mapas-imposibles', 'bosque-bioluminiscente',
      'caravana-de-las-dunas', 'cumbre-de-los-condores',
      'meteoritos-del-canon', 'la-opera-de-las-sombras', 'la-mansion-de-los-espejos',
      'carnaval-de-barranquilla', 'arepas-de-madrugada',
      'cosecha-de-cacao', 'vinilos-del-barrio', 'taller-de-vidrio',
      'dinosaurios-de-bolsillo', 'mercado-de-los-alquimistas',
      'rescate-en-marte', 'gran-premio-de-karts', 'la-noche-de-los-faros',
      'siete-de-medianoche', 'la-ultima-mano',
      'veintiuno-de-oro', 'bingo-de-la-verbena', 'la-baraja-de-la-suerte', 'raspa-y-brilla', 'salon-de-acero',
      ...chanceArcadeIds,
    ];
    for (const id of ['samurai-viento', 'faraon-dorado', 'fiesta-dulce', ...expansionArcadeIds]) {
      await screen.goto(`/play/${id}`);
      await screen.getByRole('button', { name: 'GIRAR', exact: true }).waitFor({ timeout: 20000 });
      assert.equal(await screen.getByRole('button', { name: 'Jugar demo', exact: true }).count(), 0);
      await screen.getByRole('button', { name: 'Volver al lobby' }).press('Enter');
      await screen.waitForURL('**/terminal');
    }
    await screen.setViewportSize(desktop);
    for (const id of expansionArcadeIds) {
      const alias = await machine.request.get(`/${id}.html`, { maxRedirects: 0 });
      assert.equal(alias.status(), 302);
      assert.equal(alias.headers().location, `/play/${id}`);
    }
    const { catalogVersion } = await request(machine, '/api/terminal');
    await terminalOptions.click();
    await terminalCard.getByRole('button', { name: 'Configurar juegos' }).click();
    const koiOption = panel.getByRole('checkbox', { name: 'Koi Dorado' });
    assert.ok(await koiOption.isChecked());
    await koiOption.uncheck();
    await panel.getByRole('checkbox', { name: 'Frutas Neón' }).uncheck();
    await panel.getByRole('checkbox', { name: 'Club Frutal' }).uncheck();
    await panel.getByRole('checkbox', { name: 'Café de Altura' }).uncheck();
    await panel.getByRole('checkbox', { name: 'Estación Aurora' }).uncheck();
    await panel.getByRole('checkbox', { name: 'Cumbre de los Cóndores' }).uncheck();
    await panel.getByRole('checkbox', { name: 'Cosecha de Cacao' }).uncheck();
    await panel.getByRole('checkbox', { name: 'Siete de Medianoche' }).uncheck();
    await panel.getByRole('checkbox', { name: 'Raspa y Brilla' }).uncheck();
    for (const name of ['Cara de Plata', 'Keno Estelar', 'Nueve en el Salón']) {
      await panel.getByRole('checkbox', { name, exact: true }).uncheck();
    }
    await panel.getByRole('searchbox', { name: 'Buscar juego' }).fill('hipodromo');
    assert.equal(await koiOption.count(), 0);
    await panel.getByRole('checkbox', { name: 'Hipódromo Royale' }).uncheck();
    await panel.getByRole('button', { name: 'Guardar cambios' }).click();
    await panel.getByText('Juegos guardados · VLT-05').waitFor();
    await koi.waitFor({ state: 'detached' });
    assert.equal(await screen.getByRole('link', { name: /Club Frutal/ }).count(), 0);
    await request(machine, `/api/games?version=${catalogVersion}`, { status: 409 });
    assert.equal(await screen.getByRole('link', { name: /Hipódromo Royale/ }).count(), 0);
    assert.ok((await request(other, '/api/games')).some(({ id }) => id === 'koi-dorado'));
    await request(machine, '/api/games/koi-dorado', { status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'koi-dorado', bet: 1 }, status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'club-frutal', bet: 1 }, status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'cafe-de-altura', bet: 1 }, status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'estacion-aurora', bet: 1 }, status: 403 });
    await request(machine, '/api/games/cumbre-de-los-condores', { status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'cumbre-de-los-condores', bet: 1 }, status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'cosecha-de-cacao', bet: 1 }, status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'siete-de-medianoche', bet: 1 }, status: 403 });
    await request(machine, '/api/spin', { session: access, data: { gameId: 'raspa-y-brilla', bet: 1 }, status: 403 });
    for (const id of chanceArcadeIds) {
      await request(machine, `/api/games/${id}`, { status: 403 });
      await request(machine, '/api/spin', { session: access, data: { gameId: id, bet: 1 }, status: 403 });
    }
    await request(machine, '/api/racing/card', { session: access, status: 403 });
    await request(machine, '/api/racing/bet', { session: access, data: { token: unusedToken, horseId: 1, bet: 1 }, status: 403 });
    assert.equal((await request(machine, '/api/racing/bet', { session: access, data: { token, horseId: 1, bet: 1 } })).roundId, race.roundId);
    for (const url of ['/play/frutas-neon', '/neon.html', '/play/koi-dorado', '/play/club-frutal',
      '/play/hipodromo-royale', '/racing.html', '/play/cafe-de-altura', '/cafe-de-altura.html',
      '/play/estacion-aurora', '/estacion-aurora.html', '/play/cumbre-de-los-condores', '/cumbre-de-los-condores.html',
      '/play/cosecha-de-cacao', '/cosecha-de-cacao.html', '/play/siete-de-medianoche', '/siete-de-medianoche.html',
      '/play/raspa-y-brilla', '/raspa-y-brilla.html', ...chanceArcadeIds.flatMap((id) => [`/play/${id}`, `/${id}.html`])]) {
      const response = await machine.request.get(url, { maxRedirects: 0 });
      assert.equal(response.status(), 302);
      assert.equal(response.headers().location, '/terminal');
    }
    await terminalOptions.click();
    await terminalCard.getByRole('button', { name: 'Configurar juegos' }).click();
    assert.equal(await koiOption.isChecked(), false);
    await koiOption.check();
    await panel.getByRole('button', { name: 'Guardar cambios' }).click();
    await koi.waitFor();
    await screen.getByRole('button', { name: 'Retirar saldo' }).click();
    await checkModalButton(screen.getByRole('button', { name: 'Confirmar retiro' }));
    await screen.getByRole('button', { name: 'Confirmar retiro' }).click();
    await screen.getByRole('heading', { name: 'Ticket de saldo' }).waitFor();
    const ticket = {
      reference: await screen.locator('#ticketReference').textContent(),
      code: await screen.locator('#ticketCode').textContent(),
    };
    assert.match(ticket.reference, /^R-\d+$/);
    assert.match(ticket.code, /^[2-9A-HJ-NP-Z]{6}$/);
    await screen.emulateMedia({ media: 'print' });
    assert.equal(await screen.locator('.top').isVisible(), false);
    assert.equal(await screen.getByRole('button', { name: 'Imprimir ticket' }).isVisible(), false);
    assert.equal(await screen.locator('#ticketCopy').isVisible(), true);
    assert.ok(Math.abs((await screen.locator('#ticketCopy').boundingBox()).width - 54 * 96 / 25.4) < 1);
    await screen.emulateMedia({ media: 'screen' });
    await screen.evaluate(() => { window.print = () => { document.body.dataset.printed = 'yes'; }; });
    await screen.getByRole('button', { name: 'Imprimir ticket' }).click();
    assert.equal(await screen.locator('body').getAttribute('data-printed'), 'yes');
    await screen.reload();
    await screen.getByRole('heading', { name: 'Ticket de saldo' }).waitFor();
    assert.equal(await screen.locator('#ticketCode').textContent(), ticket.code);
    const { receipt: retry } = await request(machine, '/api/terminal/cashout', { data: { sessionId: access } });
    assert.equal(retry.payout, race.balance);
    assert.equal(retry.status, 'pending');
    assert.equal(retry.reference, ticket.reference);
    await request(cashier, recoverPin, { data: {}, status: 409 });
    assert.equal((await request(secondMachine, '/api/terminal')).receipt, null);
    const { pending: [pending] } = await request(cashier, '/admin/api/terminals');
    assert.equal(pending.reference, ticket.reference);
    assert.equal('code' in pending, false);
    assert.equal((await request(cashier, '/admin/api/dashboard')).liability, race.balance);
    const openSession = `/admin/api/terminals/${terminal.id}/sessions`;
    const usdPayment = { accountId: usdAccount.id, method: 'Zelle', amount: 0.40, expectedRateUnits: 2_499_875, reference: 'ZL-01' };
    await request(cashier, openSession, { data: { amount: 100 }, status: 400 });
    await request(cashier, openSession, { data: { ...usdPayment, method: 'Pago móvil' }, status: 400 });
    await request(cashier, openSession, { data: { ...usdPayment, expectedRateUnits: 1 }, status: 409 });
    await request(cashier, openSession, { data: { ...usdPayment, amount: 0.401 }, status: 400 });
    const responses = await Promise.all([1, 2].map(() => cashier.request.post(openSession, { data: usdPayment })));
    assert.deepEqual(responses.map((response) => response.status()).sort(), [200, 409]);
    const next = await responses.find((response) => response.ok()).json();
    assert.equal(next.initial, 100);
    assert.notEqual(next.pin, pin);
    const { pin: renewedPin } = await request(cashier, `/admin/api/play-sessions/${next.id}/pin`, { data: {} });
    assert.notEqual(renewedPin, next.pin);
    assert.deepEqual(await request(cashier, `/admin/api/play-sessions/${next.id}/recover-pin`, { data: {} }), { pin: renewedPin });
    await screen.getByRole('button', { name: 'Listo', exact: true }).click();
    await screen.getByLabel('PIN de juego').waitFor();
    assert.equal(await screen.locator('#ticketCode').count(), 0);
    const resume = '/api/terminal/resume';
    await request(machine, resume, { data: ticket, status: 409 });
    await request(otherMachine, resume, { data: ticket, status: 403 });
    await request(secondMachine, resume, { data: { ...ticket, code: 'invalido' }, status: 403 });
    await secondScreen.goto('/terminal');
    await secondScreen.getByText('Usar ticket de saldo', { exact: true }).click();
    await secondScreen.getByLabel('Referencia del ticket').fill(ticket.reference);
    await secondScreen.getByLabel('Código del ticket').fill(ticket.code.toLowerCase());
    await secondScreen.getByRole('button', { name: 'Reanudar con ticket' }).click();
    await secondScreen.getByRole('link', { name: /Koi Dorado/ }).waitFor();
    await secondScreen.getByRole('link', { name: /Hipódromo Royale/ }).waitFor();
    const resumed = await request(secondMachine, '/api/me');
    assert.equal(resumed.id, play);
    assert.equal(resumed.balance, race.balance);
    await request(cashier, recoverPin, { data: {}, status: 409 });
    assert.notEqual(resumed.sessionId, access);
    assert.equal((await request(secondMachine, resume, { data: ticket })).player.sessionId, resumed.sessionId);
    assert.equal((await request(secondMachine, '/api/history', { session: resumed.sessionId })).length, 2);
    assert.deepEqual((await request(cashier, '/admin/api/terminals')).pending, []);
    assert.equal((await request(cashier, '/admin/api/dashboard')).liability, race.balance + 100);
    await request(cashier, pay, { data: ticket, status: 409 });
    await request(cashier, `/admin/api/play-sessions/${play}/cashout`, { data: { activation: terminal.play.activation }, status: 409 });
    await request(secondMachine, '/api/spin', { session: access, data: { gameId: 'koi-dorado', bet: 1 }, status: 423 });
    await request(secondMachine, '/api/terminal/logout', { data: { password } });
    assert.equal((await request(secondMachine, '/api/terminal/login', { data: secondCredentials })).status, 'ticket');
    const { player: readmitted } = await request(secondMachine, resume, { data: ticket });
    assert.notEqual(readmitted.sessionId, resumed.sessionId);
    await secondScreen.goto('/terminal');
    await secondScreen.locator('#grid .card').first().waitFor();
    const selectedGame = secondScreen.locator('#grid .card:focus');
    await secondScreen.keyboard.press('ArrowDown');
    const catalogSize = (await request(secondMachine, '/api/games')).length;
    for (let i = 0; i < catalogSize && await selectedGame.getAttribute('href') !== '/play/club-frutal'; i++) {
      await secondScreen.keyboard.press('ArrowRight');
    }
    assert.equal(await selectedGame.getAttribute('href'), '/play/club-frutal');
    await secondScreen.keyboard.press('Enter');
    await secondScreen.waitForURL('**/play/club-frutal');
    await secondScreen.getByRole('button', { name: 'GIRAR', exact: true }).waitFor({ timeout: 20000 });
    await secondScreen.keyboard.press('m');
    const focusedButton = secondScreen.locator('#arcade button:focus');
    assert.equal(await focusedButton.getAttribute('title'), 'Cerrar menú');
    await secondScreen.keyboard.press('ArrowDown');
    assert.equal(await focusedButton.getAttribute('title'), 'Cambiar sonido');
    await secondScreen.keyboard.press('Enter');
    assert.equal(await secondScreen.locator('#announcement').textContent(), 'Sonido desactivado');
    await secondScreen.keyboard.press('Escape');
    assert.equal(new URL(secondScreen.url()).pathname, '/play/club-frutal');
    await secondScreen.keyboard.press('ArrowRight');
    const bet = await secondScreen.evaluate(() => Number(localStorage.getItem('bet:club-frutal')));
    assert.ok(bet > 0);
    const clubSpin = secondScreen.waitForResponse((response) => response.url().endsWith('/api/spin'));
    await secondScreen.keyboard.press('Space');
    const newRoundResponse = await clubSpin;
    assert.equal(newRoundResponse.status(), 200);
    const newRound = await newRoundResponse.json();
    assert.equal(newRound.bet, bet);
    assert.equal(newRound.balance, Number((readmitted.balance - newRound.bet + newRound.win).toFixed(4)));
    const verify = await request(secondMachine, `/api/rounds/${newRound.roundId}/verify`, { session: readmitted.sessionId });
    assert.equal(verify.round.gameId, 'club-frutal');
    assert.equal(verify.ok, true);
    await secondScreen.keyboard.press('Escape');
    await secondScreen.waitForURL('**/terminal');
    await request(secondMachine, '/api/terminal/cashout', { data: { sessionId: resumed.sessionId }, status: 409 });
    const { receipt: finalReceipt } = await request(secondMachine, '/api/terminal/cashout', { data: { sessionId: readmitted.sessionId } });
    assert.equal(finalReceipt.payout, newRound.balance);
    assert.notEqual(finalReceipt.reference, ticket.reference);
    assert.match(finalReceipt.code, /^[2-9A-HJ-NP-Z]{6}$/);
    await request(secondMachine, resume, { data: ticket, status: 409 });
    await request(cashier, pay, { data: ticket, status: 409 });
    const finalTicket = { reference: finalReceipt.reference, code: finalReceipt.code };
    const wrongCode = (finalTicket.code[0] === 'A' ? 'B' : 'A') + finalTicket.code.slice(1);
    await request(cashier, pay, { data: { ...finalTicket, code: wrongCode }, status: 403 });
    await panel.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await panel.getByRole('searchbox', { name: 'Buscar retiro' }).fill(finalTicket.reference);
    await panel.getByRole('row', { name: /VLT-06.*Registrar pago/ }).getByRole('button', { name: 'Registrar pago' }).click();
    const recover = `/admin/api/play-sessions/${play}/recover-ticket`;
    await request(cashier, recover, { data: { reference: ticket.reference }, status: 409 });
    await panel.getByRole('button', { name: 'Recuperar código' }).click();
    await panel.getByText('Código recuperado.', { exact: true }).waitFor();
    assert.equal(await panel.getByLabel('Código del ticket').inputValue(), finalTicket.code);
    const adminEvents = await request(cashier, '/admin/api/ledger?type=admin');
    const recovered = adminEvents.filter((e) => e.action === 'terminal_ticket_recover');
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].by, username);
    assert.deepEqual(recovered[0].detail, { reference: finalTicket.reference });
    await panel.getByRole('button', { name: 'Confirmar pago' }).click();
    await panel.getByRole('heading', { name: 'Pago registrado' }).waitFor();
    await request(cashier, recover, { data: { reference: finalTicket.reference }, status: 409 });

    await request(machine, '/api/terminal/unlock', { data: { sessionId: play, pin }, status: 409 });
    const { player: nextPlayer } = await request(machine, '/api/terminal/unlock', { data: { sessionId: next.id, pin: renewedPin } });
    await request(machine, '/api/spin', { data: { gameId: 'koi-dorado', bet: 1 }, session: access, status: 423 });
    assert.deepEqual(await request(machine, '/api/history', { session: nextPlayer.sessionId }), []);
    assert.equal((await request(machine, '/api/me')).balance, 100);

    const paid = await request(cashier, pay, { data: finalTicket });
    assert.equal(paid.status, 'paid');
    assert.equal(paid.alreadyPaid, true);
    await request(secondMachine, resume, { data: finalTicket, status: 409 });
    assert.equal((await request(secondMachine, '/api/terminal')).receipt, null);
    assert.equal((await request(cashier, '/admin/api/dashboard')).liability, 100);
    const ledger = await request(cashier, '/admin/api/ledger?type=play_paid');
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].playerId, play);
    await panel.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await panel.getByRole('link', { name: 'Finanzas' }).click();
    await panel.getByRole('row', { name: /Cuenta en dólares.*Zelle.*ZL-01/ }).waitFor();
    await panel.getByLabel('Filtrar cobros por cuenta').selectOption(usdAccount.id);
    await panel.getByRole('row', { name: /MOV-01/ }).waitFor({ state: 'detached' });
    await panel.getByRole('button', { name: 'Editar Cuenta en dólares (USD)' }).click();
    await panel.getByLabel('Nombre de la cuenta').fill('Cuenta archivada');
    await panel.getByLabel('Cuenta activa').uncheck();
    await panel.getByRole('button', { name: 'Guardar cuenta' }).click();
    await panel.getByRole('row', { name: /Cuenta archivada.*Inactiva/ }).waitFor();
    await panel.getByRole('row', { name: /Cuenta en dólares.*Zelle.*ZL-01/ }).waitFor();
    await request(cashier, `/admin/api/terminals/${second.id}/sessions`, { data: usdPayment, status: 400 });
    const paymentAccounts = await request(cashier, `/admin/api/terminals/${second.id}/payment-accounts`);
    assert.deepEqual(paymentAccounts.map((account) => account.id), [vesAccount.id]);
    const replayed = new Store(dir);
    assert.equal(replayed.paymentAccounts.get(usdAccount.id).active, false);
    assert.equal(replayed.paymentTotals.get(vesAccount.id), 2_000_000);
    assert.equal(replayed.paymentTotals.get(usdAccount.id), 40);
    assert.equal(replayed.rechargePayments.length, 2);
    assert.equal(replayed.rechargePayments[1].payment.rateUnits, 2_499_875);
    assert.equal(replayed.rechargePayments[1].amount, 1_000_000);
    assert.equal(replayed.ledger.verify().ok, true);
    assert.deepEqual(errors, []);
    const audit = execFileSync(process.execPath, ['tools/verify-ledger.js', path.join(dir, 'ledger.jsonl'), path.join(dir, 'state.json')], { encoding: 'utf8' });
    assert.match(audit, /Rondas reproducidas: 3, discrepancias: 0/);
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

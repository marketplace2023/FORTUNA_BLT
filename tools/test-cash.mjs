import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { Store } from '../server/store.js';
import { CashBook } from '../server/cash.js';

test('un cierre anterior conserva sus importes y reconstruye el efectivo sin un fondo de entrega ficticio', () => {
  const book = new CashBook();
  const context = { shiftId: 'turno', drawerId: 'caja', agencyId: 'agencia', by: 'cajero' };
  book.apply({ ...context, seq: 1, type: 'cash_drawer', name: 'Principal' });
  book.apply({ ...context, seq: 2, type: 'cash_open', initial: { VES: 100, USD: 0 } });
  book.apply({ ...context, seq: 3, type: 'play_open', cashMovement: { currency: 'VES', amountCents: 50, cash: true } });
  book.apply({ ...context, seq: 4, type: 'cash_close', counted: { VES: 150, USD: 0 }, difference: { VES: 0, USD: 0 }, reason: '' });
  const shift = book.view(book.shifts.get('turno'));
  assert.deepEqual(shift.breakdown.cashRecharges, { VES: 50, USD: 0 });
  assert.deepEqual(shift.expected, shift.closing.counted);
  assert.equal(shift.closing.retained, null);
  assert.deepEqual(shift.closing.journal, []);
});

test('la caja atribuye cobros y pagos al turno, conserva el arqueo y restringe el acceso por agencia', { timeout: 60_000 }, async () => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const dir = await mkdtemp(path.join(tmpdir(), 'vlt-cash-'));
  const server = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_PASSWORD: 'admin-caja-test' },
    stdio: 'ignore', windowsHide: true,
  });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      if ((await fetch(`${origin}/api/site`).catch(() => null))?.ok) break;
      await delay(100);
    }
    browser = await chromium.launch({ channel: 'msedge' });
    const agency = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 900 } });
    const cashier = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 900 } });
    const relief = await browser.newContext({ baseURL: origin });
    const outsider = await browser.newContext({ baseURL: origin });
    const terminal = await browser.newContext({ baseURL: origin });
    const request = async (context, url, data, status = 200) => {
      const response = data === undefined ? await context.request.get(url) : await context.request.post(url, { data });
      assert.equal(response.status(), status, await response.text());
      return response.json();
    };
    const count = (context, shift, counted, denominations) => request(context, `/admin/api/cash/shifts/${shift.id}/count`, {
      revision: shift.revision, counted, denominations,
    });
    const password = 'cajero-clave-test';
    await request(agency, '/admin/api/register', { username: 'agencia_centro', password });
    await request(outsider, '/admin/api/register', { username: 'agencia_sur', password });
    const panel = await agency.newPage();
    const register = await cashier.newPage();
    const errors = [];
    for (const page of [panel, register]) page.on('pageerror', (error) => errors.push(error.message));

    await panel.goto('/admin#users');
    await panel.getByRole('button', { name: 'Agregar cajero' }).click();
    await panel.getByLabel('Nombre del cajero').fill('Ana Pérez');
    await panel.getByRole('dialog').getByLabel('Usuario', { exact: true }).fill('ana_caja');
    await panel.getByLabel('Contraseña inicial').fill(password);
    await panel.getByRole('button', { name: 'Crear cajero' }).click();
    await panel.getByRole('row', { name: /Ana Pérez.*ana_caja/ }).waitFor();
    await request(agency, '/admin/api/users', { name: 'Luis Rojas', username: 'luis_caja', password });
    await request(cashier, '/admin/api/login', { username: 'ana_caja', password });
    await request(relief, '/admin/api/login', { username: 'luis_caja', password });
    await request(cashier, '/admin/api/users', undefined, 403);
    await request(cashier, '/admin/api/accounting', undefined, 403);
    await request(cashier, '/admin/api/currency', { primary: 'USD' }, 403);
    await request(cashier, '/admin/api/terminals', { name: 'Otra terminal', password }, 403);
    await request(outsider, '/admin/api/users/ana_caja/status', { active: false }, 404);

    const machine = await request(agency, '/admin/api/terminals', { name: 'VLT-01', password });
    const ves = await request(agency, '/admin/api/accounting/accounts', { name: 'Cuenta Bs', currency: 'VES', methods: ['Efectivo', 'Transferencia'] });
    const usd = await request(agency, '/admin/api/accounting/accounts', { name: 'Cuenta USD', currency: 'USD', methods: ['Efectivo'] });
    await request(agency, '/admin/api/currency', { primary: 'VES', source: 'manual', effectiveOnly: false, manualRate: 50 });
    await request(terminal, '/api/terminal/login', { agency: 'agencia_centro', name: machine.name, password });
    const sessionPath = `/admin/api/terminals/${machine.id}/sessions`;
    const primary = { accountId: ves.id, method: 'Efectivo', amount: 20, requestId: 'recarga-efectivo-1' };
    await request(cashier, sessionPath, primary, 409);

    await panel.getByRole('link', { name: 'Caja', exact: true }).click();
    await panel.getByText('Agrega una caja por cada cajón donde se guarda efectivo.').waitFor();
    assert.doesNotMatch(await panel.locator('main').innerText(), /^null$/m);
    await panel.getByRole('button', { name: 'Agregar caja' }).click();
    await panel.getByLabel('Nombre de la caja').fill('Caja principal');
    await panel.getByRole('button', { name: 'Guardar caja' }).click();
    await panel.getByRole('row', { name: /Caja principal.*Disponible/ }).waitFor();
    const [drawer] = (await request(agency, '/admin/api/cash')).drawers;
    const secondary = await request(agency, '/admin/api/cash/drawers', { name: 'Caja auxiliar' });
    await request(agency, sessionPath, primary, 409);

    await register.goto('/admin#accounting');
    await register.getByRole('heading', { name: 'Caja', exact: true }).waitFor();
    assert.equal(await register.getByRole('link', { name: 'Finanzas' }).count(), 0);
    await register.getByRole('row', { name: /Caja principal/ }).getByRole('button', { name: 'Abrir turno' }).click();
    await register.getByLabel('Bolívares (VES)').fill('100');
    await register.getByLabel('Dólares (USD)').fill('10');
    await register.getByRole('dialog').getByRole('button', { name: 'Abrir turno' }).click();
    await register.getByRole('heading', { name: 'Mi turno · Caja principal' }).waitFor();
    const opening = (await request(cashier, '/admin/api/cash')).shift;
    await request(relief, '/admin/api/cash/shifts', { drawerId: drawer.id, initial: { VES: 0, USD: 0 } }, 409);
    await request(cashier, '/admin/api/cash/shifts', { drawerId: secondary.id, initial: { VES: 0, USD: 0 } }, 409);
    const auxiliary = await request(relief, '/admin/api/cash/shifts', { drawerId: secondary.id, initial: { VES: 0, USD: 0 } });
    const auxiliaryCount = await count(relief, auxiliary, auxiliary.initial);
    await request(relief, `/admin/api/cash/shifts/${auxiliary.id}/close`, { countSeq: auxiliaryCount.count.seq });
    await request(outsider, `/admin/api/cash/shifts/${opening.id}`, undefined, 404);
    await request(relief, `/admin/api/cash/shifts/${opening.id}`, undefined, 404);

    const shiftId = opening.id;
    const [first, repeated] = await Promise.all(Array.from({ length: 2 }, () => request(cashier, sessionPath, { ...primary, shiftId })));
    assert.equal(first.id, repeated.id);
    assert.equal(first.pin, repeated.pin);
    assert.ok(first.alreadyRegistered || repeated.alreadyRegistered);
    await request(cashier, sessionPath, { ...primary, shiftId, amount: 22 }, 409);
    const { player } = await request(terminal, '/api/terminal/unlock', { sessionId: first.id, pin: first.pin });
    const { receipt } = await request(terminal, '/api/terminal/cashout', { sessionId: player.sessionId });
    const transfer = await request(cashier, sessionPath, { shiftId, accountId: ves.id, method: 'Transferencia', amount: 30, requestId: 'recarga-transfer-2' });
    await request(cashier, `/admin/api/play-sessions/${transfer.id}/cashout`, { activation: transfer.activation });
    const next = await request(cashier, sessionPath, { shiftId, accountId: usd.id, method: 'Efectivo', amount: 2, requestId: 'recarga-dolares-3' });
    await request(terminal, '/api/terminal/unlock', { sessionId: next.id, pin: next.pin });
    const movement = { direction: 'out', amountCents: 1000, currency: 'VES', requestId: 'movimiento-manual-1', reason: 'Retiro de fondo',
      destination: 'Caja fuerte', reference: 'Sobre parcial 030' };
    const movements = `/admin/api/cash/shifts/${shiftId}/movements`;
    await request(cashier, movements, movement);
    await request(cashier, movements, movement);
    await request(cashier, movements, { ...movement, amountCents: 1100 }, 409);
    const close = `/admin/api/cash/shifts/${shiftId}/close`;
    const counts = { VES: 10950, USD: 1200 };
    await request(cashier, `${close.replace('/close', '')}/count`, { revision: opening.revision, counted: counts }, 409);
    const snapshot = (await request(cashier, '/admin/api/cash')).shift;
    assert.equal(snapshot.expected, undefined);
    assert.equal(snapshot.breakdown, undefined);
    assert.deepEqual((await request(cashier, `/admin/api/cash/shifts/${shiftId}`)).movements, []);
    assert.deepEqual((await request(agency, `/admin/api/cash/shifts/${shiftId}`)).shift.expected, { VES: 11000, USD: 1200 });
    await request(cashier, close, { revision: snapshot.revision, counted: counts }, 409);

    await register.getByRole('button', { name: 'Actualizar' }).click();
    await register.getByRole('cell', { name: 'Bs 100,00' }).waitFor();
    const captureDir = process.env.CASH_TEST_SCREENSHOTS;
    if (captureDir) {
      await mkdir(captureDir, { recursive: true });
      await register.screenshot({ path: path.join(captureDir, 'cash-desktop.png'), fullPage: true });
    }
    await register.getByRole('button', { name: 'Cerrar turno' }).click();
    assert.equal(await register.getByText('Efectivo esperado', { exact: true }).count(), 0);
    await register.getByLabel('Bolívares (VES)').fill('109.50');
    await register.getByText('Contar por denominación · USD').click();
    const dollars = register.locator('details').filter({ hasText: 'Contar por denominación · USD' });
    await dollars.getByRole('button', { name: 'Agregar denominación' }).click();
    await dollars.getByLabel('Valor unitario').fill('1');
    await dollars.getByLabel('Cantidad').fill('12');
    assert.equal(await register.getByLabel('Dólares (USD)').inputValue(), '12');
    await register.getByRole('button', { name: 'Guardar conteo' }).click();
    await register.getByRole('heading', { name: /Revisar cierre/ }).waitFor();
    const revealed = (await request(cashier, '/admin/api/cash')).shift;
    assert.deepEqual(revealed.expected, { VES: 11000, USD: 1200 });
    assert.deepEqual(revealed.recharges.map(({ amountCents }) => amountCents), [2000, 3000, 200]);
    assert.deepEqual(revealed.count.counted, counts);
    await request(cashier, movements, { ...movement, requestId: 'otro-movimiento-bloqueado' }, 409);
    await request(cashier, `/admin/api/cash/shifts/${shiftId}/count/reset`, { countSeq: revealed.count.seq, reason: 'Recuento' }, 403);
    await register.getByLabel('Fondo siguiente · VES').fill('10');
    await register.getByLabel('Fondo siguiente · USD').fill('0');
    await register.getByLabel('Destino').fill('Caja fuerte');
    await register.getByLabel('Referencia de entrega (opcional)').fill('Sobre de caja 031');
    await register.getByLabel('Motivo de la diferencia').fill('Faltan cincuenta céntimos');
    if (captureDir) {
      await register.setViewportSize({ width: 390, height: 844 });
      await register.screenshot({ path: path.join(captureDir, 'close-mobile.png'), fullPage: true });
    }
    await register.setViewportSize({ width: 390, height: 844 });
    assert.equal(await register.locator('.modal-b').evaluate((node) => node.scrollWidth <= node.clientWidth), true);
    await register.getByRole('button', { name: 'Confirmar cierre' }).click();
    await register.getByRole('row', { name: /Caja principal.*ana_caja/ }).getByRole('link', { name: 'Ver cierre' }).click();
    await register.getByText('Faltan cincuenta céntimos').waitFor();
    await register.getByRole('heading', { name: 'Recargas electrónicas' }).waitFor();
    await register.evaluate(() => { window.print = () => { window.printed = true; }; });
    await register.getByRole('button', { name: 'Imprimir cierre' }).click();
    assert.equal(await register.evaluate(() => window.printed), true);
    await register.emulateMedia({ media: 'print' });
    assert.equal(await register.locator('#nav').isVisible(), false);
    assert.equal(await register.getByRole('heading', { name: 'Arqueo' }).isVisible(), true);
    assert.equal(await register.getByRole('heading', { name: 'Recargas electrónicas' }).isVisible(), true);
    if (captureDir) await register.screenshot({ path: path.join(captureDir, 'cash-print.png'), fullPage: true });
    await register.emulateMedia({ media: 'screen' });
    assert.equal(await register.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (captureDir) {
      await register.screenshot({ path: path.join(captureDir, 'cash-mobile.png'), fullPage: true });
      await panel.goto('/admin#users');
      await panel.getByRole('row', { name: /Luis Rojas/ }).waitFor();
      await panel.screenshot({ path: path.join(captureDir, 'users-desktop.png'), fullPage: true });
      await panel.setViewportSize({ width: 390, height: 844 });
      await panel.screenshot({ path: path.join(captureDir, 'users-mobile.png'), fullPage: true });
    }
    const closed = (await request(agency, `/admin/api/cash/shifts/${shiftId}`)).shift;
    assert.deepEqual(closed.closing.difference, { VES: -50, USD: 0 });
    assert.deepEqual(closed.closing.denominations, { USD: [{ unit: 100, count: 12 }] });
    assert.deepEqual(closed.closing.retained, { VES: 1000, USD: 0 });
    assert.deepEqual(closed.closing.delivered, { VES: 9950, USD: 1200 });
    assert.ok(closed.closing.journal.some((entry) => entry.debit === 'difference' && entry.amountCents === 50));
    assert.ok(closed.electronic.some((entry) => entry.method === 'Transferencia' && entry.amountCents === 3000 && entry.accountName));
    assert.equal((await request(relief, '/admin/api/cash')).drawers.find((item) => item.id === drawer.id).hasHandover, true);
    assert.equal((await request(agency, '/admin/api/terminals')).terminals[0].play.status, 'active');

    const officeUrl = '/admin/api/cash/office';
    await request(cashier, officeUrl, undefined, 403);
    const office = await request(agency, officeUrl);
    assert.deepEqual(office.tickets, { count: 2, amountCents: 5000 });
    assert.equal(office.pendingReceipt.VES, 10950);
    assert.equal(office.pendingReceipt.USD, 1200);
    assert.equal(office.pendingElectronic.VES, 3000);
    const sent = office.transfers.find((entry) => entry.reference === movement.reference);
    const delivery = `${officeUrl}/transfers/${sent.id}`;
    await request(outsider, `${delivery}/receive`, { amountCents: 1000 }, 404);
    await request(agency, `${delivery}/receive`, { amountCents: 950 }, 400);
    await panel.goto('/admin#cash/resumen');
    const deliveryRow = panel.getByRole('row').filter({ hasText: movement.reference });
    await deliveryRow.getByRole('button', { name: 'Confirmar recepción' }).click();
    await panel.getByLabel('Efectivo recibido').fill('10');
    await panel.getByRole('button', { name: 'Guardar recepción' }).click();
    await deliveryRow.getByText('Por depositar').waitFor();
    const deposit = { accountId: ves.id, day: office.day, amountCents: 600, reference: 'Banco-1', previous: 0, final: false };
    await request(agency, `${delivery}/deposit`, deposit);
    await request(agency, `${delivery}/deposit`, deposit);
    assert.equal((await request(agency, officeUrl)).pendingDeposit.VES, 400);
    await request(agency, `${delivery}/deposit`, { ...deposit, accountId: usd.id, reference: 'Banco-2', amountCents: 400, previous: 1, final: true }, 400);
    await panel.getByRole('button', { name: 'Actualizar' }).click();
    await deliveryRow.getByRole('button', { name: 'Conciliar depósito' }).click();
    await panel.getByLabel('Cuenta bancaria').selectOption(ves.id);
    await panel.getByLabel('Importe acreditado').fill('4');
    await panel.getByLabel('Referencia bancaria').fill('Banco-2');
    await panel.getByRole('button', { name: 'Guardar depósito' }).click();
    await deliveryRow.getByText('Depósito finalizado').waitFor();
    const group = office.reconciliations[0];
    const groupPath = `${officeUrl}/reconciliations/${group.id}`;
    await request(outsider, groupPath, undefined, 404);
    await request(agency, groupPath, { revision: group.revision, previous: null, amountCents: 2900, feeCents: 50, day: office.day, reference: 'Otro extracto' }, 400);
    await panel.getByRole('button', { name: 'Conciliar', exact: true }).click();
    await panel.getByLabel('Importe acreditado').fill('29');
    await panel.getByLabel('Comisiones').fill('1');
    await panel.getByLabel('Referencia del extracto').fill('Lote-pago-01');
    await panel.getByRole('button', { name: 'Guardar conciliación' }).click();
    await panel.getByRole('row').filter({ hasText: 'Transferencia' }).getByText('Conciliado').waitFor();
    assert.equal((await request(agency, officeUrl)).pendingElectronic.VES, 0);
    if (captureDir) {
      await panel.setViewportSize({ width: 1280, height: 900 });
      await panel.evaluate(() => window.scrollTo(0, 0));
      await panel.screenshot({ path: path.join(captureDir, 'cash-office-desktop-viewport.png') });
      await panel.screenshot({ path: path.join(captureDir, 'cash-office-desktop.png'), fullPage: true });
      await panel.setViewportSize({ width: 390, height: 844 });
      await panel.evaluate(() => window.scrollTo(0, 0));
      await panel.screenshot({ path: path.join(captureDir, 'cash-office-mobile-viewport.png') });
      await panel.screenshot({ path: path.join(captureDir, 'cash-office-mobile.png'), fullPage: true });
    }
    assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await panel.getByRole('link', { name: 'Retiros por pagar (2)' }).click();
    await panel.waitForFunction(() => document.activeElement?.textContent === 'Retiros pendientes');

    const nextShift = await request(relief, '/admin/api/cash/shifts', { drawerId: drawer.id, initial: { VES: 990, USD: 0 } });
    assert.deepEqual(nextShift.handover, { shiftId, expected: { VES: 1000, USD: 0 }, difference: { VES: -10, USD: 0 } });
    const pay = `/admin/api/play-sessions/${first.id}/pay`;
    const ticket = { reference: receipt.reference, code: receipt.code, shiftId: nextShift.id };
    await request(relief, pay, { ...ticket, shiftId }, 409);
    await request(relief, pay, ticket, 409);
    await request(relief, `/admin/api/cash/shifts/${nextShift.id}/movements`, {
      direction: 'in', amountCents: 5000, currency: 'VES', requestId: 'reponer-efectivo-1', reason: 'Reposición de fondo',
    });
    const paymentPanel = await relief.newPage();
    await paymentPanel.goto('/admin#terminals');
    await paymentPanel.getByText('Turno abierto · Caja principal').waitFor();
    const ticketRow = paymentPanel.getByRole('row').filter({ hasText: receipt.reference });
    await ticketRow.getByRole('button', { name: 'Registrar pago' }).click();
    await paymentPanel.getByRole('dialog').getByText(`${machine.name} · ${receipt.reference} · Bs 20,00`).waitFor();
    assert.equal(await paymentPanel.getByRole('button', { name: 'Recuperar código' }).count(), 0);
    const recover = `/admin/api/play-sessions/${first.id}/recover-ticket`;
    await request(relief, recover, { reference: receipt.reference }, 403);
    await request(outsider, recover, { reference: receipt.reference }, 404);
    const results = await Promise.all([request(relief, pay, ticket), request(relief, pay, ticket)]);
    assert.equal(results.filter((result) => result.alreadyPaid).length, 1);
    assert.ok(results.every((result) => result.paidCents === 2000));
    await request(agency, '/admin/api/users/luis_caja/status', { active: false });
    await request(relief, '/admin/api/cash', undefined, 401);
    await request(agency, '/admin/api/users/luis_caja/status', { active: true });
    await request(relief, '/admin/api/cash', undefined, 401);
    const current = (await request(agency, `/admin/api/cash/shifts/${nextShift.id}`)).shift;
    assert.deepEqual(current.expected, { VES: 3990, USD: 0 });
    const nextCount = await count(agency, current, current.expected);
    const finalized = await request(agency, `/admin/api/cash/shifts/${nextShift.id}/close`, { countSeq: nextCount.count.seq });
    assert.equal(finalized.closing.by, 'agencia_centro');
    assert.deepEqual(finalized.closing.retained, current.expected);
    assert.deepEqual((await request(outsider, '/admin/api/cash')).drawers, []);

    await request(cashier, '/admin/api/cash/policy', { tolerance: { VES: 100, USD: 0 } }, 403);
    await request(agency, '/admin/api/cash/policy', { tolerance: { VES: 100, USD: 0 } });
    const auditedShift = await request(cashier, '/admin/api/cash/shifts', { drawerId: drawer.id, initial: { VES: 1000, USD: 0 } });
    const closingPath = `/admin/api/cash/shifts/${auditedShift.id}/close`;
    const reviewPath = `/admin/api/cash/shifts/${auditedShift.id}/review`;
    const auditedCountPath = `/admin/api/cash/shifts/${auditedShift.id}/count`;
    const auditedCounted = { VES: 800, USD: 0 };
    await request(cashier, auditedCountPath, { revision: auditedShift.revision, counted: auditedCounted, denominations: { VES: [{ unit: 100, count: 7 }] } }, 400);
    const auditedCount = await count(cashier, auditedShift, auditedCounted);
    const reset = await request(agency, `${auditedCountPath}/reset`, { countSeq: auditedCount.count.seq, reason: 'Verificar los billetes' });
    assert.equal((await request(cashier, '/admin/api/cash')).shift.expected, undefined);
    const revisedCount = await count(cashier, reset, auditedCounted);
    const auditedAmounts = { countSeq: revisedCount.count.seq, reason: 'Diferencia por revisar' };
    await request(cashier, closingPath, { ...auditedAmounts, retained: { VES: 900, USD: 0 } }, 400);
    const pending = (await request(cashier, closingPath, auditedAmounts)).pending;
    assert.equal((await request(cashier, closingPath, auditedAmounts)).pending.seq, pending.seq);
    await request(cashier, `/admin/api/cash/shifts/${auditedShift.id}/movements`, {
      direction: 'in', amountCents: 100, currency: 'VES', requestId: 'aporte-bloqueado-01', reason: 'Entrada',
    }, 409);
    await request(cashier, reviewPath, { decision: 'approve', requestSeq: pending.seq }, 403);
    await request(outsider, reviewPath, { decision: 'approve', requestSeq: pending.seq }, 404);
    const returned = await request(agency, reviewPath, { decision: 'return', requestSeq: pending.seq });
    await request(cashier, closingPath, auditedAmounts, 409);
    const recounted = await count(cashier, returned, auditedCounted);
    const submitted = await request(cashier, closingPath, { ...auditedAmounts, countSeq: recounted.count.seq });
    await panel.goto(`/admin#cash/${auditedShift.id}`);
    await panel.getByRole('button', { name: 'Aprobar cierre' }).click();
    await panel.getByRole('dialog').getByRole('button', { name: 'Aprobar cierre' }).click();
    await panel.getByText(/Cerrado por agencia_centro/).waitFor();
    const approved = await request(agency, reviewPath, { decision: 'approve', requestSeq: submitted.pending.seq });
    assert.equal(approved.closing.approval.by, 'ana_caja');
    assert.equal(approved.closing.by, 'agencia_centro');
    const closeDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Caracas' }).format(new Date(approved.closing.ts));
    const filters = `drawer=${drawer.id}&cashier=ana_caja&from=${closeDay}&to=${closeDay}`;
    const history = (await request(agency, `/admin/api/cash?${filters}`)).history;
    assert.ok(history.some((item) => item.id === auditedShift.id));
    assert.ok(history.every((item) => item.openedBy === 'ana_caja'));
    const exported = await (await agency.request.get(`/admin/api/cash/export?${filters}`)).text();
    assert.match(exported, /Sobre de caja 031/);
    assert.match(exported, /Electrónico/);
    assert.match(exported, /Diferencia de apertura/);
    assert.doesNotMatch(await (await outsider.request.get('/admin/api/cash/export')).text(), /Caja principal|ana_caja/);

    const extra = await request(agency, '/admin/api/terminals', { name: 'VLT-02', password });
    const extraShift = await request(cashier, '/admin/api/cash/shifts', { drawerId: drawer.id, initial: { VES: 800, USD: 0 } });
    await request(cashier, `/admin/api/terminals/${extra.id}/sessions`, {
      shiftId: extraShift.id, accountId: ves.id, method: 'Transferencia', amount: 5, requestId: 'recarga-transfer-4',
    });
    const stale = await request(agency, groupPath);
    assert.equal(stale.reconciliation.stale, true);
    assert.equal(stale.status, 'pending');
    const updatedReport = await request(agency, officeUrl);
    assert.equal(updatedReport.pendingElectronic.VES, 3500);
    assert.equal(updatedReport.openingShortages.VES, 3000);
    assert.equal(updatedReport.tickets.amountCents, 3000);
    await request(agency, groupPath, { revision: group.revision, previous: stale.reconciliation.seq, amountCents: 3400,
      feeCents: 100, day: office.day, reference: 'Lote-pago-02' }, 409);
    const reviewed = await request(agency, groupPath, { revision: stale.revision, previous: stale.reconciliation.seq, amountCents: 3400,
      feeCents: 100, day: office.day, reference: 'Lote-pago-02' });
    assert.equal(reviewed.status, 'matched');

    const replay = new Store(dir);
    assert.deepEqual(replay.cash.view(replay.cash.shifts.get(nextShift.id)), finalized);
    assert.equal(replay.cash.shifts.get(shiftId).movements.length, 4);
    assert.equal(replay.cash.shifts.get(nextShift.id).movements.filter((entry) => entry.type === 'play_paid').length, 1);
    assert.equal(replay.cash.transfers.get(sent.id).depositedCents, 1000);
    assert.equal(replay.cash.reconciliations.get(group.id).data.feeCents, 100);
    assert.equal(replay.ledger.verify().ok, true);
    assert.deepEqual(errors, []);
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
